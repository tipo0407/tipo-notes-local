package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"syscall"
	"unicode/utf8"
)

const (
	storeChunkSize   = 1 << 20
	storeFileMax     = 256 * storeChunkSize
	storeHTMLMax     = 16 * storeChunkSize
	storeJSONMax     = 100 * storeChunkSize
	storeRowMax      = storeJSONMax + 128*1024
	storeManifestMax = 32 * 1024
	storePageBytes   = 4 * storeChunkSize
	storePageRows    = 200
	storeOpHistory   = 64
	storeMaxSequence = (1 << 53) - 1
)

type storeRow struct {
	ID  string          `json:"id"`
	Op  string          `json:"op"`
	Seq int64           `json:"seq"`
	Doc json.RawMessage `json:"doc"`
}

type storeReceipt struct {
	Op  string `json:"op"`
	Seq int64  `json:"seq"`
}

type storeRecord struct {
	storeRow
	Previous []storeReceipt `json:"previous,omitempty"`
}

type storeManifest struct {
	Size     int64    `json:"size"`
	Parts    []string `json:"parts"`
	Complete bool     `json:"complete"`
}

type storeCommand struct {
	Action       string          `json:"action"`
	ID           string          `json:"id"`
	Op           string          `json:"op"`
	Doc          json.RawMessage `json:"doc"`
	Base         *int64          `json:"base"`
	Since        *int64          `json:"since"`
	MediaVersion int             `json:"mediaVersion"`
	Size         *int64          `json:"size"`
	Parts        *[]string       `json:"parts"`
	Index        *int            `json:"index"`
}

type storeReference struct {
	ID   string `json:"id"`
	Size *int64 `json:"size"`
}

// Unreferenced and incomplete uploads are retained. Another client may still
// be reading a prior document or resuming an upload across requests, so
// deleting these immutable objects is a separate, coordinated operation.
type Store struct {
	mu      sync.RWMutex
	dir     string
	key     []byte
	current map[string]int64
	seq     int64
}

func storeHash(data []byte) string {
	hash := sha256.Sum256(data)
	return hex.EncodeToString(hash[:])
}

func storeValidHash(id string) bool {
	return len(id) == 64 && strings.Trim(id, "0123456789abcdef") == ""
}

func storeValidToken(token string) bool {
	return len(token) > 0 && len(token) <= 256 && utf8.ValidString(token)
}

func storeValidSeq(seq int64) bool {
	return seq >= 0 && seq <= storeMaxSequence
}

// Each note has one atomic encrypted snapshot, with a bounded log of recent
// operation acknowledgements. A restart can rebuild the index from these
// snapshots without keeping the note bodies in memory.
func openStore(dir string, key []byte) (*Store, error) {
	if len(key) != 32 {
		return nil, errors.New("invalid store key")
	}
	s := &Store{dir: dir, key: bytes.Clone(key), current: make(map[string]int64)}
	for _, path := range []string{dir, filepath.Join(dir, "rows"), filepath.Join(dir, "files")} {
		if err := os.MkdirAll(path, 0700); err != nil {
			return nil, err
		}
	}
	entries, err := os.ReadDir(filepath.Join(dir, "rows"))
	if err != nil {
		return nil, err
	}
	sequences := make(map[int64]bool, len(entries))
	for _, entry := range entries {
		name := strings.TrimSuffix(entry.Name(), ".row")
		if name == entry.Name() || !storeValidHash(name) {
			continue // An interrupted atomic write may have left a temporary file.
		}
		record, err := s.readRecord(name)
		if err != nil {
			return nil, err
		}
		if sequences[record.Seq] || storeHash([]byte(record.ID)) != name {
			return nil, errors.New("invalid row index")
		}
		sequences[record.Seq] = true
		s.current[record.ID] = record.Seq
		if record.Seq > s.seq {
			s.seq = record.Seq
		}
	}
	return s, nil
}

func (s *Store) encryptedRead(path, label string, limit int) ([]byte, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return nil, err
	}
	const overhead = 65536
	if !info.Mode().IsRegular() || info.Size() > int64(limit+overhead) {
		return nil, errors.New("invalid encrypted record")
	}
	box, err := io.ReadAll(io.LimitReader(f, int64(limit+overhead+1)))
	if err != nil {
		return nil, err
	}
	if len(box) > limit+overhead {
		return nil, errors.New("invalid encrypted record")
	}
	plain, err := openData(s.key, label, box)
	if err != nil {
		return nil, err
	}
	if len(plain) > limit {
		return nil, errors.New("invalid plaintext size")
	}
	return plain, nil
}

func (s *Store) encryptedWrite(path, label string, plain []byte) error {
	box, err := sealData(s.key, label, plain)
	if err != nil {
		return err
	}
	return atomicWrite(path, box)
}

func storeEncode(value any) ([]byte, error) {
	var out bytes.Buffer
	encoder := json.NewEncoder(&out)
	encoder.SetEscapeHTML(false)
	err := encoder.Encode(value)
	return out.Bytes(), err
}

func (s *Store) readRecord(name string) (storeRecord, error) {
	var record storeRecord
	plain, err := s.encryptedRead(filepath.Join(s.dir, "rows", name+".row"), "rows/"+name+".row", storeRowMax)
	if err != nil {
		return record, err
	}
	err = json.Unmarshal(plain, &record)
	if err != nil || !storeValidToken(record.ID) || !storeValidToken(record.Op) ||
		!storeValidSeq(record.Seq) || record.Seq == 0 || len(record.Doc) == 0 ||
		len(record.Previous) > storeOpHistory {
		return record, errors.New("invalid stored row")
	}
	latestSeq := record.Seq
	ops := map[string]bool{record.Op: true}
	for _, receipt := range record.Previous {
		if receipt.Seq <= 0 || receipt.Seq >= latestSeq || !storeValidToken(receipt.Op) || ops[receipt.Op] {
			return record, errors.New("invalid stored operation history")
		}
		latestSeq = receipt.Seq
		ops[receipt.Op] = true
	}
	return record, nil
}

func (s *Store) writeRecord(record storeRecord) error {
	name := storeHash([]byte(record.ID)) + ".row"
	plain, err := storeEncode(record)
	if err != nil {
		return err
	}
	if len(plain) > storeRowMax {
		return errors.New("stored row too large")
	}
	return s.encryptedWrite(filepath.Join(s.dir, "rows", name), "rows/"+name, plain)
}

func storeStatus(code int) (int, any) {
	return code, map[string]string{"error": "request failed"}
}

func storeIOError(err error) (int, any) {
	if errors.Is(err, syscall.ENOSPC) || errors.Is(err, syscall.EDQUOT) {
		return storeStatus(507)
	}
	return storeStatus(500)
}

func (s *Store) Handle(body []byte, fileID string, fileIndex int) (int, any) {
	if fileID != "" {
		if !storeValidHash(fileID) || fileIndex < 0 {
			return storeStatus(400)
		}
		if len(body) > storeChunkSize {
			return storeStatus(413)
		}
		s.mu.Lock()
		defer s.mu.Unlock()
		return s.putPart(fileID, fileIndex, body)
	}

	if len(body) > storeJSONMax {
		return storeStatus(413)
	}
	var c storeCommand
	if !utf8.Valid(body) || json.Unmarshal(body, &c) != nil {
		return storeStatus(400)
	}
	switch c.Action {
	case "read":
		if c.Since == nil || !storeValidSeq(*c.Since) {
			return storeStatus(400)
		}
		s.mu.RLock()
		defer s.mu.RUnlock()
		return s.readChanges(*c.Since)
	case "save":
		s.mu.Lock()
		defer s.mu.Unlock()
		return s.save(c)
	case "fileStart", "fileFinish":
		if !storeValidHash(c.ID) {
			return storeStatus(400)
		}
		s.mu.Lock()
		defer s.mu.Unlock()
		if c.Action == "fileStart" {
			return s.startFile(c)
		}
		return s.finishFile(c.ID)
	case "fileInfo", "fileGet":
		if !storeValidHash(c.ID) || (c.Action == "fileGet" && (c.Index == nil || *c.Index < 0)) {
			return storeStatus(400)
		}
		s.mu.RLock()
		defer s.mu.RUnlock()
		manifest, code := s.completeManifest(c.ID)
		if code != 200 {
			return storeStatus(code)
		}
		if c.Action == "fileInfo" {
			if !s.filePartsPresent(c.ID, manifest) {
				return storeStatus(425)
			}
			return 200, struct {
				Size  int64    `json:"size"`
				Parts []string `json:"parts"`
			}{manifest.Size, manifest.Parts}
		}
		if *c.Index >= len(manifest.Parts) {
			return storeStatus(400)
		}
		part, err := s.readPart(c.ID, manifest, *c.Index)
		if err != nil {
			return storeStatus(425)
		}
		return 200, part
	default:
		return storeStatus(400)
	}
}

func (s *Store) readChanges(since int64) (int, any) {
	type rowIndex struct {
		id  string
		seq int64
	}
	index := make([]rowIndex, 0)
	for id, seq := range s.current {
		if seq > since {
			index = append(index, rowIndex{id, seq})
		}
	}
	sort.Slice(index, func(i, j int) bool { return index[i].seq < index[j].seq })

	result := struct {
		Changes []storeRow `json:"changes"`
		More    bool       `json:"more"`
	}{Changes: make([]storeRow, 0)}
	total := 0
	for _, entry := range index {
		record, err := s.readRecord(storeHash([]byte(entry.id)))
		if err != nil {
			return storeIOError(err)
		}
		if record.ID != entry.id || record.Seq != entry.seq {
			return storeStatus(500)
		}
		size := len(record.ID) + len(record.Op) + len(record.Doc) + 128
		if len(result.Changes) > 0 && (total+size > storePageBytes || len(result.Changes) >= storePageRows) {
			break
		}
		result.Changes = append(result.Changes, record.storeRow)
		total += size
		if total >= storePageBytes || len(result.Changes) >= storePageRows {
			break
		}
	}
	result.More = len(result.Changes) < len(index)
	return 200, result
}

func storeListOrderID(id string) bool {
	return id == "order:all" || id == "order:inbox"
}

func storeValidListOrder(doc json.RawMessage) bool {
	var fields map[string]json.RawMessage
	if json.Unmarshal(doc, &fields) != nil || len(fields) != 2 {
		return false
	}
	var kind string
	if json.Unmarshal(fields["kind"], &kind) != nil || kind != "listOrder" {
		return false
	}
	var ids []string
	if json.Unmarshal(fields["noteOrder"], &ids) != nil {
		return false
	}
	seen := make(map[string]bool, len(ids))
	for _, id := range ids {
		if len(id) == 0 || len(id) > 80 || id == "inbox" || strings.HasPrefix(id, "b-") ||
			strings.Trim(id, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-") != "" ||
			seen[id] {
			return false
		}
		seen[id] = true
	}
	return true
}

func (s *Store) save(c storeCommand) (int, any) {
	if c.MediaVersion != 1 {
		return storeStatus(426)
	}
	if !storeValidToken(c.ID) || !storeValidToken(c.Op) || c.Base == nil ||
		!storeValidSeq(*c.Base) || len(c.Doc) == 0 {
		return storeStatus(400)
	}
	listOrder := storeListOrderID(c.ID)
	if listOrder && !storeValidListOrder(c.Doc) {
		return storeStatus(400)
	}
	type ack struct {
		Seq int64 `json:"seq"`
	}
	var previous *storeRecord
	if seq, exists := s.current[c.ID]; exists {
		row, err := s.readRecord(storeHash([]byte(c.ID)))
		if err != nil {
			return storeIOError(err)
		}
		if row.ID != c.ID || row.Seq != seq {
			return storeStatus(500)
		}
		previous = &row
		// Older local stores allowed arbitrary document IDs. Never overwrite a
		// preexisting document that happens to use a newly reserved ID.
		if listOrder && !storeValidListOrder(row.Doc) {
			return storeStatus(400)
		}
		if row.Op == c.Op {
			return 200, ack{row.Seq}
		}
		for _, receipt := range row.Previous {
			if receipt.Op == c.Op {
				return 200, ack{receipt.Seq}
			}
		}
	}
	if s.current[c.ID] != *c.Base {
		var current *storeRow
		if previous != nil {
			current = &previous.storeRow
		}
		return 409, struct {
			Current *storeRow `json:"current"`
		}{current}
	}
	if !listOrder {
		if code := s.validateDoc(c.Doc); code != 200 {
			return storeStatus(code)
		}
	}
	if s.seq >= storeMaxSequence {
		return storeStatus(507)
	}
	record := storeRecord{storeRow: storeRow{ID: c.ID, Op: c.Op, Seq: s.seq + 1, Doc: c.Doc}}
	if previous != nil {
		record.Previous = append(record.Previous, storeReceipt{Op: previous.Op, Seq: previous.Seq})
		record.Previous = append(record.Previous, previous.Previous...)
		if len(record.Previous) > storeOpHistory {
			record.Previous = record.Previous[:storeOpHistory]
		}
	}
	if err := s.writeRecord(record); err != nil {
		return storeIOError(err)
	}
	s.seq = record.Seq
	s.current[c.ID] = record.Seq
	return 200, ack{record.Seq}
}

func (s *Store) validateDoc(doc json.RawMessage) int {
	if bytes.Equal(bytes.TrimSpace(doc), []byte("null")) {
		return 200
	}
	var fields map[string]json.RawMessage
	if json.Unmarshal(doc, &fields) != nil || fields == nil {
		return 400
	}
	var kind string
	if json.Unmarshal(fields["kind"], &kind) != nil || (kind != "note" && kind != "book") {
		return 400
	}
	var html string
	if value, exists := fields["html"]; exists {
		if json.Unmarshal(value, &html) != nil || bytes.Equal(bytes.TrimSpace(value), []byte("null")) {
			return 400
		}
		if len(html) > storeHTMLMax {
			return 413
		}
	}
	check := func(ref storeReference, max int64) int {
		if !storeValidHash(ref.ID) || ref.Size == nil || *ref.Size < 0 {
			return 400
		}
		if *ref.Size > max {
			return 413
		}
		manifest, code := s.completeManifest(ref.ID)
		if code != 200 {
			return code
		}
		if manifest.Size != *ref.Size {
			return 425
		}
		if !s.filePartsPresent(ref.ID, manifest) {
			return 425
		}
		return 200
	}
	if value, exists := fields["body"]; exists && !bytes.Equal(bytes.TrimSpace(value), []byte("null")) {
		var ref storeReference
		if kind != "note" || len(html) != 0 || json.Unmarshal(value, &ref) != nil {
			return 400
		}
		if code := check(ref, storeHTMLMax); code != 200 {
			return code
		}
	}
	if value, exists := fields["files"]; exists && !bytes.Equal(bytes.TrimSpace(value), []byte("null")) {
		var refs []storeReference
		if kind != "note" || json.Unmarshal(value, &refs) != nil || refs == nil || len(refs) > 500 {
			return 400
		}
		sizes := make(map[string]int64, len(refs))
		for _, ref := range refs {
			if size, exists := sizes[ref.ID]; exists {
				if ref.Size == nil || size != *ref.Size {
					return 400
				}
				continue
			}
			if code := check(ref, storeFileMax); code != 200 {
				return code
			}
			sizes[ref.ID] = *ref.Size
		}
	}
	return 200
}

func storePartCount(size int64) int {
	return int((size + storeChunkSize - 1) / storeChunkSize)
}

func storeFileIdentity(size int64, parts []string) string {
	manifest := make([]any, 1, len(parts)+1)
	manifest[0] = size
	for _, part := range parts {
		manifest = append(manifest, part)
	}
	encoded, _ := json.Marshal(manifest)
	return storeHash(encoded)
}

func storeValidManifest(id string, manifest storeManifest) bool {
	if manifest.Size < 0 || manifest.Size > storeFileMax || manifest.Parts == nil ||
		len(manifest.Parts) != storePartCount(manifest.Size) {
		return false
	}
	for _, part := range manifest.Parts {
		if !storeValidHash(part) {
			return false
		}
	}
	return storeFileIdentity(manifest.Size, manifest.Parts) == id
}

func (s *Store) fileLocation(id, name string) (string, string) {
	return filepath.Join(s.dir, "files", id, name), "files/" + id + "/" + name
}

func (s *Store) readManifest(id string) (storeManifest, error) {
	var manifest storeManifest
	path, label := s.fileLocation(id, "manifest")
	plain, err := s.encryptedRead(path, label, storeManifestMax)
	if err != nil {
		return manifest, err
	}
	if json.Unmarshal(plain, &manifest) != nil || !storeValidManifest(id, manifest) {
		return manifest, errors.New("invalid stored manifest")
	}
	return manifest, nil
}

func (s *Store) writeManifest(id string, manifest storeManifest) error {
	path, label := s.fileLocation(id, "manifest")
	plain, err := storeEncode(manifest)
	if err != nil {
		return err
	}
	return s.encryptedWrite(path, label, plain)
}

func storePartName(index int) string {
	return fmt.Sprintf("part-%03d", index)
}

func storePartSize(manifest storeManifest, index int) int {
	left := manifest.Size - int64(index)*storeChunkSize
	if left > storeChunkSize {
		return storeChunkSize
	}
	return int(left)
}

func (s *Store) readPart(id string, manifest storeManifest, index int) ([]byte, error) {
	path, label := s.fileLocation(id, storePartName(index))
	plain, err := s.encryptedRead(path, label, storeChunkSize)
	if err != nil {
		return nil, err
	}
	if len(plain) != storePartSize(manifest, index) || storeHash(plain) != manifest.Parts[index] {
		return nil, errors.New("invalid file part")
	}
	return plain, nil
}

func (s *Store) partExists(id string, manifest storeManifest, index int) bool {
	path, _ := s.fileLocation(id, storePartName(index))
	info, err := os.Stat(path)
	return err == nil && info.Mode().IsRegular() && info.Size() > int64(storePartSize(manifest, index))
}

// Finalization and each download verify the contents cryptographically.
// The presence check is enough to detect missing pieces on metadata reads
// and note edits without reopening every attachment's contents.
func (s *Store) filePartsPresent(id string, manifest storeManifest) bool {
	for index := range manifest.Parts {
		if !s.partExists(id, manifest, index) {
			return false
		}
	}
	return true
}

func (s *Store) completeManifest(id string) (storeManifest, int) {
	manifest, err := s.readManifest(id)
	if err != nil || !manifest.Complete {
		return manifest, 425
	}
	return manifest, 200
}

func (s *Store) startFile(c storeCommand) (int, any) {
	if c.Size == nil || c.Parts == nil {
		return storeStatus(400)
	}
	if *c.Size > storeFileMax {
		return storeStatus(413)
	}
	manifest := storeManifest{Size: *c.Size, Parts: *c.Parts}
	if !storeValidManifest(c.ID, manifest) {
		return storeStatus(400)
	}
	existing, err := s.readManifest(c.ID)
	switch {
	case errors.Is(err, os.ErrNotExist):
		if err := os.MkdirAll(filepath.Join(s.dir, "files", c.ID), 0700); err != nil {
			return storeIOError(err)
		}
		if err := s.writeManifest(c.ID, manifest); err != nil {
			return storeIOError(err)
		}
	case err != nil:
		return storeIOError(err)
	default:
		manifest = existing
	}
	stored := make([]int, 0, len(manifest.Parts))
	for index := range manifest.Parts {
		if manifest.Complete {
			if s.partExists(c.ID, manifest, index) {
				stored = append(stored, index)
			}
		} else {
			if _, err := s.readPart(c.ID, manifest, index); err == nil {
				stored = append(stored, index)
			}
		}
	}
	if manifest.Complete && len(stored) != len(manifest.Parts) {
		manifest.Complete = false
		if err := s.writeManifest(c.ID, manifest); err != nil {
			return storeIOError(err)
		}
	}
	return 200, struct {
		Stored []int `json:"stored"`
	}{stored}
}

func (s *Store) putPart(id string, index int, data []byte) (int, any) {
	manifest, err := s.readManifest(id)
	if err != nil {
		return storeStatus(425)
	}
	if index >= len(manifest.Parts) || len(data) != storePartSize(manifest, index) ||
		storeHash(data) != manifest.Parts[index] {
		return storeStatus(400)
	}
	if _, err := s.readPart(id, manifest, index); err == nil {
		return 200, struct{}{}
	}
	path, label := s.fileLocation(id, storePartName(index))
	if err := s.encryptedWrite(path, label, data); err != nil {
		return storeIOError(err)
	}
	return 200, struct{}{}
}

func (s *Store) finishFile(id string) (int, any) {
	manifest, err := s.readManifest(id)
	if err != nil {
		return storeStatus(425)
	}
	for index := range manifest.Parts {
		if _, err := s.readPart(id, manifest, index); err != nil {
			if manifest.Complete {
				manifest.Complete = false
				if err := s.writeManifest(id, manifest); err != nil {
					return storeIOError(err)
				}
			}
			return storeStatus(425)
		}
	}
	if !manifest.Complete {
		manifest.Complete = true
		if err := s.writeManifest(id, manifest); err != nil {
			return storeIOError(err)
		}
	}
	return 200, struct{}{}
}
