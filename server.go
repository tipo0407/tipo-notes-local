package main

import (
	"crypto/rand"
	"crypto/subtle"
	"embed"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

const version = "1.6.6"

//go:embed web/*.js web/*.css web/*.html
var assets embed.FS

func publicAsset(name string) string {
	b, err := assets.ReadFile("web/" + name)
	if err != nil {
		panic("missing web resource")
	}
	return string(b)
}
func entryPage() string {
	return strings.NewReplacer(
		"VERSION_VALUE", version,
		"<style>/*STYLE*/</style>", `<link rel="stylesheet" href="/notes.css"><link rel="stylesheet" href="/imports.css"><link rel="stylesheet" href="/reader.css"><link rel="stylesheet" href="/pdf-viewer.css"><link rel="stylesheet" href="/pages.css"><link rel="stylesheet" href="/anthology.css"><link rel="stylesheet" href="/login.css">`,
		"<body>", `<body class="locked">`+publicAsset("login.html"),
		`<script nonce="NONCE_VALUE">/*SCRIPT*/</script>`, `<script src="/login.js"></script>`,
	).Replace(publicAsset("index.html"))
}

type server struct {
	host, dir, instance, setup string
	page                       string
	mu                         sync.Mutex
	header                     *header
	store                      *Store
	sessions                   map[string]time.Time
	updateUntil                time.Time
	pendingUpdate              bool
	attempts                   int
	retry                      time.Time
}

func newServer(host, dir string) (*server, error) {
	h, err := readHeader(dir)
	if err != nil {
		return nil, err
	}
	s := &server{host: host, dir: dir, header: h, instance: token(), sessions: map[string]time.Time{}, page: entryPage()}
	if h == nil {
		s.setup = token()
	}
	return s, nil
}

func (s *server) expire(now time.Time) {
	for key, end := range s.sessions {
		if !now.Before(end) {
			delete(s.sessions, key)
		}
	}
	if len(s.sessions) == 0 && s.store != nil {
		s.updateUntil = time.Time{}
		clear(s.store.key)
		s.store = nil
	}
}

func (s *server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	h.Set("Cache-Control", "no-store")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("Cross-Origin-Resource-Policy", "same-origin")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("X-Frame-Options", "DENY")
	h.Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; worker-src blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
	if r.Host != s.host || r.URL.IsAbs() || r.URL.RawQuery != "" {
		w.WriteHeader(403)
		return
	}
	path := r.URL.Path
	if r.Method == "GET" {
		switch path {
		case "/":
			h.Set("Content-Type", "text/html; charset=utf-8")
			io.WriteString(w, s.page)
		case "/api/status":
			s.mu.Lock()
			s.expire(time.Now())
			sessions := len(s.sessions)
			ready := s.header != nil
			s.mu.Unlock()
			sendResult(w, 200, map[string]any{"ready": ready, "instance": s.instance, "version": version, "sessions": sessions})
		case "/login.css", "/login.js", "/notes.css", "/reader.css", "/imports.css", "/pdf-viewer.css", "/pages.css", "/anthology.css",
			"/imports.js", "/sunset.js", "/print.js", "/pdf-engine.js", "/pdf-viewer.js", "/page-graph.js", "/pages.js", "/reader.js", "/anthology.js",
			"/files.js", "/sync.js", "/markdown-it.min.js", "/markdown.js", "/notes.js":
			if strings.HasSuffix(path, ".css") {
				h.Set("Content-Type", "text/css; charset=utf-8")
			} else {
				h.Set("Content-Type", "text/javascript; charset=utf-8")
			}
			io.WriteString(w, publicAsset(path[1:]))
		default:
			w.WriteHeader(404)
		}
		return
	}
	if r.Method != "POST" || r.Header.Get("Origin") != "http://"+s.host || r.Header.Get("X-Tipo-Notes") != "1" {
		w.WriteHeader(403)
		return
	}
	kind, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	var limit int64 = 16 << 10
	id, index := "", -1
	bearer, prefixed := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !prefixed {
		bearer = ""
	}
	if path == "/api/sync" {
		s.mu.Lock()
		active := time.Now().Before(s.sessions[bearer])
		s.mu.Unlock()
		if !active {
			w.WriteHeader(401)
			return
		}
		limit = storeJSONMax
		if kind == "application/octet-stream" {
			var err error
			id = r.Header.Get("X-Tipo-File")
			index, err = strconv.Atoi(r.Header.Get("X-Tipo-Index"))
			if err != nil || index < 0 || !storeValidHash(id) {
				w.WriteHeader(400)
				return
			}
			limit = storeChunkSize
		} else if kind != "application/json" {
			w.WriteHeader(415)
			return
		}
	} else if kind != "application/json" {
		w.WriteHeader(415)
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, limit))
	if err != nil {
		w.WriteHeader(413)
		return
	}
	defer clear(body)
	s.mu.Lock()
	code, result := s.dispatch(path, bearer, body, id, index)
	s.mu.Unlock()
	sendResult(w, code, result)
}
func sendResult(w http.ResponseWriter, status int, v any) {
	if b, ok := v.([]byte); ok {
		w.Header().Set("Content-Type", "application/octet-stream")
		w.WriteHeader(status)
		w.Write(b)
		return
	}
	if v == nil {
		v = struct{}{}
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(v)
}

// Session transitions, key disposal and library operations share this lock.
// A response can be delivered without holding the lock.
func (s *server) dispatch(path, bearer string, body []byte, id string, index int) (int, any) {
	now := time.Now()
	s.expire(now)
	_, authed := s.sessions[bearer]
	// Reserve the last step of an in-app replacement. Do not interrupt open
	// browser sessions, and do not admit a new writer between check and exit.
	// The reservation expires even if the app closes unexpectedly.
	if path == "/api/update/prepare" || path == "/api/update/cancel" {
		if !authed {
			return 401, nil
		}
		if path == "/api/update/cancel" {
			s.updateUntil = time.Time{}
			return 200, nil
		}
		if len(s.sessions) != 1 {
			return 409, nil
		}
		s.updateUntil = now.Add(time.Minute)
		return 200, nil
	}
	if (s.pendingUpdate || s.updateUntil.After(now)) && (path == "/api/setup" || path == "/api/unlock" || path == "/api/password") {
		return 409, nil
	}
	switch path {
	case "/api/sync":
		if !authed {
			return 401, nil
		}
		return s.store.Handle(body, id, index)
	case "/api/lock":
		delete(s.sessions, bearer)
		s.expire(now)
		return 200, nil
	case "/api/password":
		if !authed {
			return 401, nil
		}
	case "/api/setup", "/api/unlock":
	default:
		return 404, nil
	}
	var in struct{ Setup, Password, Next string }
	if json.Unmarshal(body, &in) != nil {
		return 400, nil
	}
	if now.Before(s.retry) {
		return 429, nil
	}
	var key []byte
	if path == "/api/setup" {
		if s.header != nil {
			return 409, nil
		}
		if s.setup == "" || subtle.ConstantTimeCompare([]byte(in.Setup), []byte(s.setup)) != 1 {
			return 403, nil
		}
		if !validPassword(in.Password) {
			return 400, nil
		}
		key = make([]byte, 32)
		rand.Read(key)
		h, err := wrapKey(s.dir, in.Password, key)
		if err != nil {
			clear(key)
			return 500, nil
		}
		s.header = h
		s.setup = ""
	} else {
		if s.header == nil {
			return 409, nil
		}
		var err error
		key, err = s.header.unlock(in.Password)
		if errors.Is(err, errPassword) {
			s.attempts++
			if s.attempts >= 5 {
				s.retry = time.Now().Add(time.Second << min(5, s.attempts-5))
			}
			return 401, nil
		}
		if err != nil {
			return 500, nil
		}
	}
	defer clear(key)
	s.attempts = 0
	if path == "/api/password" {
		if !validPassword(in.Next) {
			return 400, nil
		}
		h, err := wrapKey(s.dir, in.Next, key)
		if err != nil {
			return 500, nil
		}
		s.header = h
		clear(s.sessions)
	}
	if s.store == nil {
		store, err := openStore(s.dir, key)
		if err != nil {
			return 500, nil
		}
		s.store = store
	}
	secret := token()
	s.sessions[secret] = time.Now().Add(12 * time.Hour)
	return 200, map[string]string{"token": secret}
}
