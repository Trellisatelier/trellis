//go:build ts_omit_logtail

package main

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"tailscale.com/feature/buildfeatures"
	"tailscale.com/tsnet"
	"tailscale.com/tstest/integration"
	"tailscale.com/tstest/integration/testcontrol"
)

// A stand-in for Tailscale's servers on this computer: another device opens a page of Trellis through a real encrypted connection.
func TestAnotherDeviceReachesTrellis(t *testing.T) {
	if buildfeatures.HasLogTail {
		t.Fatal("sending logs must be left out")
	}
	control := &testcontrol.Server{DERPMap: integration.RunDERPAndSTUN(t, t.Logf, "127.0.0.1"), MagicDNSDomain: "test.ts.net", AllNodesSameUser: true}
	control.HTTPTestServer = httptest.NewUnstartedServer(control)
	control.HTTPTestServer.Start()
	t.Cleanup(control.HTTPTestServer.Close)

	short, err := os.MkdirTemp("", "tr-") // the path of a socket must be short
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(short) })
	socket := filepath.Join(short, "s")
	ln, err := net.Listen("unix", socket)
	if err != nil {
		t.Fatal(err)
	}
	go func() {
		_ = http.Serve(ln, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { _, _ = io.WriteString(w, "Trellis at "+r.Host) }))
	}()

	in, say := io.Pipe()
	hear, out := io.Pipe()
	done := make(chan error, 1)
	go func() { done <- run(in, out) }()
	first, _ := json.Marshal(settings{Dir: filepath.Join(short, "home"), Hostname: "trellis-test", Socket: socket, ControlURL: control.HTTPTestServer.URL})
	if _, err := say.Write(append(first, '\n')); err != nil {
		t.Fatal(err)
	}
	running := make(chan status, 1)
	go func() {
		for l := bufio.NewScanner(hear); l.Scan(); {
			var s status
			if json.Unmarshal(l.Bytes(), &s) == nil && s.State == "Running" && s.Address != "" {
				select {
				case running <- s:
				default:
				}
			}
		}
	}()
	var s status
	select {
	case s = <-running:
	case err := <-done:
		t.Fatal(err)
	case <-time.After(30 * time.Second):
		t.Fatal("it did not come up")
	}

	peer := &tsnet.Server{Dir: filepath.Join(short, "peer"), Hostname: "phone", ControlURL: control.HTTPTestServer.URL, Logf: func(string, ...any) {}, UserLogf: func(string, ...any) {}}
	defer peer.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	if _, err := peer.Up(ctx); err != nil {
		t.Fatal(err)
	}
	r, err := peer.HTTPClient().Get("http://" + s.Address + "/")
	if err != nil {
		t.Fatal(err)
	}
	defer r.Body.Close()
	if b, _ := io.ReadAll(r.Body); string(b) != "Trellis at "+s.Address {
		t.Fatalf("got %q", b)
	}
	_ = say.Close()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("it did not end with its input")
	}
}
