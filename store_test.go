package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"testing"
)

func testStore(t *testing.T) (*Store, string, []byte) {
	t.Helper()
	dir := t.TempDir()
	key := bytes.Repeat([]byte{0xa5}, 32)
	s, err := openStore(dir, key)
	if err != nil {
		t.Fatal(err)
	}
	return s, dir, key
}

func testCommand(t *testing.T, s *Store, command any, wantStatus int, reply any) {
	t.Helper()
	b, err := storeEncode(command)
	if err != nil {
		t.Fatal(err)
	}
	status, result := s.Handle(b, "", 0)
	if status != wantStatus {
		t.Fatalf("status %d, want %d", status, wantStatus)
	}
	if reply != nil {
		b, err := json.Marshal(result)
		if err != nil {
			t.Fatal(err)
		}
		if err := json.Unmarshal(b, reply); err != nil {
			t.Fatal(err)
		}
	}
}

func testSave(t *testing.T, s *Store, id, op string, base int64, doc any, wantStatus int) int64 {
	t.Helper()
	var reply struct {
		Seq int64 `json:"seq"`
	}
	testCommand(t, s, map[string]any{
		"action": "save", "id": id, "op": op, "base": base, "doc": doc, "mediaVersion": 1,
	}, wantStatus, &reply)
	return reply.Seq
}

func testRead(t *testing.T, s *Store, since int64) ([]storeRow, bool) {
	t.Helper()
	var reply struct {
		Changes []storeRow `json:"changes"`
		More    bool       `json:"more"`
	}
	testCommand(t, s, map[string]any{"action": "read", "since": since}, 200, &reply)
	if reply.Changes == nil {
		t.Fatal("changes must be an array")
	}
	return reply.Changes, reply.More
}

func TestStoreEncryptedPageHierarchyPersistsAfterReopen(t *testing.T) {
	s, dir, key := testStore(t)
	parent := map[string]any{
		"kind": "note", "title": "虚构文集", "html": "<p>虚构首页</p>", "book": "inbox",
		"created": 1, "updated": 1, "tags": []string{}, "pin": false, "star": false, "trash": false,
		"parentPageId": "", "sortOrder": 1024, "year": 2026, "icon": "📚",
		"readingStyle": "essay", "childStyle": "letter", "collection": true,
	}
	child := map[string]any{
		"kind": "note", "title": "虚构子页", "html": "<p>虚构正文</p>", "book": "inbox",
		"created": 2, "updated": 2, "tags": []string{}, "pin": false, "star": false, "trash": false,
		"parentPageId": "collection", "sortOrder": 2048, "year": 2026, "icon": "✦",
		"cover": "cover-id", "readingStyle": "letter",
	}
	if seq := testSave(t, s, "collection", "collection-create", 0, parent, 200); seq != 1 {
		t.Fatal("unexpected collection sequence")
	}
	if seq := testSave(t, s, "chapter", "chapter-create", 0, child, 200); seq != 2 {
		t.Fatal("unexpected child sequence")
	}
	// Reopen with the same key and verify the encrypted documents retain metadata.
	var err error
	s, err = openStore(dir, key)
	if err != nil {
		t.Fatal(err)
	}
	rows, more := testRead(t, s, 0)
	if more || len(rows) != 2 {
		t.Fatal("page hierarchy was not restored")
	}
	var got map[string]any
	if err := json.Unmarshal(rows[1].Doc, &got); err != nil {
		t.Fatal(err)
	}
	for field, want := range map[string]any{"parentPageId": "collection", "sortOrder": float64(2048), "year": float64(2026), "icon": "✦", "cover": "cover-id", "readingStyle": "letter"} {
		if got[field] != want {
			t.Fatalf("child field %s = %v, want %v", field, got[field], want)
		}
	}
	child["html"] = "<p>更新后的虚构正文</p>"
	child["updated"] = 3
	if seq := testSave(t, s, "chapter", "chapter-edit", rows[1].Seq, child, 200); seq != 3 {
		t.Fatal("incremental child edit failed")
	}
	delta, more := testRead(t, s, rows[1].Seq)
	if more || len(delta) != 1 {
		t.Fatal("incremental read did not return the edited page")
	}
	if err := json.Unmarshal(delta[0].Doc, &got); err != nil {
		t.Fatal(err)
	}
	if got["parentPageId"] != "collection" || got["html"] != "<p>更新后的虚构正文</p>" || got["year"] != float64(2026) {
		t.Fatal("incremental edit lost page hierarchy, metadata, or body")
	}
}

func TestStorePersistenceAndConflicts(t *testing.T) {
	s, dir, key := testStore(t)
	note := map[string]any{"kind": "note", "html": "<p>synthetic confidential marker</p>"}
	book := map[string]any{"kind": "book", "title": "synthetic book"}
	seq1 := testSave(t, s, "../../identifier", "one", 0, note, 200)
	seq2 := testSave(t, s, "book", "two", 0, book, 200)
	if seq1 != 1 || seq2 != 2 {
		t.Fatal("unexpected sequences")
	}
	if got := testSave(t, s, "../../identifier", "one", 0, note, 200); got != seq1 {
		t.Fatal("duplicate operation advanced the sequence")
	}
	updated := map[string]any{"kind": "note", "html": "replacement"}
	seq3 := testSave(t, s, "../../identifier", "three", seq1, updated, 200)
	var conflict struct {
		Current *storeRow `json:"current"`
	}
	testCommand(t, s, map[string]any{
		"action": "save", "id": "../../identifier", "op": "stale", "base": seq1, "doc": note, "mediaVersion": 1,
	}, 409, &conflict)
	if conflict.Current == nil || conflict.Current.Seq != seq3 || conflict.Current.Op != "three" {
		t.Fatal("conflict did not include current version")
	}
	testCommand(t, s, map[string]any{
		"action": "save", "id": "absent", "op": "stale", "base": seq1, "doc": note, "mediaVersion": 1,
	}, 409, &conflict)
	if conflict.Current != nil {
		t.Fatal("missing row should have null conflict current")
	}
	seq4 := testSave(t, s, "book", "delete", seq2, nil, 200)
	s, err := openStore(dir, key)
	if err != nil {
		t.Fatal(err)
	}
	rows, more := testRead(t, s, 1)
	if more || len(rows) != 2 || rows[0].Seq != seq3 || rows[1].Seq != seq4 || string(rows[1].Doc) != "null" {
		t.Fatal("latest versions and tombstone were not restored in sequence order")
	}
	if got := testSave(t, s, "../../identifier", "one", 0, note, 200); got != seq1 {
		t.Fatal("old operation acknowledgement was not preserved")
	}
	if got := testSave(t, s, "book", "delete", seq2, nil, 200); got != seq4 {
		t.Fatal("duplicate tombstone advanced the sequence")
	}
	if got := testSave(t, s, "book", "recreate", seq4, book, 200); got != seq4+1 {
		t.Fatal("high-water sequence did not resume")
	}
	rows, more = testRead(t, s, seq4+1)
	if more || len(rows) != 0 {
		t.Fatal("up-to-date cursor should return no changes")
	}
	entries, err := os.ReadDir(filepath.Join(dir, "rows"))
	if err != nil || len(entries) != 2 {
		t.Fatal("unexpected number of row snapshots")
	}
	for _, entry := range entries {
		raw, err := os.ReadFile(filepath.Join(dir, "rows", entry.Name()))
		if err != nil || !storeValidHash(strings.TrimSuffix(entry.Name(), ".row")) ||
			bytes.Contains(raw, []byte("replacement")) || bytes.Contains(raw, []byte("synthetic book")) {
			t.Fatal("row filename or encryption is invalid")
		}
	}
	if _, err := openStore(dir, bytes.Repeat([]byte{0x11}, 32)); err == nil {
		t.Fatal("wrong key loaded encrypted rows")
	}
}

func TestStoreListOrder(t *testing.T) {
	s, dir, key := testStore(t)
	note := map[string]any{"kind": "note", "html": "sample"}
	order := map[string]any{"kind": "listOrder", "noteOrder": []string{"n_2", "n-1"}}
	inbox := map[string]any{"kind": "listOrder", "noteOrder": []string{}}
	reset := map[string]any{"kind": "listOrder", "noteOrder": nil}
	testSave(t, s, "n-1", "note", 0, note, 200)
	if seq := testSave(t, s, "order:all", "all", 0, order, 200); seq != 2 {
		t.Fatal("unexpected order sequence")
	}
	if seq := testSave(t, s, "order:all", "all", 0, order, 200); seq != 2 {
		t.Fatal("retry advanced order sequence")
	}
	testSave(t, s, "order:inbox", "inbox", 0, inbox, 200)
	if seq := testSave(t, s, "order:all", "reset", 2, reset, 200); seq != 4 {
		t.Fatal("unexpected reset sequence")
	}
	var conflict struct {
		Current *storeRow `json:"current"`
	}
	testCommand(t, s, map[string]any{
		"action": "save", "id": "order:all", "op": "stale", "base": 2, "doc": order, "mediaVersion": 1,
	}, 409, &conflict)
	if conflict.Current == nil || conflict.Current.Seq != 4 || conflict.Current.Op != "reset" {
		t.Fatal("stale order write did not report current reset")
	}
	s, err := openStore(dir, key)
	if err != nil {
		t.Fatal(err)
	}
	rows, more := testRead(t, s, 0)
	if more || len(rows) != 3 {
		t.Fatal("unexpected document count")
	}
	for i, want := range []struct {
		id  string
		doc map[string]any
	}{{"n-1", note}, {"order:inbox", inbox}, {"order:all", reset}} {
		expected, err := json.Marshal(want.doc)
		if err != nil || rows[i].ID != want.id || !bytes.Equal(rows[i].Doc, expected) {
			t.Fatalf("unexpected document at position %d", i)
		}
	}
	delta, more := testRead(t, s, 3)
	if more || len(delta) != 1 || delta[0].Seq != 4 || delta[0].ID != "order:all" {
		t.Fatal("incremental reset was not restored")
	}
	if seq := testSave(t, s, "order:all", "all", 0, order, 200); seq != 2 {
		t.Fatal("old order acknowledgement was not preserved")
	}
}

func TestStoreListOrderValidation(t *testing.T) {
	s, _, _ := testStore(t)
	order := func(ids any) map[string]any {
		return map[string]any{"kind": "listOrder", "noteOrder": ids}
	}
	for _, id := range []string{"order:other", "order:all:extra", "n1", "b-folder", "inbox"} {
		testSave(t, s, id, "test", 0, order([]string{"n1"}), 400)
	}
	for _, id := range []string{"order:all", "order:inbox"} {
		for _, invalid := range []any{
			nil, map[string]any{"kind": "note"}, map[string]any{"kind": "book"},
			map[string]any{"kind": "listOrder"},
			map[string]any{"kind": "listOrder", "noteOrder": []string{"n1"}, "html": "<p>injection</p>"},
			map[string]any{"kind": "listOrder", "noteOrder": []string{"n1"}, "files": []any{}},
			order("n1"), order(map[string]bool{"n1": true}), order([]any{nil}), order([]int{1}),
			order([]string{"n1", "n1"}), order([]string{"b-folder"}), order([]string{"inbox"}),
			order([]string{"order:all"}), order([]string{"n1\n"}), order([]string{"笔记"}),
			order([]string{""}), order([]string{strings.Repeat("x", 81)}),
			order([]string{"<script>"}), order([]string{"__proto__", "__proto__"}),
		} {
			testSave(t, s, id, "test", 0, invalid, 400)
		}
	}
	rows, more := testRead(t, s, 0)
	if more || len(rows) != 0 {
		t.Fatal("invalid order created documents")
	}
}

func TestStoreListOrderPreservesLegacyID(t *testing.T) {
	s, dir, key := testStore(t)
	legacy := storeRecord{storeRow: storeRow{
		ID: "order:all", Op: "legacy", Seq: 1, Doc: json.RawMessage(`{"kind":"note","html":"sample"}`),
	}}
	if err := s.writeRecord(legacy); err != nil {
		t.Fatal(err)
	}
	s, err := openStore(dir, key)
	if err != nil {
		t.Fatal(err)
	}
	reset := map[string]any{"kind": "listOrder", "noteOrder": nil}
	testSave(t, s, "order:all", "order", 1, reset, 400)
	rows, more := testRead(t, s, 0)
	if more || len(rows) != 1 || !reflect.DeepEqual(rows[0], legacy.storeRow) {
		t.Fatal("legacy document was overwritten")
	}
}

func TestStorePaginationAndLargeBody(t *testing.T) {
	s, _, _ := testStore(t)
	large := map[string]any{"kind": "note", "html": strings.Repeat("x", storePageBytes+1)}
	small := map[string]any{"kind": "note", "html": "small"}
	testSave(t, s, "large", "a", 0, large, 200)
	testSave(t, s, "small", "b", 0, small, 200)
	page, more := testRead(t, s, 0)
	if len(page) != 1 || !more || page[0].ID != "large" {
		t.Fatal("oversized page document must be returned alone")
	}
	page, more = testRead(t, s, page[0].Seq)
	if len(page) != 1 || more || page[0].ID != "small" {
		t.Fatal("remaining page was lost")
	}
	tooLarge := map[string]any{"kind": "note", "html": strings.Repeat("z", storeHTMLMax+1)}
	testSave(t, s, "over", "c", 0, tooLarge, 413)
	if status, _ := s.Handle(make([]byte, storeJSONMax+1), "", 0); status != 413 {
		t.Fatal("oversized request did not receive 413")
	}
	for i := 0; i < storePageRows+1; i++ {
		testSave(t, s, fmt.Sprintf("row-%d", i), "create", 0, small, 200)
	}
	page, more = testRead(t, s, 2)
	if len(page) != storePageRows || !more {
		t.Fatal("row count limit was not applied")
	}
	page, more = testRead(t, s, page[len(page)-1].Seq)
	if len(page) != 1 || more {
		t.Fatal("final page did not exhaust the changes")
	}
}

func TestStoreConcurrentSaves(t *testing.T) {
	s, _, _ := testStore(t)
	start := make(chan struct{})
	status := make(chan int, 2)
	var workers sync.WaitGroup
	for i := 0; i < 2; i++ {
		workers.Add(1)
		go func(i int) {
			defer workers.Done()
			cmd := fmt.Sprintf(`{"action":"save","id":"same","op":"op%d","base":0,"doc":{"kind":"note","html":"example"},"mediaVersion":1}`, i)
			<-start
			code, _ := s.Handle([]byte(cmd), "", 0)
			status <- code
		}(i)
	}
	close(start)
	workers.Wait()
	close(status)
	counts := make(map[int]int)
	for code := range status {
		counts[code]++
	}
	if counts[200] != 1 || counts[409] != 1 {
		t.Fatalf("concurrent save status counts: %v", counts)
	}
	rows, _ := testRead(t, s, 0)
	if len(rows) != 1 || rows[0].Seq != 1 {
		t.Fatal("concurrent save corrupted row index")
	}
}

func TestStoreAttachmentLifecycle(t *testing.T) {
	s, dir, key := testStore(t)
	part1 := bytes.Repeat([]byte("x"), storeChunkSize)
	part2 := []byte("synthetic attachment original")
	parts := []string{storeHash(part1), storeHash(part2)}
	size := int64(len(part1) + len(part2))
	id := storeFileIdentity(size, parts)
	refs := []map[string]any{{"id": id, "size": size, "name": "sample.bin", "type": "application/octet-stream"}}
	note := map[string]any{"kind": "note", "html": "example", "files": refs}
	testSave(t, s, "n", "create", 0, note, 425)
	var started struct {
		Stored []int `json:"stored"`
	}
	start := map[string]any{"action": "fileStart", "id": id, "size": size, "parts": parts}
	finish := map[string]any{"action": "fileFinish", "id": id}
	info := map[string]any{"action": "fileInfo", "id": id}
	testCommand(t, s, start, 200, &started)
	if started.Stored == nil || len(started.Stored) != 0 {
		t.Fatal("new upload should contain no parts")
	}
	testCommand(t, s, info, 425, nil)
	testCommand(t, s, finish, 425, nil)
	if status, _ := s.Handle(part1, id, 0); status != 200 {
		t.Fatal("first part failed")
	}
	s, err := openStore(dir, key)
	if err != nil {
		t.Fatal(err)
	}
	testCommand(t, s, start, 200, &started)
	if !reflect.DeepEqual(started.Stored, []int{0}) {
		t.Fatal("resumed upload did not detect stored part")
	}
	if status, _ := s.Handle(part2, id, 0); status != 400 {
		t.Fatal("wrong part size/digest was accepted")
	}
	if status, _ := s.Handle(bytes.Repeat([]byte("z"), len(part2)), id, 1); status != 400 {
		t.Fatal("wrong part digest was accepted")
	}
	if status, _ := s.Handle(part2, id, 2); status != 400 {
		t.Fatal("out-of-range upload index was accepted")
	}
	if status, _ := s.Handle(part2, id, 1); status != 200 {
		t.Fatal("second part failed")
	}
	testSave(t, s, "n", "create", 0, note, 425)
	testCommand(t, s, finish, 200, nil)
	var meta storeManifest
	testCommand(t, s, info, 200, &meta)
	if meta.Size != size || !reflect.DeepEqual(meta.Parts, parts) {
		t.Fatal("file metadata differs from original")
	}
	get := func(index, wantStatus int, want []byte) {
		t.Helper()
		req := fmt.Sprintf(`{"action":"fileGet","id":%q,"index":%d}`, id, index)
		code, value := s.Handle([]byte(req), "", 0)
		if code != wantStatus {
			t.Fatalf("fileGet status %d, want %d", code, wantStatus)
		}
		if wantStatus == 200 {
			data, ok := value.([]byte)
			if !ok || !bytes.Equal(data, want) {
				t.Fatal("fileGet returned different original contents")
			}
		}
	}
	get(0, 200, part1)
	get(1, 200, part2)
	get(-1, 400, nil)
	get(2, 400, nil)
	seq := testSave(t, s, "n", "create", 0, note, 200)
	if seq != 1 {
		t.Fatal("failed attempts consumed sequence numbers")
	}
	path, _ := s.fileLocation(id, storePartName(1))
	ciphertext, err := os.ReadFile(path)
	if err != nil || bytes.Contains(ciphertext, part2) {
		t.Fatal("attachment was not encrypted")
	}
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	testCommand(t, s, info, 425, nil)
	testSave(t, s, "n", "update", seq, note, 425)
	testCommand(t, s, start, 200, &started)
	if !reflect.DeepEqual(started.Stored, []int{0}) {
		t.Fatal("missing part not reported for retry")
	}
	if status, _ := s.Handle(part2, id, 1); status != 200 {
		t.Fatal("missing part could not be restored")
	}
	testCommand(t, s, finish, 200, nil)
	testSave(t, s, "n", "update", seq, note, 200)
	if err := os.WriteFile(path, []byte("corrupt"), 0600); err != nil {
		t.Fatal(err)
	}
	get(1, 425, nil)
	testCommand(t, s, finish, 425, nil)
	testCommand(t, s, start, 200, &started)
	if !reflect.DeepEqual(started.Stored, []int{0}) {
		t.Fatal("corrupt part not reported for retry")
	}
}

func TestStoreZeroAndInvalidFiles(t *testing.T) {
	s, _, _ := testStore(t)
	empty := []string{}
	id := storeFileIdentity(0, empty)
	start := map[string]any{"action": "fileStart", "id": id, "size": 0, "parts": empty}
	testCommand(t, s, start, 200, nil)
	testCommand(t, s, map[string]any{"action": "fileFinish", "id": id}, 200, nil)
	var meta storeManifest
	testCommand(t, s, map[string]any{"action": "fileInfo", "id": id}, 200, &meta)
	if meta.Size != 0 || meta.Parts == nil || len(meta.Parts) != 0 {
		t.Fatal("zero-byte file metadata is invalid")
	}
	note := map[string]any{"kind": "note", "html": "", "body": map[string]any{"id": id, "size": 0}}
	testSave(t, s, "empty body", "save", 0, note, 200)
	note["body"] = map[string]any{"id": id, "size": storeHTMLMax + 1}
	testSave(t, s, "oversized body", "save", 0, note, 413)
	testCommand(t, s, map[string]any{"action": "fileStart", "id": id, "size": storeFileMax + 1, "parts": empty}, 413, nil)
	testCommand(t, s, map[string]any{"action": "fileStart", "id": id, "size": 1, "parts": empty}, 400, nil)
	testCommand(t, s, map[string]any{"action": "fileStart", "id": "../other", "size": 0, "parts": empty}, 400, nil)
	testCommand(t, s, map[string]any{"action": "fileInfo", "id": "unsafe"}, 400, nil)
	if status, _ := s.Handle(nil, "../other", 0); status != 400 {
		t.Fatal("path traversal was accepted in raw upload")
	}
	if status, _ := s.Handle(nil, id, -1); status != 400 {
		t.Fatal("negative upload index was accepted")
	}
	if status, _ := s.Handle(make([]byte, storeChunkSize+1), id, 0); status != 413 {
		t.Fatal("oversized chunk was accepted")
	}
	testCommand(t, s, map[string]any{"action": "save", "id": "n", "op": "x", "base": 0, "doc": nil}, 426, nil)
	testCommand(t, s, map[string]any{"action": "read", "since": -1}, 400, nil)
}
