package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"syscall"
	"time"
)

const localAddress = "127.0.0.1:47831"
const rootURL = "http://" + localAddress + "/"

func dataDir() (string, error) {
	if v := os.Getenv("TIPO_NOTES_DATA_DIR"); v != "" {
		return filepath.Abs(v)
	}
	root, err := os.UserConfigDir()
	switch runtime.GOOS {
	case "windows":
		if dir := os.Getenv("LOCALAPPDATA"); dir != "" {
			root, err = dir, nil
		}
	case "darwin":
	default:
		root = os.Getenv("XDG_DATA_HOME")
		if !filepath.IsAbs(root) {
			home, e := os.UserHomeDir()
			if e != nil {
				return "", e
			}
			root = filepath.Join(home, ".local", "share")
		}
		err = nil
	}
	if err != nil {
		return "", err
	}
	return filepath.Join(root, "Tipo Notes Local"), nil
}

func openBrowser(url string) error {
	var command *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		command = exec.Command("/usr/bin/open", url)
	case "windows":
		command = exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", url)
	default:
		command = exec.Command("xdg-open", url)
	}
	if err := command.Start(); err != nil {
		return err
	}
	go command.Wait()
	return nil
}

// A fixed loopback listener is also our single-writer guard. A second launch
// only reuses a running instance if its random ID matches this profile.
func running(dir string) bool {
	data, e := os.ReadFile(filepath.Join(dir, "instance.json"))
	if e != nil {
		return false
	}
	var local struct{ Instance string }
	if json.Unmarshal(data, &local) != nil || len(local.Instance) != 43 {
		return false
	}
	c := &http.Client{Transport: &http.Transport{Proxy: nil, DisableKeepAlives: true}, Timeout: 3 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return errors.New("unexpected redirect") }}
	res, e := c.Get(rootURL + "api/status")
	if e != nil {
		return false
	}
	defer res.Body.Close()
	var status struct {
		Instance, Version string
		Ready             bool
	}
	return res.StatusCode == 200 && json.NewDecoder(io.LimitReader(res.Body, 2048)).Decode(&status) == nil && status.Ready && status.Instance == local.Instance && status.Version == version
}

func expose(url string, app, manual bool) {
	if app {
		fmt.Println(url)
		return
	}
	fmt.Println("拾页本地版 · Tipo Notes Local", version)
	if manual || openBrowser(url) != nil {
		fmt.Println("请在本机打开此地址，勿分享。Open privately on this computer.")
		fmt.Println(url)
	} else {
		fmt.Println("本地地址 · Local address", rootURL)
	}
}
func waitForApp(s *server, input io.Reader, pending bool) {
	if pending {
		var ack [6]byte
		if _, err := io.ReadFull(input, ack[:]); err != nil || string(ack[:]) != "ready\n" {
			return
		}
		s.mu.Lock()
		s.pendingUpdate = false
		s.mu.Unlock()
	}
	_, _ = io.Copy(io.Discard, input)
}

func run(app, manual, exclusive, pending bool) error {
	if pending && !app {
		return errors.New("--pending-update requires --app")
	}
	dir, e := dataDir()
	if e != nil || os.MkdirAll(dir, 0700) != nil {
		return errors.New("无法打开本地目录 / Cannot access the local data directory")
	}
	l, e := net.Listen("tcp4", localAddress)
	if e != nil {
		if exclusive || pending || !running(dir) {
			return errors.New("本地端口 47831 不可用。请关闭其他实例后重试。 / Port 47831 unavailable. Close any other instance and retry.")
		}
		expose(rootURL, app, manual)
		if app {
			io.Copy(io.Discard, os.Stdin)
		}
		return nil
	}
	defer l.Close()
	s, e := newServer(localAddress, dir)
	if e != nil {
		return errors.New("资料库配置缺失或损坏，已停止。请检查完整备份。 / Library metadata missing or damaged. Check your complete backup.")
	}
	s.pendingUpdate = pending
	mark, _ := json.Marshal(map[string]string{"instance": s.instance})
	if e = atomicWrite(filepath.Join(dir, "instance.json"), mark); e != nil {
		return errors.New("无法写入本地目录 / Cannot write to local storage")
	}
	srv := &http.Server{Handler: s, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 90 * time.Second, WriteTimeout: 2 * time.Minute, IdleTimeout: 30 * time.Second, MaxHeaderBytes: 1 << 15, ErrorLog: log.New(io.Discard, "", 0)}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	go func() {
		timer := time.NewTicker(time.Minute)
		defer timer.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case now := <-timer.C:
				s.mu.Lock()
				s.expire(now)
				s.mu.Unlock()
			}
		}
	}()
	url := rootURL
	if s.setup != "" {
		url += "#setup=" + s.setup
	}
	done := make(chan error, 1)
	go func() { done <- srv.Serve(l) }()
	expose(url, app, manual)
	if app {
		go func() { defer cancel(); waitForApp(s, os.Stdin, pending) }()
	} else {
		fmt.Println("请保留此窗口，用 Ctrl+C 退出。Keep this window open. Press Ctrl+C to quit.")
	}
	select {
	case <-ctx.Done():
		closing, stop := context.WithTimeout(context.Background(), 15*time.Second)
		defer stop()
		return srv.Shutdown(closing)
	case <-done:
		return errors.New("本地服务已停止 / Local server stopped")
	}
}

func main() {
	app := flag.Bool("app", false, "use the macOS application pipe")
	noOpen := flag.Bool("no-open", false, "print a private URL instead of launching a browser")
	exclusive := flag.Bool("no-reuse", false, "require a dedicated server for this application")
	pending := flag.Bool("pending-update", false, "hold library access until the Mac app commits its update")
	flag.Parse()
	if err := run(*app, *noOpen, *exclusive, *pending); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
