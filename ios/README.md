# Trellis Companion for iPhone and iPad

**Companion 1.1.0, development build 8** bundles the Trellis 0.3.0 workspace for iPhone and iPad. Use the [0.3.0 Mac release](https://github.com/Trellisatelier/trellis/releases/tag/v0.3.0) for the full workflow. Older hosts with shared workspace support can pair, but newer actions may be unavailable.

Check out `ios-development-0.3.0` for this Xcode project and its Swift tests. The `main` branch maintains the Mac app and pairing service. When bringing later Mac changes into this branch, preserve the native client and simulator tests.

## Build and pair

1. On a Mac with Xcode 16 or later and Node 24, run `npm ci` at the repository root. Use the published Mac release or build a local host with `npm run app`. For a local build, quit any running Trellis for Mac and open `dist/mac-arm64/Trellis.app`.
2. Open `ios/Trellis.xcodeproj`. Select the Trellis scheme and an iPhone or iPad running iOS 17 or later. Select a signing team for a physical device. Xcode runs Vite through `ios/bundle.sh` and embeds the renderer in the app. If Xcode cannot find Node, set the build setting `NODE_BINARY` to the full path of the Node 24 executable.
3. On the Mac, open **Settings → Devices → Add a device → iOS app (preview)**. Scan the QR code in Trellis or paste the invitation in the app. Confirm the address and allow local network access. Existing iOS pairings are reused when upgrading in place. Review the data sharing notice and allow AI processing to enter the workspace.
4. Use the monitor icon to reconnect or forget the Mac. iPhone starts with the step list and iPad offers the full workflow map when space permits. Tap **Trellis** for a new project. Return inserts a line break in chat. Send with the button or Command-Return.
5. Use the paperclip or the project menu to send files and photos. Uploads are limited to 50 MB each. The Photos picker sends a JPEG resized to at most 4,096 pixels on its longest side without camera metadata. Choose Files for originals. Use the step menu to share text files or open PDFs and pictures in Quick Look.

## Workflow graphs

Tap **Weave** to see the graph. Pinch on the graph to zoom, drag with one finger to pan, or use **−** and **+**. Tap the percentage to reset to 100% or the corner icon to fit the whole graph. Zooming keeps the chat and controls at their usual size.

Tap **Connect**, then the source and destination steps. Confirm the change on the next screen. For a review loop, connect the reviewer back to an earlier step. Tap the dashed line’s label to change the feedback version or disconnect it.

Feedback and round notes require Mac 0.2.8 or later. Older hosts still support zoom and ordinary connections. The companion bundles its workspace at build time, so updating the Mac alone does not update the installed iOS interface.

## Review a PDF

Open a draft or proposal in **Pages**. Pinch on the document or use the controls above it to zoom. Tap the percentage to reset. Select text and tap **Revise selected passage** to review the exact wording and enter an instruction. The Mac applies and checks the edit. **Open and share PDF** opens the system preview.

Trellis compiles LaTeX on the paired Mac. The device renders the PDF using the bundled PDF.js worker. Reading and zooming require no model. Project folder renames, Finder actions and account management stay on the Mac.

## Updating Companion

Open **Settings → Updates** to see the installed Companion version and build. Tap **View in App Store** to open [Trellis Companion](https://apps.apple.com/app/id6852337401). After public release, tap **Update** if offered.

The same link is available on the pairing screen, in **Mac connection** and when your Mac is offline. To update Trellis for Mac, use **Settings → Updates** on the Mac.

## Voice input

Tap the microphone in a project, a step conversation, **All projects** or a new project. The same control is available when writing step instructions, providing written inputs or asking for a change. On iPhone the message box stays at the bottom while you scroll. Tap the clock icon to open conversation history. Sending a message opens the conversation so you can read the reply.

Allow Speech Recognition and Microphone when prompted. Speak, tap **Done speaking**, then **Insert text**. Dictation replaces the selected text or inserts at the cursor. Review the draft and send it yourself. Cancel to keep the draft unchanged. Audio is processed on the device. If the system language lacks on-device speech support, use keyboard dictation or type instead.

## How it works

- `ios/bundle.mjs` builds `src/ui/index.html` and its imports with the same translation plugin and React components as the Mac. The app serves only its bundled files at `trellis-ui://app`. It needs no local server or JavaScript runtime installation on the phone.
- `src/ui/web.ts` provides the same remote API, binary decoding and events on both platforms. `src/ui/ios.ts` adapts the transport and device actions. Swift accepts messages from the main bundled page only. External web addresses open outside the workspace.
- Swift owns the pinned TLS session and the Keychain credential. Each pairing has its own WebKit store for reading positions and preferences. The app covers the workspace when inactive and closes the stream in the background. A resumed session keeps the current interface. A fresh server session reloads the workspace. Commands are never automatically retried.
- The Mac handles project files, models, approvals and execution. Sign-in, local folder selection, device administration and other Mac-only actions retain the browser restrictions. See [the device protocol](../docs/devices.md).

## Verification

From the repository root, run `npm run types`, `npm run build`, `npm run test:ios` and `node --test test/devices.test.ts test/companion.test.ts test/phone-graph.test.ts`. The Swift test uses a temporary HTTPS listener and exercises certificate rejection, pairing, uploads, binary replies, events, reconnect and removal.

For a smoke test, boot an iPhone or iPad simulator in Xcode. Run the commands below with one booted simulator, or replace `booted` with one or more simulator IDs. This installs an isolated debug bundle, pairs it with a temporary Mac host using fake agents and saves screenshots in the printed paths. Inspect the project and approval controls on each screen. The normal app does not have the test invitation shortcut or loopback route.

```sh
xcodebuild -project ios/Trellis.xcodeproj -scheme Trellis -configuration Debug \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath ios/DerivedData \
  OTHER_SWIFT_FLAGS='$(inherited) -D TRELLIS_TEST' \
  PRODUCT_BUNDLE_IDENTIFIER=org.trellis.sim.workspacetest CODE_SIGN_IDENTITY=- build
node test/ios/simulator.ts ios/DerivedData/Build/Products/Debug-iphonesimulator/Trellis.app booted
```

To test PDF rendering, zoom and passage selection, run the same simulator command with `TRELLIS_TEST_PDF=1`. Set `TRELLIS_APP` to the signed Mac 0.3.0 executable to check compatibility with the public release. The simulator opens a two-page draft and stops when the selected text appears in the revision form, before sending any instruction.

Before distribution, check graph pinch and pan on both devices, camera pairing, local network permission, keyboard behavior, attachments and the system share sheet on physical hardware. Test voice input with both permissions granted and each permission denied. Verify cancellation, cursor insertion, switching projects, and that backgrounding the app stops the microphone.
