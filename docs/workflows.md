# Research Paper and Grant Proposal

In **New Project**, select a template, describe your project and attach the files you want Trellis to use. Select **Send** to preview the plan. Open a step to inspect its instructions, inputs and checks. You can edit or remove steps before approval. On the full map, drag a step or focus it and press Shift with an arrow key. Right-click to reset one or all positions. Approving the plan keeps your layout. A change to a saved result marks dependent work out of date.

On a map with many connections, Trellis hides a line when a longer path already shows it. Point at a step to see all its connections.

## Choose how much review to use

For a short document, choose **Quick draft**. This is the starting option when only one company with a coordinator is connected. Trellis names the folder locally and shows one Markdown step with your question and attachments. Review its inputs before starting. The default is one try, no second model and manual approval.

For a template, choose a review level before sending the request. The level sets the initial checkers. You can change individual steps before approval. Existing projects keep their settings.

Expand the step count to see which steps involve multiple models, which have one writer and which wait for you. Switch review levels to compare the assignments. With a blank question, **Use example** fills in an editable starting point. You decide when to send it.

| Level | Research Paper | Grant Proposal |
| --- | --- | --- |
| **Basic** (default) | Independent brainstorming, code review and a paper review panel. A local experiment repeats the approved program. | Independent directions and a proposal review panel. |
| **Standard** | Adds checking for Research plan, Experiment, Results and Final paper. A second model writes a separate program for local experiments. | Adds checking for Requirements, Budget justification, Proposal, Summary and Submission checklist. |
| **Rigorous** | Adds a checker wherever supported, including Background, Reproduction guide and Slides. | Adds a checker wherever supported, including Outline, Work plan and Draft. |

Review levels leave panel membership and human input steps unchanged. More checkers can increase time and cost. **Activity log → Step usage** groups step requests by model and counts automatic retry rounds. Parallel calls contribute their individual durations. A fraction such as 2/3 means that two of three calls reported token totals. A dash means no total was reported. This view excludes planning and chat, and a provider may make multiple requests within a single call.

## Choose when Trellis stops for you

You approve the plan first unless you let AI make every decision. After that, the approval mode sets where work stops. Existing projects keep the mode they had. Use **Change approval mode** in a project to switch.

| Mode | Where it stops |
| --- | --- |
| **Ask me at key decisions** (default for new multi-step plans) | At choices, source lists, programs, locked steps, budgets, documents revised after a review, and final documents. It also stops at any draft with a failed check, a flag or a partly verified check, and at any change you asked for. |
| **Ask me at every step** | At every draft, except steps you set to go on by themselves. |
| **Let AI make every decision** | Where the AI leaves a decision to you, or where only you can provide something. |

With the Grant Proposal template, key decisions are Direction, Evidence of need, Budget justification, Proposal and Submission checklist.

In **Key decisions**, a step without a second model goes on after program checks alone. Nobody has judged whether its argument is sound. The next draft that waits for you lists every step that went on since your last approval and says which of them only programs checked. Read those before you approve. To make another step stop, open **Edit instructions** and choose **Wait, then lock it**.

A budget is recognized by the word "budget" in the step's name. If you name it otherwise, lock the step.

## Update work after an input changes

When only the inputs of a written step changed, running it again starts from the approved text. The writer is told which lines of the inputs changed and is asked to change only what they affect. Open the draft to see what is different. If the draft is not good enough, choose **Run again** while it waits, and the step is written from the start.

The writer may still miss a sentence that depends on the old input, so the checks run on the whole document again. The second model, if the step has one, is told what changed. A Code step works the same way: it starts from the approved program and changes only what the new input affects, and you approve the result before it runs. Searches, choices and reviews are always done again in full.

When only data files of an analysis changed (CSV, TSV or JSON), its approved program runs again on the new data and only the report is brought up to date. The second model still writes its own program for the new data. If the approved program stops, or the writer finds that it leaves out something new, such as another group, the writer changes the program first. To help it notice, Trellis compares the names, codes and columns in all rows of the old and the new file and lists those that are new or gone. It also points out a column of numbers whose usual size is at least five times larger or smaller, because its unit may have changed. Columns with more than 500 different values are not compared. The first check says which of the two happened, and why the program was changed. A changed program always waits for you, also if you are asked only at key decisions. If anything else changed too, such as the question, the analysis is done again in full. An experiment always runs the program you approved in its Code step, and its report is brought up to date when only that program or the data changed.

## Interpret a check

The line beside **Approve** counts what is open in a draft: failed checks, flags, partly verified checks and readiness notes. **View flagged text** and **Open checks** lead to them.

Open **Checks** on the experiment to see whether an independent calculation ran and agreed. Both programs can share a mistaken assumption. Check the input data, exclusions, baseline and method separately.

In **Evidence**, review conflicts first, followed by unsupported claims and proposed assumptions. Repeated flags for the same number or words within an option appear together. Inspect each underlined occurrence because the same number can refer to different things.

Use **View flagged text** to jump to a passage. **Reword to match** prepares an editable request with the flagged words, the reason and nearby text. If evidence cannot load, choose **Try again**. Automatic approval waits while evidence is unavailable or flags remain. An AI deciding for you cannot approve a draft with evidence conflicts or unavailable evidence.

Trellis checks explicit arithmetic even in ordinary drafts. For example, it can check `2 hours × 3 = 360 minutes` and flag `2 hours × 3 = 6 days`. It can also flag a number repeated from a faulty equation in a source. Only recognized equations are counted. Check the inputs, units and assumptions yourself.

In a CSV or TSV table, Evidence looks for a number in the row that the sentence names. It also calculates a stated change again, such as a drop of 2.5 ms at Site A, when the columns are named by time, such as `before_ms` and `after_ms` or `families_2023` and `families_2024`. It does not calculate averages, totals or percentage changes for you, so show those as equations.

When you edit a draft slide deck, the earlier draft stays in History. Retry review on the edited text or explain why you are accepting it without a new review. If another copy of Trellis or a sync service changes the project record, restart Trellis to load that record before continuing.

For example, a result of −2.5 ms conflicts with both +2.5 ms and −2.5 seconds. Trellis recognizes common unit names and abbreviations and some explicit labels such as Site A and Site B. Use clear labels, supply units with calculations and show any conversions. Ambiguous language, missing units and unfamiliar labels can still leave mistakes undetected.

## Review and revise an approved document

Open the latest approved document and choose **Review this version**. Select an earlier panel and check its reviewers. Trellis identifies the selected version as the review target. Other inputs supply context. Check **Saved instructions** for older requests. Remove outdated instructions in the step’s **History** with **Take it back**.

Choose **Start review** to run the panel alone, or select **Revise** and the dependent documents to update after approval. Revision is available when the document takes the panel report as a direct input. Each selected step starts from its approved text and waits for your approval. Closing Trellis clears queued follow-ups. The approved versions and saved drafts remain in the project.

Adding or advancing a panel’s feedback connection selects an input for its next run. Approving the replacement makes steps that used the old version out of date. The header distinguishes the version the panel used from the current document.

**Reviewer inputs.** Expand a reviewer’s saved response to see the file versions and text sizes Trellis sent. If a reviewer reports missing material, check the warning and use **Retry this reviewer** before approval. Trellis reuses the other replies when inputs, instructions and model settings still match.

**Change requests.** New requests apply once by default. Select **Keep this instruction for future runs of this step** for an ongoing rule. The separate option to carry a decision passes the wording you choose to later steps. Existing saved instructions remain in force. Mark each item addressed, deferred or rejected beside the changes. Open items remain visible in the approved version’s checks.

**Stopping a rerun.** If the last approved version still matches the instructions and inputs, Trellis keeps it in use and restores the status of dependent steps. A stopped attempt remains available in the step. If the inputs or instructions changed, check **Connections** before deciding whether to run again.

**Changing connections.** In **Weave**, hover over a step and drag its **+** handle to another step, or click **+** to choose a destination. A return link uses an approved version as feedback on a future run. To remove a connection, right-click its line or version label. Choose the named **Disconnect** action and confirm. Shared lines list each pair of steps separately. To manage connections by name, choose **⋯ → Connect** next to the project title, then **Existing connections**. On phones, **Connect** stays in the toolbar. An agent step needs at least one regular input, so add a replacement before removing its only input.

The templates use the models you connect to Trellis. Their reviews are internal feedback. Authors and applicants decide what to submit.

## Research Paper

Use this workflow for a quantitative study, replication or simulation. Include your research question, what counts as a meaningful comparison, the available data, computing constraints and intended audience. Attach the data dictionary and analysis files if available. Identify any restrictions on using or sharing them.

### Example starting prompt

> Did attendance change more at schools that moved their start time later than at schools that kept the same schedule? Use the attached school-level records and codebook. Report changes in percentage points. Account for missing records and explain the limits of comparing schools that chose different policies. Use this Mac. Prepare a paper for education researchers and a ten-minute talk.

### What to expect

| Steps | What to decide or verify |
| --- | --- |
| **1–3 · Hardware, Literature, Background** | Confirm where the work can run. Keep the studies that address the question, including contradictory findings. Check the gap against the closest prior study. |
| **4–5 · Brainstorm, Research plan** | Select a design. Check the inputs, baseline, primary measure, uncertainty, robustness check and what would count against the idea. Approval locks the plan. |
| **6–8 · Code, Experiment, Results** | Inspect the program before execution. Compare the reported findings with the run, figure, exclusions and deviations. A simulation should be identified throughout. |
| **9–10 · Reproduction guide, Next move** | Verify the environment, instructions and expected outputs. Decide whether to write up, extend or redesign. For new analysis, reopen the relevant steps, record the reason for any plan change and rerun before using new findings. |
| **11–13 · Paper, Paper review, Final paper** | Check the typeset manuscript against the evidence. Compare independent model reviews, resolve conflicts and inspect the revised paper. |
| **14–15 · Reviewer response, Slides** | Confirm the response locates actual changes. Resolve author decisions and check the talk against the final figures and conclusions. |

**If you have no data yet**, add the needed files to **Research plan** when available. For a simulation, specify the assumptions and what the simulation can establish. For a literature-only project, remove the programming and experiment steps and adapt the remaining instructions before approval.

## Grant Proposal

Attach the current funding call, amendments and budget instructions. Include the team’s confirmed roles, period of work, available facilities, partner commitments and approved rates where known. If you start without attachments, **Funding call** asks for the document. If you attach any files, include the call among them.

### Example starting prompt

> Prepare an application for the attached education research call. We want to study whether later school start times affect attendance across participating districts. Plan for 24 months with a principal investigator, a part-time analyst and district liaisons. Use the attached staff rates and budget ceiling. District letters and the indirect cost rate are pending. Flag both for confirmation. Explain how schools will use the findings.

### What to expect

| Steps | What to decide or verify |
| --- | --- |
| **1–2 · Funding call, Requirements** | Verify eligibility, scope, deadlines, review criteria and required materials against the call. |
| **3 · Direction** | Two or three models independently propose three directions each. Trellis groups similar ideas and shows who proposed each one. Compare the models’ recommendations, funding fit and risks, then choose a direction. |
| **4 · Outline** | Check that the outline follows your chosen direction and allocates space across sections within the call’s limits. |
| **5–7 · Evidence of need, Work plan, Evaluation and impact** | Select evidence, assign each aim a deliverable and responsible role, and check milestones, alternatives and measures of success. |
| **8 · Budget justification** | Review quantities, rates, effort, indirect costs, cost sharing and period totals. Unknown amounts stay pending. Confirm calculations and institutional rules with the responsible office. |
| **9–11 · Draft, Panel review, Proposal** | Check the narrative against the call, timeline and budget. Review each model’s objections and compare the revised proposal with the approved scope. |
| **12–13 · Summary, Submission checklist** | Review the one-page public summary. Resolve missing documents, letters, signatures, portal fields and other blockers before submission. |

**Reviewing a finished workflow.** Approving a checklist saves its assessment. If the checklist says submission is blocked, open **Submission blocked** to see the listed blockers, owners and evidence needed. Review the full checklist even when no rows are listed. Cross-step checks use the input versions each writer received. New grant plans give the Work plan the approved evidence and give the Submission checklist both the original brief and the evidence. Existing plans keep their connections.

**Reading Evidence.** For example, Trellis can check the arithmetic in “24 points × 10 returns = 240 returns.” **Computed** tells you the arithmetic works. It does not establish that the team completed those returns. **Allocation** and **Assumption** identify planning values to review. For **Unverified**, open the mark to see which input, units or calculation Trellis could trace. A number can appear in several places with different meanings. Confirm the relevant source before treating it as a measurement or a quoted price.

**Length limits.** Trellis counts the summary’s one-page limit. Set any call-specific page or word limit in the relevant step’s details so Trellis can count it too. Verify special rules such as excluded references, formatting and separate uploads against the final files. The checklist leaves submission to the applicant.

## Version folders and external edits

Open a step and choose **History → Show version in Finder**. Each row opens the files for one approved version. The current version is labeled in History. Use **Compare rounds** to see differences between approvals and the input versions they used.

Trellis creates a visible copy of each approved step and input when it saves the version or loads an existing grouped project. For example, `documents/Proposal/v2/` contains the proposal source, its PDF and its saved assets. Code, analysis results, slides, uploaded papers and data have their own version folders. Program folders include their saved inputs. Install the required Python packages before running a program independently. Current files such as `documents/Proposal.tex` stay where they were so existing workflows keep working. Older projects with all files at the top level can use **Project folder** to group their files.

**Working outside Trellis**

1. Use **Show version in Finder** to choose the version to edit. For an editable deck, edit its slides JSON. For a proposal, edit the numbered files under `Sections/` and compile `Proposal.tex` from the version folder.
2. Return to Trellis. Select **Version files changed**, then **Compare changes**. Text edits are highlighted. Large and binary files are listed by name.
3. **Save as a new version** creates a new current version using the edited source and the original input versions. It leaves previous approvals intact. An edited LaTeX document must compile first. Previous checks do not carry over. A step that used the previous version may need to run again.
4. **Restore approved files** resets the visible folder without creating an approval. Both actions preserve the entire edited directory in a neighboring folder such as `v2-edits-a1b2c3d4`.

Generated PDFs, figures, helper programs and computed results remain available in the backup. Trellis imports edits to the main source and generated proposal section sources only. To change a computed result, edit the program or data and rerun it. For a result linked from another project, make the change at its origin. Changes to the top-level current file are handled separately. Resolve those before importing a version folder.

**Proposals and references**

The References panel numbers entries in bibliography order. Citation counts appear below each entry. Sidebar numbering leaves the PDF’s citation style unchanged.

For proposals with top-level `\\section` or `\\section*` commands, subsections stay with their parent section. An inline bibliography gets its own `Sections/References.tex`. Keep the generated input paths in the main file. **Export ZIP** gives you an independent copy of the selected snapshot, including the single-file original. If Trellis cannot identify section boundaries, it keeps the single-file source.

**Backups**

History uses approved snapshots in `.trellis/versions/<step-id>/`, including `1.tex`, `1.pdf`, `2.tex`, `2.pdf` and, when needed, numbered `.files` folders for assets. The project record in `.trellis/project.json` tracks decisions, checks and input versions. Current attempts and saved earlier tries live separately in `.trellis/attempts/` and `.trellis/tries/`. Back up the entire project folder, including the hidden `.trellis` folder.
