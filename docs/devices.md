# Connecting to Trellis

Trellis on the Mac owns the projects, runs agents, and checks approvals. Settings → Devices shows which devices have an open event stream, which route they used, and when they were last seen. Select a device in Map or List to rename it, pause access, resume it, or remove it. Pausing closes its sessions and keeps its credential. Removal deletes the credential. Neither action cancels work already started on the Mac.

## Connect today in a browser

1. Open Settings → Devices → Add a device on the Mac.
2. Choose **Same network** on a trusted local network. Choose **From anywhere** if the devices are on different networks or cannot reach each other locally. This requires Tailscale on both ends. Trellis includes the Mac side.
3. Scan the QR with the other device's camera or enter the address and eight-character code. Check that the address belongs to your Mac. The local certificate is self-signed. The browser over Tailscale uses HTTP inside the encrypted tunnel.
4. Name the device, press Connect, and check its entry on the Mac. Return in the same browser at the same address. Cookies are scoped to the host, so another browser or address may require pairing again.

The link works once for ten minutes. Cancel it if it was shared unintentionally. Ten incorrect attempts invalidate it. A linked browser has broad project access, including uploads and approvals. Sign-ins, key management, local folder selection, skills installation, and device administration stay on the Mac.
