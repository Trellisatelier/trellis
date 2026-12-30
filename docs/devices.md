# Connecting to Trellis

Your Mac runs the project. A paired device lets you follow progress, send a message to the coordinator, start or stop steps, and review work. Keep Trellis open and the Mac awake.

| What you have | Where to start |
| --- | --- |
| A phone, tablet, or computer with a browser | [Connect in a browser](#connect-in-a-browser). Safari on iPhone and iPad works without the companion. |
| Trellis Companion on iPhone or iPad | [Pair the native preview](#pair-an-iphone-or-ipad-with-the-native-preview) with Trellis for Mac 0.2.7 or later for the shared workspace. |

The [website demo](https://trellisatelier.com/#workflows) uses sample responses. To reach your own projects, start in **Settings → Devices → Add a device** on your Mac.

**Keep the invitation private.** Anyone who redeems it can read projects and take actions. It works once, expires in ten minutes, and stops working after ten incorrect attempts. Cancel it on the Mac if you shared it accidentally. Switching between browser and native app invitations replaces the previous code.

## Connect in a browser

1. Choose **Same network** on a trusted local network. If the devices are apart or the network isolates them, choose **From anywhere** and connect both ends to the same Tailscale network. The published Mac build includes its own Tailscale helper.
2. Scan the browser QR code with the other device’s camera. Alternatively, open the address shown on the Mac and enter its eight-character code. The QR code and copied link use the Mac’s private IP address on the local network. The local HTTPS certificate is self-signed. Check the address against the Mac before proceeding. The Tailscale browser route uses HTTP inside the private tunnel.
3. Name the device and press **Connect**. Check its name on the Mac. Return using the same browser and address. A different browser or address may require pairing again.

The browser supports file uploads and draft review. Manage sign-ins, service keys, local folders, skills, and device access on the Mac.

## Pair an iPhone or iPad with the native preview

Look for [Trellis Companion on the App Store](https://apps.apple.com/app/id6852337401). If the app is unavailable, use the browser steps above.

**Trellis Companion 1.0.1** requires Trellis for Mac 0.2.7 or later. If the app prompts you to update the Mac, install the update, reopen Trellis and tap **Try again**. Your existing pairing is saved.

1. On the Mac, select **iOS app (preview)**. One invitation includes the available local and Tailscale routes.
2. In Trellis Companion on the iPhone or iPad, choose **Scan QR code**. To pair without the camera, select **Copy the link** on the Mac and use **Paste** in the app. You only need one method.
3. Check the Mac address, choose a device name, and confirm pairing. Allow local network access when prompted. The companion verifies the Mac’s certificate and saves its pairing in Keychain.
4. Choose **All projects** to open a project or **Trellis** to create one. Use the paperclip to add files and the microphone to dictate. On iPhone, tap the clock icon to view conversation history.
5. Open a step to review a draft, check evidence, request changes or approve the result. Use the monitor icon to manage the connection.

Open **Settings → Updates → View in App Store** to check for newer versions. See the [Companion privacy policy](https://trellisatelier.com/companion-privacy.html) for details on data sharing.

The app remembers one Mac and reconnects when you return. To change Macs, choose **Forget this Mac** in the companion and remove the pairing from the previous Mac too.

## Manage access

![Map of a connected iPad and a paused phone in Settings, with controls for the selected device](images/0.2.4/devices.png)

Open **Settings → Devices** on the Mac. Switch between **Map** and **List** to check which devices are online, how they connected, and when they were last seen. Select a device to rename it or change its access.

- **Pause access** disconnects the device and keeps its pairing. Choose **Resume access** on the Mac, then reload the browser or try again in the app.
- **Remove** ends the pairing. A new invitation is required to reconnect.
- Pausing or removing a device leaves work already running on the Mac in progress. Use the project’s stop control to halt local steps.

## Troubleshooting

| What happened | What to check |
| --- | --- |
| The Mac is waiting for the pairing page | Trellis waits for the browser to display the pairing form. A certificate warning on the phone can appear before this step. |
| The page keeps loading | Check that both devices are on the same private network. Scan a fresh QR code or try an alternate address shown on the Mac. If the network isolates devices, use **From anywhere** with Tailscale. |
| The code expired or the wrong app opened | Create a fresh invitation for the correct client. Scan native invitations from inside Trellis and browser invitations with the device camera. |
| The companion cannot verify the Mac | Check the connection and the Mac’s device list. If the Mac’s certificate changed, forget the old pairing and pair again directly from the Mac. |
| A command lost its connection | Reopen the project and check its state before repeating the command. |
| The wrong draft or project is open | Reopen the project, review the current draft and checks, and approve only the version you intend to use. |

## Native companion protocol v1

The reference for the connection pattern was [Infinitary's pairing and pinned iOS transport](https://github.com/infinitary-labs/infinitary-apps/tree/18787dc/ios/Infinitary/InfinitaryKit/Sources/InfinitaryKit). Trellis uses its own credentials, HTTPS requests, and server-sent events (SSE).

### Verify the Mac and pair once

The QR encodes a URI of the form below. The fragment uses URL-encoded query fields. Each `at` is one HTTPS origin.

```text
trellis://join#v=1&pin=<sha256>&code=<one-use-code>&until=<unix-ms>&at=https%3A%2F%2Fstudio.local%3A47630&at=https%3A%2F%2F192.168.1.8%3A47630&at=https%3A%2F%2F100.99.1.2%3A80
```

- Accept a QR scanned in the app or deliberately pasted from this Mac. Reject unknown versions, duplicate singleton fields, missing fields, expired invitations, and malformed routes. Only use the Mac's private IPv4 or local .local hostname on port 47630 and private Tailscale address on port 80. Development tests use a loopback address and temporary port.
- The pin is the lowercase hex SHA-256 fingerprint of the DER leaf certificate. Verify it during TLS establishment **before sending the code or any token**, including after switching routes. Use ephemeral sessions with no automatic cookies, credentials, redirects, or caches. A replacement certificate needs a fresh invitation. Never log the link, code, or token.
- Try `GET /v1/info` on the advertised routes. A matching pinned server returns `{"version":1}`. Probe other routes when a connection is unavailable. Use only a verified route. The Tailscale helper forwards TCP to the Mac, so `https://…:80` intentionally uses TLS on that port. The phone still needs a path to the same tailnet.
- Send **one** `POST /v1/pair` with `{"code":"…","name":"My iPad","kind":"tablet"}`. Use `phone` for an iPhone. The 32-byte random code uses unpadded base64url, is case-sensitive, and has the same lifetime and attempt limit as a browser code. Switching between browser and app invitations invalidates the previous code. Changing networks refreshes the displayed routes.
- HTTP 201 returns `{version,id,name,token,routes}`. Save the opaque token and pin in Keychain and keep the routes for reconnect. Only the hash of the secret is persisted by Trellis. If the response was lost, inspect Devices and remove the incomplete pairing before starting again.

Use `Authorization: Bearer <token>` after pairing. Native calls never carry cookies or an Origin header. Use `Content-Type: application/json` for every POST except the binary upload described below. `GET /v1/me` returns the current `{version,features,id,name,routes}` for a paired client. Refresh cached routes on reconnect, retaining the verified pin.

### Shared iOS workspace

The bundled web UI requires `web-ui-v1` in the `features` array of `GET /v1/me`. Keep the pairing when this feature is missing and prompt for a Mac update. Use the same native authorization, TLS pin and `X-Trellis-Page` header for all three routes.

- Open `GET /v1/web/events` and wait for `hello`. The stream sends the browser’s full `ready`, `changed`, `all` and `talk` events, plus `access` on revocation.
- Send a JSON argument array to `POST /v1/web/api/<method>`. This uses the browser’s remote permissions and response format, including `$bytes` for binary values.
- Send an attachment to `POST /v1/web/file` as `application/octet-stream` with the percent-encoded filename in `X-Name`. The Mac accepts up to 50 MB and returns a reference for the current page.

The shared workspace and original companion have separate project sessions even if they supply the same page ID. The remaining endpoints describe the original companion.

### Shared iOS workspace

The bundled web UI requires `web-ui-v1` in the `features` array of `GET /v1/me`. Keep the pairing when this feature is missing and prompt for a Mac update. Use the same native authorization, TLS pin and `X-Trellis-Page` header for all three routes.

- Open `GET /v1/web/events` and wait for `hello`. The stream sends the browser’s full `ready`, `changed`, `all` and `talk` events, plus `access` on revocation.
- Send a JSON argument array to `POST /v1/web/api/<method>`. This uses the browser’s remote permissions and response format, including `$bytes` for binary values.
- Send an attachment to `POST /v1/web/file` as `application/octet-stream` with the percent-encoded filename in `X-Name`. The Mac accepts up to 50 MB and returns a reference for the current page.

The shared workspace and original companion have separate project sessions even if they supply the same page ID. The remaining endpoints describe the original companion.

### Open a session and use a project

Generate a random page identifier per scene, such as a UUID. Supply it in `X-Trellis-Page` for the stream and commands. Open `GET /v1/events` and wait for the SSE event `hello` with a boolean `fresh` field before issuing commands. The page owns the current project independently of other windows.

| POST path | JSON body | Result |
| --- | --- | --- |
| `/v1/projects` | `{}` | Array of project cards |
| `/v1/open` | `{"folder":"…"}` | Project view for a folder returned by projects |
| `/v1/text` | `{"project":"…","id":"…","which":"draft"}` | Draft text or approved text with a version string such as `"2"` |
| `/v1/message` | `{"project":"…","text":"…","about":null}` | Message to the coordinator, optionally about a step ID |
| `/v1/run` | `{"project":"…","ids":["step-id"]}` | Start selected steps. Explicit null selects all |
| `/v1/stop` | `{"project":"…","id":"step-id"}` | Stop a step. Explicit null selects all |
| `/v1/approve` | `{"project":"…","id":"…","sha":"…","reason":"","keep":null}` | Approve the reviewed draft, optionally keeping selected IDs |

After opening a project, include its `project.id` as the `project` field on every text request and command. The Mac rejects a command if the session now has another project open.

HTTP 200 wraps results in `{"value":…}`. A successful operation with no result returns `{}`. Check for `{"error":"…"}` before treating the operation as successful. Use the exact digest of the draft shown to the user. The Mac checks it again. The native responses use a subset of Card and ProjectView from the [shared types](../src/shared/types.ts). Project lists include step summaries and state. Open the project to receive its conversation, checks and version digests. Ignore extra fields. The dispatcher accepts only explicitly supported operations.

### Optional workspace commands

Check for `workspace` in the `features` array of `/v1/me`. If absent, use the base commands above. Each request needs the same bearer credential and page ID. Include the open project’s ID as `project` except for the upload and creation requests. Use the digest from the displayed proposal or document. After a 409, refresh and review the current content before deciding again.

| POST path | Additional fields or body | Result |
| --- | --- | --- |
| `/v1/file` | Raw bytes, `application/octet-stream`, percent-encoded filename in `X-Name`, up to 50 MB | Temporary file reference scoped to this page |
| `/v1/create` | `text`, `how` (`plan`, `paper` or `grant`), `files` array of uploaded references | Opens the new project and returns its snapshot |
| `/v1/files` | Nonempty `files` array | Adds uploaded inputs to the project |
| `/v1/give` | Step `id` and either `text` or one reference in `files` | Supplies a requested input |
| `/v1/hush` | No additional fields | Stops the coordinator’s answer |
| `/v1/amend` | Message `id`, proposal `sha`, `step` ID and `text` | Updates a proposed step’s instructions |
| `/v1/decide` | Message `id`, proposal `sha`, `answer` (`approve`, `start` or `no`) | Approves, approves and starts, or declines |
| `/v1/revise` | Step `id`, `sha` and `text` | Requests a revision |
| `/v1/retry`, `/v1/discard` | Step `id` and draft `sha` | Repeats review or sets the draft aside |
| `/v1/evidence`, `/v1/pages` | Step `id`, `sha` and `which` as for text | Claim evidence or base64 file data in `$bytes`, when available |

When an open snapshot includes `approval`, the following project-scoped commands are also available. `approval.ai` is the saved project setting. `flying` describes the current run. The project list includes `attention` step IDs and an `inProgress` flag. Log entries and AI reasons are fetched on demand.

| POST path | Additional fields | Result |
| --- | --- | --- |
| `/v1/history` | None | Project events and AI decisions, oldest first |
| `/v1/approval` | Boolean `ai` and the current `approval.sha` as `sha` | Switches approval mode after confirmation |
| `/v1/extend` | Step `id`, attempt ID as `attempt` and current deadline `until` in Unix milliseconds | Adds 30 minutes to this try. Outdated or repeated requests return 409. |

For a saved version with a separate `text` digest, use it to verify the extracted text. Verify a generated PDF against `pdf` and an original image or PDF against `sha`. The base approval command takes source keys or a single option letter in `keep`.

### Live updates and errors

- `all` replaces the project list and `changed` replaces the open project. A null project clears the selection. The native stream omits the overview conversation. The server sends a comment heartbeat every 20 seconds. On foreground or connection loss, reconnect with the same page ID. The Mac retains disconnected pages for ten minutes, with up to twelve pages per device. A resumed page receives `fresh:false` and current snapshots. A fresh page needs another project selection. After a lost response, refresh state before offering to retry a change.
- `access` with reason `paused` or `removed` ends a session. Stop displaying project data. Keep credentials on pause, clear them on removal. If all devices are paused or removed and no link is open, the host stops listening. An unreachable host alone does not establish revocation.
- HTTP 400 indicates invalid fields or an unsupported command, 401 an unknown credential, 403 a rejected invitation, disallowed request or paused device, 409 a missing session or changed project, 413 an oversized body, 415 a missing JSON content type, and 421 an unknown host.

### Verification

Run `npm run build`, then `node --test test/devices.test.ts test/companion.test.ts` on macOS. These tests exercise the service and the Mac app with temporary projects and a loopback listener. Set `TRELLIS_APP` to the packaged Trellis executable to test that build. This branch includes the [Swift client](../ios/README.md) and its `npm run test:ios` interoperability test.
