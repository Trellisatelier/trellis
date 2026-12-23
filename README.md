# Trellis 2

One place to work with several AI agents. You stay in control, and every result shows how it was checked.

## What it sends

Steps send the files they may open to the agents you chose for them: Claude, Codex or Gemini under your own sign-in, or a service you connected. A step that finds sources also sends short search words to OpenAlex or Crossref and to the web search of Claude, Codex or Gemini, and opens the pages it finds. Nothing about you is sent with them. Programs that analyze your data run on your computer, without internet. Words in pictures and scans are recognized on your computer too, and agents get only the words. So is what you say into the microphone: a speech model (Whisper) turns it into text on your Mac, and the sound is neither sent nor saved. The first time, Trellis asks to download this model from Hugging Face (1.6 GB). Speaking needs a Mac with an Apple chip.

Four skills come with Trellis, each by its own author and under its own license (`skills/licenses/`): [Human writing](https://github.com/Artlands/human-writing), [Anti-defensive writing](https://github.com/Adkid-Zephyr/anti-defensive-writing-Skill), [Scientific figure making](https://github.com/ChenLiu-1996/figures4papers) (not for commercial use) and [Best-paper writing](https://github.com/gulucaptain/Best-Paper-Writing-Skill). Under Settings, Skills, you can take them out, and add others from an address on GitHub or from a folder. Trellis asks GitHub only when you press a button there. `node build/skills.ts` fetches the four again.

## Signing in

Trellis uses the sign-in that Claude Code and Codex already have on your computer. Under Settings, Agents and models, you can disconnect an agent or sign in to another account, only for Trellis. The sign-in in your terminal is never signed out.

Gemini works through Google's [Antigravity CLI](https://antigravity.google/docs/getting-started/?tab=cli) and is used only after you connect it there. It does steps and checks them, but is never the coordinator, because of Google's terms.

You can also connect OpenRouter, Grok, Kimi Code, OpenCode Go, Amazon Bedrock, or any service that speaks the OpenAI chat format, with your own key. Steps that use one send their files there. The key is kept in a file only your user account can read.

## Other devices

Under Settings, Devices, you can add a phone, a tablet or another computer. It uses Trellis in its browser, on the same network or, from anywhere, through [Tailscale](https://tailscale.com). Tailscale is built in, so this computer does not need its app; the other device does. The work stays on this computer, which has to be awake with Trellis open. On the same network the browser warns once about the certificate, because this computer made it itself. Nothing listens on the network until you add a device.

## Build the Mac app

`npm run app` makes `Trellis.app` in `dist/mac-arm64`. It is signed for this computer only. Before the first time, `npm run tailscale` builds the Tailscale part; it needs [Go](https://go.dev/dl/), and without it the app works but cannot use Tailscale. `cd tailscale && go test -tags ts_omit_logtail` tests it against a stand-in for Tailscale's servers. The test with the real speech model runs only if the model is on this computer, in Trellis's own folder or where `TRELLIS_MODEL` points. The icon is `build/icon.svg`; run `build/icon.sh` after changing it.

## Give it to others

`npm run release` makes `dist/Trellis-<version>-arm64.dmg`, for Macs with an Apple chip and macOS 14 or newer. Apple checks it, so it opens on other Macs without a warning. This needs, once:

1. A membership in the [Apple Developer Program](https://developer.apple.com/programs/).
2. A "Developer ID Application" certificate: in Xcode, Settings, Accounts, Manage Certificates.
3. An [app-specific password](https://support.apple.com/102654), kept in your keychain: `xcrun notarytool store-credentials trellis`. It asks for the password, your Apple ID and your team ID.

Without them it stops and makes no installer. The people who get it need Claude Code and Codex, installed and signed in, and the programs under "Run it" that their steps use.

## Run it

Needs macOS, Node 24, and [Claude Code](https://claude.com/claude-code) and [Codex](https://github.com/openai/codex) installed and signed in. Antigravity CLI is optional, for Gemini.
Steps that make a PDF also need [Tectonic](https://tectonic-typesetting.github.io): `brew install tectonic`. Steps that analyze data with code need [uv](https://docs.astral.sh/uv/): `brew install uv`. The first such step sets up a separate Python (about 250 MB).

```
npm install
npm run build && npm start
```

`npm run dev` reloads while you edit. `npm test` runs the checks without using any AI allowance.
`npm run test:live` runs a few small steps on the real Claude, Codex and, if it is installed, Gemini.

## License

Trellis is under the [MIT License](LICENSE). Some parts are adapted from [Infinitary](https://github.com/infinitary-labs/infinitary-apps), also under the MIT License. The four skills in `skills` are not part of this: each has its own license in `skills/licenses`, and Scientific figure making may not be used commercially.
