# Connecting to Trellis

Trellis on the Mac owns the projects, runs agents, and checks approvals. Settings → Devices shows which devices have an open event stream, which route they used, and when they were last seen. Select a device in Map or List to rename it, pause access, resume it, or remove it. Pausing closes its sessions and keeps its credential. Removal deletes the credential. Neither action cancels work already started on the Mac.

## Connect in a browser

1. Open Settings → Devices → Add a device on the Mac.
2. Choose **Same network** on a trusted local network. Choose **From anywhere** if the devices are on different networks or cannot reach each other locally. This requires Tailscale on both ends. Trellis includes the Mac side.
3. Scan the QR with the other device's camera or enter the address and eight-character code. Check that the address belongs to your Mac. The local certificate is self-signed. The browser over Tailscale uses HTTP inside the encrypted tunnel.
4. Name the device, press Connect, and check its entry on the Mac. Return in the same browser at the same address. Cookies are scoped to the host, so another browser or address may require pairing again.

The link works once for ten minutes. Cancel it if it was shared unintentionally. Ten incorrect attempts invalidate it. A linked browser has broad project access, including uploads and approvals. Sign-ins, key management, local folder selection, skills installation, and device administration stay on the Mac.

## Pair an iPhone or iPad with the native preview

Trellis for Mac 0.2.4 adds the host for a separate iPhone and iPad test build. If you do not have that app, use the browser instructions above.

1. Open **Settings → Devices → Add a device → iOS app (preview)** on the Mac. Switching between app and browser replaces the active invitation.
2. In Trellis on the iPhone or iPad, scan the code or paste the private link. Confirm the address and device name. Only use an invitation you generated yourself.
3. Verify the device appears on the Mac. Keep the Mac awake with Trellis open. Both devices need access to the same local network or Tailscale network.
4. Select a project to follow its steps, send coordinator messages, run or stop work and approve eligible text drafts. Use the Mac for more complex reviews. If the preview loses its connection after sending a command, check the project before repeating it.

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

Use `Authorization: Bearer <token>` after pairing. Native calls never carry cookies or an Origin header. Use `Content-Type: application/json` for every POST. `GET /v1/me` returns the current `{version,id,name,routes}` for a paired client. Refresh cached routes on reconnect, retaining the verified pin.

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

HTTP 200 wraps results in `{"value":…}`. A successful operation with no result returns `{}`. Check for `{"error":"…"}` before treating the operation as successful. Use the exact digest of the draft shown to the user. The Mac checks it again. The native responses use a subset of Card and ProjectView from the [shared types](../src/shared/types.ts). Project lists include step summaries and state. Open the project to receive its conversation, checks and version digests. Ignore extra fields. The native dispatcher accepts only the operations above.

- `all` replaces the project list and `changed` replaces the open project. A null project clears the selection. The native stream omits the overview conversation. The server sends a comment heartbeat every 20 seconds. On foreground or connection loss, reconnect with the same page ID. The Mac retains disconnected pages for ten minutes, with up to twelve pages per device. A resumed page receives `fresh:false` and current snapshots. A fresh page needs another project selection. After a lost response, refresh state before offering to retry a change.
- `access` with reason `paused` or `removed` ends a session. Stop displaying project data. Keep credentials on pause, clear them on removal. If all devices are paused or removed and no link is open, the host stops listening. An unreachable host alone does not establish revocation.
- HTTP 400 indicates invalid fields or an unsupported command, 401 an unknown credential, 403 a rejected invitation, disallowed request or paused device, 409 a missing session or changed project, 413 an oversized body, 415 a missing JSON content type, and 421 an unknown host.

### Verification

Run `npm run build`, then `node --test test/devices.test.ts test/companion.test.ts` on macOS. These tests exercise the service and the Mac app with temporary projects and a loopback listener. Set `TRELLIS_APP` to the packaged Trellis executable to test that build. The separate `ios-development` branch includes the Swift client and its `npm run test:ios` interoperability test.
