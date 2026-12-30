package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const (
	testServerHost = "127.0.0.1:47831"
	testPassword   = "synthetic test password"
	testNextPass   = "synthetic replacement password"
)

func testLocalServer(t *testing.T, dir string) *server {
	t.Helper()
	s, err := newServer(testServerHost, dir)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func testServerRequest(t *testing.T, s *server, path, bearer string, value any, modify func(*http.Request), wantStatus int) *httptest.ResponseRecorder {
	t.Helper()
	body, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest(http.MethodPost, path, bytes.NewReader(body))
	req.Host = testServerHost
	req.Header.Set("Origin", "http://"+testServerHost)
	req.Header.Set("X-Tipo-Notes", "1")
	req.Header.Set("Content-Type", "application/json")
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	if modify != nil {
		modify(req)
	}
	w := httptest.NewRecorder()
	s.ServeHTTP(w, req)
	if w.Code != wantStatus {
		t.Fatalf("%s status %d, want %d", path, w.Code, wantStatus)
	}
	return w
}

func testResponseToken(t *testing.T, w *httptest.ResponseRecorder) string {
	t.Helper()
	var response struct {
		Token string `json:"token"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil || len(response.Token) != 43 {
		t.Fatal("session token response invalid")
	}
	return response.Token
}

func testServerSetup(t *testing.T, s *server) string {
	t.Helper()
	w := testServerRequest(t, s, "/api/setup", "", map[string]string{
		"setup": s.setup, "password": testPassword,
	}, nil, 200)
	return testResponseToken(t, w)
}

func TestServerRequestBoundaryAndSetup(t *testing.T) {
	dir := t.TempDir()
	s := testLocalServer(t, dir)
	payload := map[string]string{"setup": s.setup, "password": testPassword}
	testServerRequest(t, s, "/api/setup", "", payload, func(r *http.Request) {
		r.Host = "untrusted.example"
	}, 403)
	testServerRequest(t, s, "/api/setup", "", payload, func(r *http.Request) {
		r.Header.Set("Origin", "https://untrusted.example")
	}, 403)
	testServerRequest(t, s, "/api/setup", "", payload, func(r *http.Request) {
		r.Header.Del("Origin")
	}, 403)
	testServerRequest(t, s, "/api/setup", "", payload, func(r *http.Request) {
		r.Header.Del("X-Tipo-Notes")
	}, 403)
	testServerRequest(t, s, "/api/setup", "", payload, func(r *http.Request) {
		r.Header.Set("Content-Type", "text/plain")
	}, 415)
	testServerRequest(t, s, "/api/setup", "", map[string]string{
		"setup": "incorrect", "password": testPassword,
	}, nil, 403)
	testServerRequest(t, s, "/api/setup", "", map[string]string{
		"setup": s.setup, "password": "too short",
	}, nil, 400)
	if _, err := os.Stat(filepath.Join(dir, headerName)); !os.IsNotExist(err) {
		t.Fatal("unauthorized setup changed the vault")
	}
	req := httptest.NewRequest(http.MethodGet, "/api/status", nil)
	req.Host = testServerHost
	w := httptest.NewRecorder()
	s.ServeHTTP(w, req)
	if w.Code != 200 || strings.Contains(w.Body.String(), s.setup) {
		t.Fatal("status endpoint exposes setup capability")
	}
	if w.Header().Get("Cache-Control") != "no-store" || w.Header().Get("X-Frame-Options") != "DENY" {
		t.Fatal("required local security headers are missing")
	}
	secret := testServerSetup(t, s)
	testServerRequest(t, s, "/api/setup", "", payload, nil, 409)
	testServerRequest(t, s, "/api/sync", "", map[string]any{"action": "read", "since": 0}, nil, 401)
	testServerRequest(t, s, "/api/sync", secret, map[string]any{"action": "read", "since": 0}, nil, 200)
}

func TestServerSessionsPasswordAndRestart(t *testing.T) {
	dir := t.TempDir()
	s := testLocalServer(t, dir)
	secret := testServerSetup(t, s)
	testServerRequest(t, s, "/api/unlock", "", map[string]string{
		"password": "incorrect password",
	}, nil, 401)
	second := testResponseToken(t, testServerRequest(t, s, "/api/unlock", "", map[string]string{
		"password": testPassword,
	}, nil, 200))
	read := map[string]any{"action": "read", "since": 0}
	save := map[string]any{
		"action": "save", "id": "sample", "op": "create", "base": 0,
		"doc": map[string]string{"kind": "note", "html": "synthetic note"}, "mediaVersion": 1,
	}
	testServerRequest(t, s, "/api/sync", secret, save, nil, 200)
	testServerRequest(t, s, "/api/sync", second, read, nil, 200)
	testServerRequest(t, s, "/api/password", "", map[string]string{
		"password": testPassword, "next": testNextPass,
	}, nil, 401)
	third := testResponseToken(t, testServerRequest(t, s, "/api/password", secret, map[string]string{
		"password": testPassword, "next": testNextPass,
	}, nil, 200))
	testServerRequest(t, s, "/api/sync", secret, read, nil, 401)
	testServerRequest(t, s, "/api/sync", second, read, nil, 401)
	testServerRequest(t, s, "/api/sync", third, read, nil, 200)
	store := s.store
	testServerRequest(t, s, "/api/lock", third, map[string]any{}, nil, 200)
	testServerRequest(t, s, "/api/sync", third, read, nil, 401)
	if s.store != nil || !bytes.Equal(store.key, make([]byte, 32)) {
		t.Fatal("locking last session did not discard the key")
	}
	s = testLocalServer(t, dir)
	testServerRequest(t, s, "/api/unlock", "", map[string]string{"password": testPassword}, nil, 401)
	testServerRequest(t, s, "/api/unlock", "", map[string]string{"password": "incorrect password"}, nil, 401)
	restarted := testResponseToken(t, testServerRequest(t, s, "/api/unlock", "", map[string]string{
		"password": testNextPass,
	}, nil, 200))
	w := testServerRequest(t, s, "/api/sync", restarted, read, nil, 200)
	var restored struct {
		Changes []storeRow `json:"changes"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &restored); err != nil || len(restored.Changes) != 1 ||
		restored.Changes[0].ID != "sample" || !bytes.Contains(restored.Changes[0].Doc, []byte("synthetic note")) {
		t.Fatal("vault state did not survive restart and password change")
	}
	store = s.store
	s.mu.Lock()
	s.sessions[restarted] = time.Now().Add(-time.Second)
	s.expire(time.Now())
	s.mu.Unlock()
	testServerRequest(t, s, "/api/sync", restarted, read, nil, 401)
	if s.store != nil || !bytes.Equal(store.key, make([]byte, 32)) {
		t.Fatal("expired last session did not discard the key")
	}
}

func TestServerMissingHeaderProtection(t *testing.T) {
	dir := t.TempDir()
	s := testLocalServer(t, dir)
	testServerSetup(t, s)
	if err := os.Rename(filepath.Join(dir, headerName), filepath.Join(dir, "header.backup")); err != nil {
		t.Fatal(err)
	}
	if _, err := newServer(testServerHost, dir); err == nil {
		t.Fatal("missing header for existing data should halt startup")
	}
	if _, err := os.Stat(filepath.Join(dir, headerName)); !os.IsNotExist(err) {
		t.Fatal("missing header was silently replaced")
	}
}
