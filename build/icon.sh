#!/bin/sh
# Makes icon.icns from icon.svg, with tools that are part of macOS. Run it after changing the picture.
set -e
cd "$(dirname "$0")"
set=$(mktemp -d)/icon.iconset; mkdir "$set"
for n in 16 32 128 256 512; do
  sips -s format png -z $n $n icon.svg --out "$set/icon_${n}x${n}.png" >/dev/null
  sips -s format png -z $((n * 2)) $((n * 2)) icon.svg --out "$set/icon_${n}x${n}@2x.png" >/dev/null
done
iconutil -c icns "$set" -o icon.icns
