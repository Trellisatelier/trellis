<div align="center">

<img src="build/icon.svg" alt="Trellis logo" width="112">

# Trellis

**An atelier of AI agents**

Plan a project, assign work to different models, and decide which results need your approval.

[![License MIT](https://img.shields.io/github/license/Trellisatelier/trellis?color=6d4c9f)](LICENSE)
[![Latest release](https://img.shields.io/github/v/release/Trellisatelier/trellis?color=2f7f77)](https://github.com/Trellisatelier/trellis/releases/latest)
![macOS 14 or newer on Apple silicon](https://img.shields.io/badge/macOS-14%2B%20%7C%20Apple%20silicon-1f1b33?logo=apple)
![13 languages](https://img.shields.io/badge/languages-13-b8893b)

**[Download Trellis 0.3.0 for Mac](https://github.com/Trellisatelier/trellis/releases/download/v0.3.0/Trellis-0.3.0-arm64.dmg)** · [Release notes](docs/releases/v0.3.0.md) · [Website](https://trellisatelier.com/) · [Interactive demo](https://trellisatelier.com/#workflows) · [Product tour](https://trellisatelier.com/#tour)

[Get started](#get-started) · [Features](#features) · [Devices](#devices) · [Agents](#agents-and-services) · [Privacy](#privacy) · [Development](#development)

<img src="docs/images/0.3.0/project.png" alt="School start times and attendance in Weave view. Three steps are approved and Next step needs approval." width="900">

</div>

Trellis runs on your Mac. Describe a goal, add your files, and edit the plan the coordinator proposes. Each step has its own inputs, agent, checks, and limits. Trellis saves the work as ordinary files in a project folder.

For example, ask one model to draft a launch email from a brief and another to flag unsupported promises. If the draft says a shared folder includes future uploads, you can check the brief, request a change, and approve the revised copy before the next step uses it.

**New in 0.3.0** — [Revise a passage directly in a PDF](#write-revise-and-export), check numbers against the data behind them, and reuse approved work when inputs change. [See all changes](docs/releases/v0.3.0.md).

## Get started

You need an **Apple silicon Mac with macOS 14 Sonoma or later**. Choose one installation method.

- **Disk image.** [Download the signed, Apple-notarized Mac app](https://github.com/Trellisatelier/trellis/releases/download/v0.3.0/Trellis-0.3.0-arm64.dmg), open the disk image, and drag Trellis into Applications. Open it from there.
- **Homebrew.** Install from the [Trellis tap](https://github.com/Trellisatelier/homebrew-trellis) with this command.

```sh
brew install --cask trellisatelier/trellis/trellis
```

### Start your first project

1. Open **Settings → Agents and models**. One coordinator such as [Claude Code](https://claude.com/claude-code) or [Codex](https://github.com/openai/codex) can write a **Quick draft**. For multi-step plans and independent review, connect models from two different companies. You can also [connect other services](#agents-and-services).
2. Describe what you want to make and attach the relevant files. For a multi-step project, ask the coordinator to plan it or choose **Research Paper** or **Grant Proposal** and a [review level](docs/workflows.md#choose-how-much-review-to-use).
3. Review the proposed steps. Check which files each step can read, choose the worker and optional checker, and approve the plan. Quick drafts start with manual approval. Multi-step plans start with **Ask me at key decisions**. Choose **Ask me at every step** to approve everything yourself, or **Let AI make every decision** to delegate plan approval and later decisions. See [when Trellis stops for you](docs/workflows.md#choose-when-trellis-stops-for-you).
4. Open a draft to read its checks and evidence. Approve it, ask for a change, or stop work. Other steps can use an approved result.

See the [workflow guide](docs/workflows.md) for sample starting prompts, suggested attachments and review points for both templates.

To try the workflow first, [open the browser demo](https://trellisatelier.com/#workflows). It uses sample responses and needs no account or installation.

### Update Trellis

- **Disk image installs** — Choose **Settings → Updates → Check for updates**. When a newer version is available, select **Update & Restart**.
- **Homebrew installs** — Quit Trellis and run `brew upgrade --cask trellisatelier/trellis/trellis`.
- **Source builds** — Follow the [build guide](docs/building.md) from a clean checkout of the desired release tag.

## Features

### Plan and follow the work

Switch between **Weave** and **List**. Each thread in the Weave shows which result a step can use. Change an input and Trellis marks the work that needs another pass. Saving a revision that changes the content of grant Requirements queues a fresh Direction when it is available. From **All projects**, choose **⋯ → Rename** to rename the project and its folder together. To bring an older folder name up to date, submit the current project name again. Reuse results across projects, inspect previous versions, and search **All projects** or **Settings** with **⌘K** or **/**.

Use **−** and **+** beside the graph legend to zoom out and in. Click the percentage to reset to 100% or **Fit graph to view** to see the whole workflow. You can also hold **⌘** or **Ctrl** and scroll over a step to zoom around it. Scroll or drag the background to pan. With the graph or its controls focused, press **−**, **+**, or **0** to zoom out, zoom in, or reset.

In **Weave**, hover over a step or focus it with the keyboard to reveal **+**. Drag **+** to another step or click it to choose a destination from a list. Drag the step itself to move it.

For touch or keyboard use, choose **Connect** beside **Weave** and **List**. Select the source step, then a highlighted destination and confirm. Select the source again to clear it. Choose **Done** or press **Escape** to leave Connect mode.

To remove a connection, click the thread between the steps, then confirm with **Disconnect**. You can also click **+** on the source and choose the destination marked **✓**. If this is an agent step’s only input, connect another input first. For a dashed feedback line, click its label, choose **Disconnect** in the version list, then confirm.

For a research loop such as **Explore → Test → Review**, drag **+** from Review back to Explore. This creates a dashed feedback line. Choose an approved Review version, or leave feedback empty for the first pass. Run the plan as usual. Each round stops after one pass, even with automatic approval. Click the dashed line’s label to choose another version. An upward arrow means a newer version is available. **History** shows the exact input versions behind each result, with ↶ marking feedback. If those inputs have changed, run the step again to make a new draft. Retrying a review preserves the original inputs.

Open the final step of a round, then **History → Compare rounds**. The comparison follows the saved inputs of both versions. If the feedback identifies one earlier version of the selected step, Trellis compares against that version, even if you skipped a round. For example, if Explore v3 uses a review of Explore v1, the comparison starts at v1. When several versions could apply, the comparison starts at the preceding version. Choose a different pair or select an input to see its changes and checks. The text preview covers up to 3,000 lines per version after skipping matching beginnings and endings.

Use **Round notes** on the first result or the note below a comparison to record what you learned. Choose **Continue**, **Stop here**, or **Undecided**, then **Save**. You can switch tabs or steps without losing a draft note while the project stays open. Save before switching projects or closing Trellis. The note belongs to the selected result and stays in the project. Saving leaves the run queue and agent instructions alone.

<details>
<summary>See the same project in List view</summary>

<img src="docs/images/0.3.0/list.png" alt="List view shows the status, inputs, and models for each step of the attendance study." width="900">

</details>

### Check a claim against its evidence

Open **Checks** to see how the draft met its requirements. **Evidence** lets you trace a statement to a source, calculation, or model review and find claims that still need verification. When a reviewer lacks necessary context, **Retry review** can check the existing draft again. Two models can miss the same mistake, so verify important claims against the original material.

<img src="docs/images/0.3.0/results.png" alt="Findings links the 1.6 percentage-point gap to two calculations, with a chart comparing attendance gains." width="900">

### Compare independent calculations

Choose **Standard** or **Rigorous** in the paper template to have a second model write an independent program for a local experiment. **Basic** repeats the approved program to check reproducibility. Open **Checks → Independent calculation** to see what actually ran. For work that needs other hardware, send an approved program to your own computer over SSH, with optional Slurm scheduling.

<img src="docs/images/0.3.0/experiment.png" alt="Analysis shows matching results from two programs and a chart of gains at schools with later and unchanged start times." width="900">

### Make decisions or delegate them

<table>
<tr>
<td width="50%"><img src="docs/images/0.3.0/choice.png" alt="Choose whether to share a brief, add schools, or track other changes."></td>
<td width="50%"><img src="docs/images/0.3.0/decisions.png" alt="Approval mode shows earlier AI decisions and their stated reasons after switching back to manual approval."></td>
</tr>
<tr>
<td valign="top"><b>You decide.</b> Compare the options and their trade-offs. Choose one or request changes.</td>
<td valign="top"><b>An agent decides.</b> Read the decision history and the reasons the agent gave. Take over whenever you want.</td>
</tr>
</table>

### Write, revise, and export

- Find literature with OpenAlex, Crossref, and web searches. Keep available copies of papers alongside your work.
- Ask several models to brainstorm independently or review a proposal as a panel.
- Create papers and presentations with LaTeX, or edit structured slides directly in Trellis. Select text directly in Pages and choose **Revise selected passage**, or mark a passage in Evidence or a region on a slide. The approved version remains available while you review the new draft.
- Export paper and slide sources, figures, and related files as a ZIP on the Mac. Trellis reports any missing files.
- Open **History → Show version in Finder** for [editable version folders](docs/workflows.md#version-folders-and-external-edits). Compare external edits, save a new version or restore the approved files.
- Add skills from GitHub or a folder, dictate instructions on your Mac, and choose from 13 interface languages, themes, and fonts.

### What runs locally

Trellis uses Tectonic to compile LaTeX on your Mac and PDFKit to count pages and check text boundaries. Opening a PDF, zooming, inspecting Evidence, exporting files and compiling your own edits use no model tokens. Tectonic may download missing packages.

For ordinary content reviews, the checker receives text and local measurements. To request page images, add a check such as **Review the visual layout for clipping and readability**. LaTeX slides also receive visual review when the checker supports images. Text bounds alone cannot establish visual quality.

When a local check already requires another writing attempt, Trellis sends the problem back to the writer before spending tokens on review. The last readable draft still gets the requested review. For long revisions, the checker gets the full current document and the changed portion of the earlier version with context.

## Devices

Open **Settings → Devices → Add a device** on the Mac. Keep Trellis open and the Mac awake.

| Where you want to work | What to choose |
| --- | --- |
| A browser on your phone, tablet, or another computer | Choose **Same network** on a trusted local network or **From anywhere** with Tailscale on both ends. Scan the QR code or enter the displayed address and code. |
| [Trellis Companion](https://apps.apple.com/app/id6852337401) on iPhone or iPad | Choose **iOS app (preview)**. In Trellis Companion, scan the QR code or paste the private link. Use the browser if the app is unavailable in your region. |

Follow live progress, message the coordinator, create projects, attach files and review drafts. On iPhone the chat box stays visible as you scroll. Tap the clock icon for conversation history or the microphone to dictate. Use the Mac to sign in, manage devices and choose local folders.

<img src="docs/images/0.2.4/devices.png" alt="The device map shows a connected iPad and a paused phone, with controls to pause, rename, or remove the selected device." width="820">

Use **Map** or **List** to see which devices are connected. Pause access temporarily or remove a device to require a new pairing. Running work continues on the Mac. See the [pairing and troubleshooting guide](docs/devices.md).

## Agents and services

| Connection | How to use it |
| --- | --- |
| Claude Code and Codex | Use an existing CLI sign-in or a separate account for Trellis. Both can coordinate, work on steps, and check results. |
| Gemini through [Antigravity CLI](https://antigravity.google/docs/getting-started/?tab=cli) | Assign Gemini to work on steps or review them. Choose another provider for the coordinator. |
| OpenRouter, Grok, Kimi Code, OpenCode Go, Amazon Bedrock | Connect with your own service credentials and select the models to use. |
| Other services | Enter an endpoint that supports the OpenAI chat format, including a local service. |

Model providers may charge for usage or require a subscription. You choose which models each step uses.

| Optional tool | When you need it |
| --- | --- |
| qpdf · `brew install qpdf` (optional) | Preserve typeset page content when splitting PDF exports. Trellis checks the standard Homebrew locations and falls back to macOS PDFKit. |
| [Tectonic](https://tectonic-typesetting.github.io/) · `brew install tectonic` | Compile LaTeX documents and slides to PDF. |
| [uv](https://docs.astral.sh/uv/) · `brew install uv` | Run local Python analyses. The first run sets up a separate Python environment. |

New steps have no fixed time limit by default. Set a per-try limit in **Edit step** if needed. After eight minutes without progress, a service failure or a quota error, Trellis can retry the affected request with up to two other available models. Completed responses stay in place. Stop cancels the request and its retries.

## Privacy

- **Automatic retries** can send the same inputs to another connected built-in agent when using a built-in agent. For a custom service, retries stay within that service.
- **Project files** live in the folder you choose. Agents can receive instructions and material from the inputs you allow. Check the provider and the selected inputs before running a step with sensitive data.
- **External services** receive queries for literature and web searches. Remote execution sends the program and its inputs to the computer you select. Local analysis programs run without network access.
- **Scans and speech** are processed on the Mac. Speech recognition requires a one-time model download. Text you submit can become part of the instructions sent to a model.
- **Service keys** are stored in a file restricted to your Mac user account. Signing out in Trellis leaves terminal sign-ins in place.
- **Paired devices** can read projects and take actions. Keep invitations private. Trellis listens for connections while an invitation is open or a device has access. [Manage access](docs/devices.md#manage-access) on the Mac.
- **Updates** contact GitHub when you choose **Check for updates**.

## Development

The Mac app and device service live on `main`. For the native iPhone and iPad app, see the [Companion development branch](https://github.com/Trellisatelier/trellis/tree/ios-development-0.3.0/ios).

Trellis uses TypeScript, Electron, and React. See [Building and releasing](docs/building.md) for the Node.js 24 setup, local packaging, optional Tailscale helper, tests, and signed distribution. Report bugs or request features in [Issues](https://github.com/Trellisatelier/trellis/issues).

## License

Trellis is available under the [MIT License](LICENSE).

The four bundled skills retain [their own licenses](skills/licenses). They are [Human writing](https://github.com/Artlands/human-writing), [Anti-defensive writing](https://github.com/Adkid-Zephyr/anti-defensive-writing-Skill), [Best-paper writing](https://github.com/gulucaptain/Best-Paper-Writing-Skill), and [Scientific figure making](https://github.com/ChenLiu-1996/figures4papers). The scientific figure skill may not be used commercially.

<sub>The project tour uses Trellis for Mac 0.3.0 with sample data and simulated agents. The device map shows example connections in 0.2.4.</sub>
