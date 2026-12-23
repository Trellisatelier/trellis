// Trellis's own device in the person's Tailscale network, made with Tailscale's tsnet library. The Tailscale app is not needed.
// What arrives on its port 80 goes to a private socket on this computer, where Trellis listens. The idea is Infinitary's
// (tailscale-helper, MIT License). It reads its settings as the first line of its input, then "sign-out", and ends with its input.
package main

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"os"
	"strings"
	"sync"
	"time"

	"tailscale.com/client/local"
	"tailscale.com/health"
	"tailscale.com/ipn"
	"tailscale.com/tsnet"
)

type settings struct {
	Dir        string `json:"dir"`
	Hostname   string `json:"hostname"`
	Socket     string `json:"socket"`
	ControlURL string `json:"controlURL"` // only for tests, which have a stand-in for Tailscale's own servers
}

// status is told to Trellis, one line of JSON each time it changes.
type status struct {
	State   string `json:"state"`
	Page    string `json:"page,omitempty"` // where the person signs in
	Name    string `json:"name,omitempty"`
	Address string `json:"address,omitempty"`
	Account string `json:"account,omitempty"`
	Note    string `json:"note,omitempty"` // why signing in does not work
}

func main() {
	if err := run(os.Stdin, os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(in io.Reader, out io.Writer) error {
	lines := bufio.NewScanner(in)
	if !lines.Scan() {
		return fmt.Errorf("no settings: %w", lines.Err())
	}
	var s settings
	if err := json.Unmarshal(lines.Bytes(), &s); err != nil {
		return err
	}
	_ = os.Setenv("TS_NO_LOGS_NO_SUPPORT", "true") // sending logs to Tailscale is also left out when it is built
	quiet := func(string, ...any) {}
	srv := &tsnet.Server{Dir: s.Dir, Hostname: s.Hostname, ControlURL: s.ControlURL, Logf: quiet, UserLogf: quiet}
	if err := srv.Start(); err != nil {
		return err
	}
	defer srv.Close()
	lc, err := srv.LocalClient()
	if err != nil {
		return err
	}
	ln, err := srv.Listen("tcp", ":80")
	if err != nil {
		return err
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go accept(ln, s.Socket)
	go watch(ctx, lc, out)
	for lines.Scan() {
		if lines.Text() == "sign-out" && lc.Logout(ctx) == nil {
			_ = lc.StartLoginInteractive(ctx) // so that signing in again is possible at once
		}
	}
	return nil
}

func accept(ln net.Listener, socket string) {
	for {
		c, err := ln.Accept()
		if err != nil {
			return
		}
		go func() {
			defer c.Close()
			to, err := net.DialTimeout("unix", socket, 5*time.Second)
			if err != nil {
				return // Trellis listens only while there is a device or a link
			}
			defer to.Close()
			var wg sync.WaitGroup
			wg.Add(2)
			for _, p := range [][2]net.Conn{{to, c}, {c, to}} {
				go func() {
					defer wg.Done()
					_, _ = io.Copy(p[0], p[1])
					if half, ok := p[0].(interface{ CloseWrite() error }); ok {
						_ = half.CloseWrite()
					} else {
						_ = p[0].Close()
					}
				}()
			}
			wg.Wait()
		}()
	}
}

func watch(ctx context.Context, lc *local.Client, out io.Writer) {
	var last, page, note string
	for ctx.Err() == nil {
		w, err := lc.WatchIPNBus(ctx, ipn.NotifyInitialState|ipn.NotifyInitialStatus|ipn.NotifyInitialHealthState)
		if err != nil {
			time.Sleep(500 * time.Millisecond)
			continue
		}
		for {
			n, err := w.Next()
			if err != nil {
				_ = w.Close()
				break
			}
			if n.BrowseToURL != nil {
				page = *n.BrowseToURL
			}
			if n.Health != nil {
				note = n.Health.Warnings[health.LoginStateWarnable.Code].Args[health.ArgError]
			}
			st, err := lc.StatusWithoutPeers(ctx)
			if err != nil {
				continue
			}
			if st.AuthURL != "" {
				page = st.AuthURL
			}
			if st.BackendState == "Running" {
				page = ""
			}
			now := status{State: st.BackendState, Page: page}
			if st.BackendState == "NeedsLogin" && page == "" {
				now.Note = note
			}
			if st.Self != nil {
				now.Name = strings.TrimSuffix(st.Self.DNSName, ".")
				if u, ok := st.User[st.Self.UserID]; ok {
					now.Account = u.LoginName
				}
			}
			for _, ip := range st.TailscaleIPs {
				if ip.Is4() {
					now.Address = ip.String()
				}
			}
			line, err := json.Marshal(now)
			if err == nil && string(line) != last {
				last = string(line)
				_, _ = fmt.Fprintln(out, last)
			}
		}
	}
}
