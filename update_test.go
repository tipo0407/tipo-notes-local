package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestUpdateWaitsForExclusiveAccess(t *testing.T) {
	s := testLocalServer(t, t.TempDir())
	auth := testServerSetup(t, s)
	login := map[string]string{"password": testPassword}
	send := func(route, session string, status int) {
		testServerRequest(t, s, route, session, login, nil, status)
	}
	send("/api/update/prepare", "", 401)
	second := testResponseToken(t, testServerRequest(t, s, "/api/unlock", "", login, nil, 200))
	send("/api/update/prepare", auth, 409)
	send("/api/lock", second, 200)
	send("/api/update/prepare", auth, 200)
	send("/api/unlock", "", 409)
	send("/api/update/cancel", second, 401)
	send("/api/unlock", "", 409)
	send("/api/update/cancel", auth, 200)
	if !s.updateUntil.IsZero() {
		t.Fatal("update not released after cancellation")
	}
	send("/api/update/prepare", auth, 200)
	s.updateUntil = time.Now().Add(-time.Second)
	send("/api/unlock", "", 200)
}

func TestPendingUpdateHandshake(t *testing.T) {
	s := testLocalServer(t, t.TempDir())
	s.pendingUpdate = true
	testServerRequest(t, s, "/api/setup", "", nil, nil, 409)
	for _, input := range []string{"", "ready", "reply\n"} {
		waitForApp(s, strings.NewReader(input), true)
		testServerRequest(t, s, "/api/unlock", "", nil, nil, 409)
	}
	waitForApp(s, strings.NewReader("ready\n"), true)
	testServerSetup(t, s)
}

func TestOfflineEditorAssets(t *testing.T) {
	s := testLocalServer(t, t.TempDir())
	for _, path := range []string{
		"/markdown-it.min.js", "/markdown.js", "/notes.js", "/login.js", "/sync.js", "/files.js",
		"/imports.js", "/reader.js", "/sunset.js", "/print.js", "/pdf-engine.js", "/pdf-viewer.js", "/pages.css", "/pages.js", "/page-graph.js", "/anthology.css", "/anthology.js",
		"/notes.css", "/login.css", "/imports.css", "/reader.css", "/pdf-viewer.css",
	} {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		req.Host = testServerHost
		w := httptest.NewRecorder()
		s.ServeHTTP(w, req)
		contentType := "text/javascript"
		if strings.HasSuffix(path, ".css") {
			contentType = "text/css"
		}
		if w.Code != http.StatusOK || w.Body.Len() == 0 || !strings.HasPrefix(w.Header().Get("Content-Type"), contentType) {
			t.Fatalf("missing editor asset %s", path)
		}
		if !strings.Contains(w.Header().Get("Content-Security-Policy"), "connect-src 'self'") {
			t.Fatalf("external connections allowed for %s", path)
		}
	}
}
