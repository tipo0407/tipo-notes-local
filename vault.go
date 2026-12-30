package main

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"unicode/utf8"
)

const rounds = 600_000
const headerName = "vault.json"

var errPassword = errors.New("incorrect password or damaged vault")
var errConfig = errors.New("invalid local vault")

type header struct {
	Version int    `json:"version"`
	Salt    []byte `json:"salt"`
	Wrapped []byte `json:"wrapped"`
}

func token() string {
	b := make([]byte, 32)
	rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}
func aead(key []byte) (cipher.AEAD, error) {
	c, e := aes.NewCipher(key)
	if e != nil {
		return nil, e
	}
	return cipher.NewGCMWithRandomNonce(c)
}
func sealData(key []byte, label string, plain []byte) ([]byte, error) {
	c, e := aead(key)
	if e != nil {
		return nil, e
	}
	return c.Seal(nil, nil, plain, []byte("TipoNotesLocal/v1/"+label)), nil
}
func openData(key []byte, label string, box []byte) ([]byte, error) {
	c, e := aead(key)
	if e != nil {
		return nil, e
	}
	return c.Open(nil, nil, box, []byte("TipoNotesLocal/v1/"+label))
}

// Temp and target share a directory. Never truncate a working file on a failed write.
func atomicWrite(path string, body []byte) error {
	dir := filepath.Dir(path)
	f, e := os.CreateTemp(dir, ".pending-*")
	if e != nil {
		return e
	}
	defer os.Remove(f.Name())
	_, e = f.Write(body)
	if e == nil {
		e = f.Sync()
	}
	closeErr := f.Close()
	if e != nil {
		return e
	}
	if closeErr != nil {
		return closeErr
	}
	if e = os.Rename(f.Name(), path); e != nil {
		return e
	}
	if d, err := os.Open(dir); err == nil {
		_ = d.Sync()
		d.Close()
	}
	return nil
}
func readHeader(dir string) (*header, error) {
	b, e := os.ReadFile(filepath.Join(dir, headerName))
	if errors.Is(e, os.ErrNotExist) {
		// An absent header must never silently replace the keys of an existing library.
		entries, err := os.ReadDir(dir)
		if err != nil {
			return nil, err
		}
		for _, entry := range entries {
			if entry.Name() != "instance.json" && entry.Name() != ".DS_Store" {
				return nil, errConfig
			}
		}
		return nil, nil
	}
	if e != nil {
		return nil, e
	}
	var h header
	if json.Unmarshal(b, &h) != nil || h.Version != 1 || len(h.Salt) != 32 || len(h.Wrapped) != 60 {
		return nil, errConfig
	}
	return &h, nil
}
func validPassword(s string) bool {
	return utf8.ValidString(s) && utf8.RuneCountInString(s) >= 10 && len(s) <= 1024
}
func wrapKey(dir, password string, key []byte) (*header, error) {
	if !validPassword(password) || len(key) != 32 {
		return nil, errConfig
	}
	h := &header{Version: 1, Salt: make([]byte, 32)}
	rand.Read(h.Salt)
	derived, e := pbkdf2.Key(sha256.New, password, h.Salt, rounds, 32)
	if e != nil {
		return nil, e
	}
	defer clear(derived)
	h.Wrapped, e = sealData(derived, "master", key)
	if e != nil {
		return nil, e
	}
	b, e := json.Marshal(h)
	if e != nil {
		return nil, e
	}
	if e = atomicWrite(filepath.Join(dir, headerName), b); e != nil {
		return nil, e
	}
	return h, nil
}
func (h *header) unlock(password string) ([]byte, error) {
	if !validPassword(password) {
		return nil, errPassword
	}
	derived, e := pbkdf2.Key(sha256.New, password, h.Salt, rounds, 32)
	if e != nil {
		return nil, e
	}
	defer clear(derived)
	key, e := openData(derived, "master", h.Wrapped)
	if e != nil || len(key) != 32 {
		return nil, errPassword
	}
	return key, nil
}
