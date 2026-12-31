# Building and releasing Trellis

To use the Mac app, [install the signed release or Homebrew cask](../README.md#get-started). The steps below are for contributors and release maintainers.

## Build from source

Use an Apple silicon Mac with macOS 14 or later, Git, [Node.js 24](https://nodejs.org/), and npm. For a reproducible build of the current release, use a clean checkout of its tag.

```sh
git clone --branch v0.3.0 https://github.com/Trellisatelier/trellis.git
cd trellis
npm ci
```

For ongoing development, clone the repository without `--branch v0.3.0` and work from `main`. Run `npm run dev` for live reloading. To create and open a local app, run the following commands.

```sh
npm run app
open dist/mac-arm64/Trellis.app
```

The local app uses an ad hoc signature. The [published Mac build](https://github.com/Trellisatelier/trellis/releases/latest) uses Developer ID signing and Apple notarization. Both use the same [agent setup and optional tools](../README.md#agents-and-services).

## Include Tailscale

The release includes a helper for **From anywhere** connections. For a local build, install [Go](https://go.dev/dl/) compatible with [tailscale/go.mod](../tailscale/go.mod), then run `npm run tailscale` **before** starting or packaging Trellis. The script places the helper and its licenses in `vendor/tailscale`. Same-network pairing works without the helper.

To test a connection against a local stand-in for the Tailscale servers, run the following from the repository root.

```sh
(cd tailscale && go test -tags ts_omit_logtail ./...)
```

## Test the desktop app

```sh
npm run verify
```

This runs type checking, builds the desktop app and runs `npm test`. The tests use the compiled app and stand-in agents. Up to four test files run at once to limit contention between desktop sessions and local fixtures. The real speech model test runs only when the model is already in Trellis’s folder or `TRELLIS_MODEL` points to it. Run `npm run test:live` separately to exercise real agent accounts. Those calls can use paid allowance.

Use the [comparison exercise](field-tests/agent-comparison.md) to check numeric regressions offline or compare a workflow with a standalone agent on identical input.

Run `npm run verify:app` to rebuild the local Apple silicon app, verify its ad hoc signature and test six workflows against the packaged executable. These cover creating a quick draft, previewing a template, navigating repeated numbers, retrying an unavailable evidence scan, reading long references and managing edited version folders. Each session uses a temporary data folder.

For [device pairing](devices.md) and updates, run the focused tests after building.

```sh
node --test test/devices.test.ts test/companion.test.ts test/updates.test.ts
node --test --test-name-pattern='devices: a phone' test/app.test.ts
```

Set `TRELLIS_APP` to the executable inside a packaged app to test that build, for example `$PWD/dist/mac-arm64/Trellis.app/Contents/MacOS/Trellis`. The native iPhone and iPad project and simulator tests live on [ios-development-0.3.0](https://github.com/Trellisatelier/trellis/tree/ios-development-0.3.0/ios). The Mac build includes the pairing service and browser workspace. It builds independently of Xcode’s iOS project.

## Maintain assets

- Run `build/icon.sh` after editing `build/icon.svg`.
- Run `npm run words` to ask Claude to translate new English interface text into the other 12 languages. Review the changes before committing.
- Run `node build/skills.ts` to refresh the four bundled skills and their licenses.

### Refresh the product tour

Capture each release in its own directory so GitHub readers get fresh images. For 0.3.0, run `node test/tour.ts docs/images/0.3.0` after building the app. To capture a packaged release, set `TRELLIS_APP` to the absolute path of the executable inside `Trellis.app/Contents/MacOS`. The script uses temporary project and settings folders, stand-in agents, and two local Python programs. It writes six screenshots. Use a temporary output directory to preview them first.

Review the captures for clipping and private information. Update the image paths in `README.md` to use the new directory. Copy the same files to `assets/` in [trellis-web](https://github.com/Trellisatelier/trellis-web) and update the version, image URLs, tour descriptions, and Research demo together. The device map is captured separately.

## Package a public release

1. Set the version in `package.json` and the root entries in `package-lock.json`. Write the release notes in `docs/releases/`. Build the Tailscale helper and run the checks above.
2. Use an Apple Developer Program account with a **Developer ID Application** certificate. Store the notarization credentials with `xcrun notarytool store-credentials trellis` on the signing Mac. Keep credentials out of the repository.
3. Run `npm run release`. This builds the arm64 app with the hardened runtime, signs it, submits it for notarization, and generates distribution files locally. The command uses `--publish never`.
4. Validate the app with `codesign --verify --deep --strict`, `xcrun stapler validate`, and `spctl -a -t exec`. Check the copies inside both the disk image and ZIP. Verify the sizes and SHA-512 values in `latest-mac.yml` against the final files.
5. Create the matching `v<version>` tag from the tested commit. Attach **all five files** below to the GitHub release, verify the upload, and publish it as a stable release.

| File in the output directory | Purpose |
| --- | --- |
| `Trellis-<version>-arm64.dmg` | Mac installer and Homebrew download |
| `Trellis-<version>-arm64-mac.zip` | In-app update archive |
| Both matching `.blockmap` files | Block information for the two downloads |
| `latest-mac.yml` | Version, asset names, sizes, and checksums used for updates |

After publication, verify the public downloads. Update the [Homebrew tap](https://github.com/Trellisatelier/homebrew-trellis) with the version and the **DMG’s SHA-256**, then check the cask. Update the versioned links in the [README](../README.md) and [website](https://github.com/Trellisatelier/trellis-web). Confirm **Settings → Updates** offers the expected path for disk image, Homebrew, and source installations.
