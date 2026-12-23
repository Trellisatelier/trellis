#!/bin/sh
# Builds Trellis's own Tailscale device from tailscale/ into vendor/tailscale, with the licenses of everything in it.
# Needs Go: https://go.dev/dl/
set -e
cd "$(dirname "$0")/../tailscale"
out=../vendor/tailscale
mkdir -p "$out"
CGO_ENABLED=0 go build -tags ts_omit_logtail -trimpath -ldflags "-s -w" -o "$out/trellis-tailscale" .
{
  printf 'Go\n\n'; cat "$(go env GOROOT)/LICENSE"
  CGO_ENABLED=0 go list -deps -tags ts_omit_logtail -f '{{with .Module}}{{if not .Main}}{{.Path}} {{.Version}} {{.Dir}}{{end}}{{end}}' . | sort -u | while read -r name version dir; do
    [ -n "$name" ] || continue
    printf '\n\n==== %s %s\n\n' "$name" "$version"
    find "$dir" -maxdepth 1 -type f \( -iname 'LICENSE*' -o -iname 'LICENCE*' -o -iname 'COPYING*' -o -iname 'NOTICE*' -o -iname 'PATENTS*' \) -exec cat {} +
  done
} > "$out/licenses.txt"
