#!/bin/sh
set -eu
cd "$PROJECT_DIR/.."
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if [ -z "${NODE_BINARY:-}" ]; then
  NODE_BINARY=$(command -v node || true)
  if [ -z "$NODE_BINARY" ]; then
    for binary in "$HOME"/.nvm/versions/node/*/bin/node; do
      if [ -x "$binary" ]; then NODE_BINARY="$binary"; fi
    done
  fi
fi
if [ ! -x "$NODE_BINARY" ] || [ ! -d node_modules/vite ]; then
  echo "error: Install Node 24 and run npm ci in the Trellis repository before building. Set NODE_BINARY if needed."
  exit 1
fi
"$NODE_BINARY" ios/bundle.mjs

case "${CONFIGURATION:-}:${PLATFORM_NAME:-}:${OTHER_SWIFT_FLAGS:-}" in
  Debug:iphonesimulator:*TRELLIS_TEST*) cp test/ios/pdf-smoke.js "$TARGET_BUILD_DIR/$UNLOCALIZED_RESOURCES_FOLDER_PATH/Web/" ;;
esac
