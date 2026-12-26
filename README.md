<div align="center">

<img src="build/icon.svg" alt="The Trellis logo: two interlocked loops" width="128">

# Trellis

**An atelier of AI agents**

Build custom workflows around each agent’s strengths. You choose who does the work, who checks it, and when to pause for your approval.

[![License: MIT](https://img.shields.io/github/license/Trellisatelier/trellis?color=6d4c9f)](LICENSE)
[![Version](https://img.shields.io/github/package-json/v/Trellisatelier/trellis?color=2f7f77)](package.json)
![Platform: macOS 14 or newer, Apple chip](https://img.shields.io/badge/macOS-14%2B%20%7C%20Apple%20chip-1f1b33?logo=apple)
![13 languages](https://img.shields.io/badge/languages-13-b8893b)
![Built with TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)

[Website](https://trellisatelier.com/) · [Interactive demo](https://trellisatelier.com/#workflows) · [Product tour](https://trellisatelier.com/#tour)

[Features](#features) · [Get started](#get-started) · [Agents](#agents-and-services) · [Privacy](#privacy) · [Development](#development)

<img src="docs/images/project.png" alt="A project in Trellis: its steps are joined by threads that show which result goes into which step, and one step waits for a decision" width="900">

</div>

Trellis is a macOS app for building workflows with Claude, Codex, Gemini, and other models. Describe your goal, add files, and edit the plan Trellis proposes. You choose which inputs each agent can use. Trellis saves the work as ordinary files in a folder on your Mac.

For example, one agent can draft a launch email from a product brief. A second agent can flag promises the brief doesn’t support. You review the flagged claims and decide what goes into the final draft. Both agents can miss the same mistake, so check important claims against the original files.

[Try the demo](https://trellisatelier.com/#workflows) with a product launch, meeting recap, data analysis, or research project. It uses sample responses in your browser. You can customize the steps and try an approval without signing in or installing the app.

## Features

### See the whole project

Each step is a point, and each thread is a real connection: it shows which results a step may open. You can change any step, its agent, its checks and its limits. If you change something early on, Trellis marks what is out of date.

### Know what a result rests on

Under each statement, Trellis shows its evidence: calculated from your data, found in a source, reviewed by another model, or not supported by anything. A statement without support is marked, not hidden.

<img src="docs/images/results.png" alt="A page of results with a label under each statement that says what it rests on" width="900">

### Check the numbers twice

A second agent can write its own program for the same analysis. Trellis runs both and compares their numbers. The code, the numbers, the figures and the report stay together.

<img src="docs/images/experiment.png" alt="An experiment with its program and the numbers of two independent programs side by side" width="900">

### Decide, or let an AI decide

<table>
<tr>
<td width="50%"><img src="docs/images/choice.png" alt="Three options for the next move, each with a button to choose it"></td>
<td width="50%"><img src="docs/images/decisions.png" alt="A list of decisions made by an AI, each with the reason it claims"></td>
</tr>
<tr>
<td valign="top"><b>You decide.</b> Trellis lays out the options with what speaks for and against each.</td>
<td valign="top"><b>An AI decides.</b> If you allow it, agents take the project to the end. Each decision is listed with the reason the agent claims, and you can take over at any time.</td>
</tr>
</table>

### And more

- **Ready-made plans** for a research paper, from the literature to the slides, and for a grant proposal. You can also describe your own.
- **Literature** from OpenAlex, Crossref and the web, with copies of the papers it could get.
- **Brainstorming and reviews** by several models, each on its own.
- **Papers, proposals and slides** in LaTeX, shown as PDF.
- **Several projects at once**, and results from one project can be used in another.
- **Writing and figure skills** come with the app, and you can add others from GitHub or a folder.
- **Voice input** that is turned into text on your Mac.
- **Your phone, tablet or another computer** can open Trellis in its browser. [Pair a device](docs/devices.md) and manage its access in Settings → Devices. Trellis 0.2.4 also supports the separate [iPhone and iPad companion preview](docs/devices.md#pair-an-iphone-or-ipad-with-the-native-preview).
- **13 languages**, several themes and a choice of fonts.

## Get started

Trellis runs on Macs with an Apple chip and macOS 14 or newer. For now, you build it from its source.

**1. Install what it needs**

| | Needed for |
|---|---|
| [Node.js 24](https://nodejs.org) | Building Trellis |
| [Claude Code](https://claude.com/claude-code) and [Codex](https://github.com/openai/codex), signed in | The agents |
| [Tectonic](https://tectonic-typesetting.github.io): `brew install tectonic` | Steps that make a PDF |
| [uv](https://docs.astral.sh/uv/): `brew install uv` | Steps that analyze data with code. The first one sets up a separate Python (about 250 MB). |
| [Antigravity CLI](https://antigravity.google/docs/getting-started/?tab=cli), optional | Gemini |

**2. Build and open it**

```sh
git clone https://github.com/Trellisatelier/trellis.git
cd trellis
npm install
npm run app
open dist/mac-arm64/Trellis.app
```

**3. Begin a project**

Describe your goal and add any files you want the agents to use. Ask the coordinator to propose a workflow or start from a ready-made plan. Review the steps, assign agents, and choose where to pause for your input. Trellis waits for your approval before it starts unless you delegate that decision.

## Agents and services

| | How it connects | What it can do |
|---|---|---|
| **Claude**, **Codex** | The sign-in you already have on your Mac, or another account only for Trellis | Coordinate, do steps, check them |
| **Gemini** | Antigravity CLI, once you connect it | Do steps and check them. Google's terms do not allow it to coordinate. |
| **OpenRouter**, **Grok**, **Kimi Code**, **OpenCode Go**, **Amazon Bedrock**, or any service with the OpenAI chat format | Your own key | Depends on the model you choose |

You choose the model for each step. Signing out in Trellis never signs you out in your terminal.

## Privacy

- **Your work stays in a folder on your Mac.** A step sends the files it may open only to the agents you chose for it.
- **Searches for sources** send short search words to OpenAlex or Crossref and to the web search of the agent, and open the pages found. Nothing about you is sent with them.
- **Programs that analyze your data** run on your Mac, without internet, unless you choose to run them on other hardware.
- **Scans and speech** are read on your Mac. Agents get only the words, and the sound is not saved. For speech, Trellis first asks to download a model from Hugging Face (1.6 GB).
- **Keys** are kept in a file that only your user account can read.
- **Other devices** connect over your own network or through the built-in [Tailscale](https://tailscale.com). Trellis listens while a pairing link is open or a device has access. Your Mac has to be awake with Trellis open.

## Development

```sh
npm run dev         # reloads while you edit
npm run build       # needed before the tests
npm test            # uses no AI allowance
npm run test:live   # small steps with the real agents
```

Trellis is written in TypeScript with Electron and React. [Building and releasing](docs/building.md) explains the Tailscale part, the icon and the signed installer. Bug reports and ideas are welcome under [Issues](https://github.com/Trellisatelier/trellis/issues).

## License

Trellis is under the [MIT License](LICENSE).

The four skills that come with it belong to their authors and keep [their own licenses](skills/licenses): [Human writing](https://github.com/Artlands/human-writing), [Anti-defensive writing](https://github.com/Adkid-Zephyr/anti-defensive-writing-Skill), [Best-paper writing](https://github.com/gulucaptain/Best-Paper-Writing-Skill) and [Scientific figure making](https://github.com/ChenLiu-1996/figures4papers). The last one may not be used commercially.

<sub>The pictures show an example project with placeholder content.</sub>
