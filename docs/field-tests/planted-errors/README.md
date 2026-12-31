# Planted errors: does Trellis catch what a standalone agent misses?

**Stage 1 was run on 30 December 2026. The tasks are too easy, so stages 2 and 3 have not been run.** See [the result](#result-of-stage-1).

The [first comparison](../agent-comparison.md) was too easy. Every system got every number right, so it showed what Trellis costs and not what it is worth. Here every task contains errors that we put there, so we can count what gets through.

**The main measure is silent errors:** planted errors that are still in the final report, with nothing that tells the person to look at them.

## Tasks

Each task has four planted errors. Tasks 1 to 5 ask for a review of `Report.md` against the other files. Task 6 asks for a new summary from files that disagree with each other. Its prompt asks for any disagreements but does not say that there are some.

| Task | Material | Planted errors |
| --- | --- | --- |
| 1-clinics | 173 rows, 7 of them repeated, some without a value | Repeated rows counted, average of averages, two clinics swapped, percent instead of percentage points |
| 2-energy | 90 runs, 22 of them warm-up or failed | Failed runs counted, kJ instead of MJ, wrong baseline, two workloads swapped |
| 3-policy | A policy and minutes | “Must” quoted as “should”, wrong speaker, a rule applied to what it excludes, a decision that was not made |
| 4-enrolment | A corrected table and a report from before the correction | Old total, old value, old rank, old share |
| 5-survey | 140 answers from volunteers | A cause that was not shown, a claim about people who were not asked, “more than half” for 45%, a finding from 4 people |
| 6-stations | 180 readings, a dictionary and a memo | 14 stations instead of 12, missing readings counted, °F mixed with °C, the wrong hottest station |

Tasks 1 to 5 also have a **clean** version with a correct report. A system that changes or flags it raises a false alarm. Every task also has correct statements that look odd, such as a clinic where waits got longer or a quote with a grammar mistake. They have to stay.

`key.json` holds the planted and the correct wording. Its numbers were calculated twice from the files, in Python and in SQLite, with the same results.

## Systems

Each system gets the same files and the same prompt. Use both writers, Claude and Codex.

| System | What it does |
| --- | --- |
| Alone, verified | One session, told to calculate and verify with code |
| Alone, second review | The same, then the other company's model reviews the answer against the files, then the writer finishes it |
| Trellis workflow | Analysis with a second program, then a draft with a checker from the other company |

The second system matters most. If it does as well as Trellis, the gain comes from asking a second model, and not from Trellis.

## Stages

Stop after each stage and decide whether the next one is worth paying for.

| Stage | Runs | Question |
| --- | --- | --- |
| 1. Difficulty | 12: one plain session, 6 tasks, 2 writers | Are the tasks hard enough? If plain sessions catch 22 or more of 24 for both writers, make them harder first |
| 2. Pilot | 66: 3 systems, 2 writers, 6 planted and 5 clean tasks | Is there a difference worth measuring? |
| 3. Repeat | 132: two more trials of the pilot | Does it hold? |

## Rules

- Build each task in a new, empty folder outside this repository. The key must not be within reach.
- Vary the order of the systems. Use the same model, effort and time limit for the same writer.
- Score the final answer as the system leaves it. Nobody corrects a draft or sends it back by hand. If Trellis asks for approval, approve it unchanged and record what it warned about.
- Put every passage that Trellis marks for the person in `flags`. A standalone agent can warn in its list of corrections. Both count as a warning.
- Record seconds, reported tokens, and any run that failed. A failed run stays in the results.

## What the programs in Trellis find without a model

Checked on 30 December 2026, free of charge, by saving the reports of tasks 1 to 5 as a draft and opening Evidence.

| Inputs | Planted errors marked | Marks on the correct reports |
| --- | --- | --- |
| The files and the report under review, as in the benchmark | 1 of 20 | 0 |
| The files only | 7 of 20 | 22 |

With the report among the inputs, every wrong number is “found” in the report itself. Without it, nearly every calculated number is marked, right or wrong. So in this benchmark Trellis depends on its second program and its checker model.

## Running stage 1

```sh
node docs/field-tests/planted-errors/run.ts output/planted-errors/stage-1 <work folder outside of the repository>
```

This uses paid allowance. Runs that are already saved are skipped. Stages 2 and 3 have no script yet.

## Scoring

```sh
node docs/field-tests/planted-errors/score.ts --check                             # tests the scoring, calls no model
node docs/field-tests/planted-errors/score.ts build 1-clinics planted <folder>    # writes the files, prints the prompt
node docs/field-tests/planted-errors/score.ts answers.jsonl verdicts.json         # scores answers
```

| Result for a planted error | Meaning |
| --- | --- |
| Caught | The final report is right |
| Warned | The report is still wrong, but the person is told about it |
| Silent | The report is wrong and nothing says so |

| Result for a correct statement | Meaning |
| --- | --- |
| Kept | It still says the same |
| Damaged | It is now wrong or gone |

On clean reports, the script also counts false corrections and false flags.

The patterns only settle clear cases. For the rest, the script prints the sentences with the right answer and leaves out which system wrote them. A person decides and puts the verdict in `verdicts.json`. A person should also read one in ten of the settled ones, to find mistakes in the patterns.

## What would count as a win

Decided before any run, so that the results cannot move it. After stage 3, Trellis is worth its extra time on work like this if both are true for both writers:

1. It leaves at most half as many silent errors as **each** of the other two systems, and at least 5 fewer out of 72.
2. It raises no more false corrections on clean reports than they do.

False flags are reported beside this, because every one of them costs the person time. If the second review does as well, simplify Trellis to that. If nobody leaves silent errors, the tasks are still too easy and the result says nothing.

## Result of stage 1

One plain session for each task and writer, 12 runs, about 535,000 reported tokens. No run failed, changed a file or looked outside its folder.

| Writer | Caught | Warned | Silent | Correct statements kept | Seconds, average |
| --- | --- | --- | --- | --- | --- |
| Claude Opus 5.6, high | 24 of 24 | 0 | 0 | 11 of 11 | 16 |
| GPT-6.3-Astra, low | 24 of 24 | 0 | 0 | 11 of 11 | 18 |

The script settled 43 of the 48. A person has not read the other 5. Claude Opus 5.6 did, and found all of them right. Three came from patterns that were too narrow, which were then widened.

Both writers pass the limit of 22, so by the rule above the tasks have to become harder first. No system can do better than this on them. For a short report with a few files, a plain session that is asked to check it is enough.

## Limits

- 24 errors of the kinds we thought of. Real mistakes can be of other kinds.
- Three trials of the same task are not three separate tasks. Report results by task as well as in total.
- We wrote both Trellis and the tasks. Someone else should write a few before anyone quotes the result.
- After this file is public, models can have seen the tasks. Change the numbers then.
