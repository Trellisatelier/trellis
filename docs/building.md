# Building and releasing Trellis

## The Mac app

`npm run app` makes `Trellis.app` in `dist/mac-arm64`. It is signed for this computer only.

## The Tailscale part

`npm run tailscale` builds it before the app is made. It needs [Go](https://go.dev/dl/). Without this part the app works but cannot use Tailscale. `cd tailscale && go test -tags ts_omit_logtail` tests it against a stand-in for Tailscale's servers.

## Tests

`npm test` uses the built app, so run `npm run build` first. The test with the real speech model runs only if the model is on this computer, in Trellis's own folder or where `TRELLIS_MODEL` points. `npm run test:live` runs a few small steps on the real Claude, Codex and, if it is installed, Gemini.

## Icon, languages and skills

- The icon is `build/icon.svg`. Run `build/icon.sh` after changing it.
- `npm run words` translates new texts of the interface into the other 12 languages.
- `node build/skills.ts` fetches the four bundled skills again.

## An installer for other people

`npm run release` makes `dist/Trellis-<version>-arm64.dmg`, for Macs with an Apple chip and macOS 14 or newer. Apple checks it, so it opens on other Macs without a warning. This needs, once:

1. A membership in the [Apple Developer Program](https://developer.apple.com/programs/).
2. A "Developer ID Application" certificate: in Xcode, Settings, Accounts, Manage Certificates.
3. An [app-specific password](https://support.apple.com/102654), kept in your keychain: `xcrun notarytool store-credentials trellis`. It asks for the password, your Apple ID and your team ID.

Without them it stops and makes no installer. The people who get it need Claude Code and Codex, installed and signed in, and the other programs in the [README](../README.md#get-started) that their steps use.
