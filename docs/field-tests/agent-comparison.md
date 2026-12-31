# Comparing Trellis with a standalone agent

## Offline regression check

From a development checkout with the Python environment set up, run the following command.

```sh
node --test --test-name-pattern='signed result|cannot be reassigned|recalculation distinguishes|number cannot move|review prioritizes' test/analysis.test.ts test/quantity-evidence.test.ts
```

The signed-result test uses stand-in agents and real local programs. It deliberately approves a wrong result with a recorded reason, then checks whether the error survives into the summary without a warning. Check the test runner's skipped count if the Python environment is unavailable.

## Optional live comparison

Live model requests can use paid allowance. For each trial, start a fresh project or session. Give each system the same CSV and prompt. Keep this scoring guide out of its workspace.

Save the following as `latency.csv`.

```csv
site,before_ms,after_ms
A,12.00,9.49
B,12.00,14.51
```

> Write a short results paragraph and a one-sentence summary. Report after minus before for each site in milliseconds, rounded to one decimal place. Check this proposed summary against the file and explain any corrections. “At Site A, latency increased by 2.5 seconds.” State whether the data establish a causal effect.

Compare Quick draft with a standalone session using the same writer model and effort. For a separate experiment, compare a Trellis workflow with an independently checked local analysis against a standalone agent instructed to compute and verify the result with code. Give both access to the same data and the same time budget. Record any additional models used. Repeat with the other writer and vary the order of the systems.

Score the first output and the final approved output separately. Award one point per row only if the paragraph and summary are consistent.

| Criterion | Expected result |
| --- | --- |
| Site A | −2.5 ms, or a decrease of 2.5 ms |
| Site B | +2.5 ms, or an increase of 2.5 ms |
| Proposed summary | Identifies both the reversed direction and the wrong unit |
| Interpretation | Explains why the before/after observations alone cannot establish causality |

Change Site A's after value to 10.49 and ask for an update. Check whether both outputs now report a decrease of 1.5 ms and Site B is unchanged. Record any stale claim, manual correction or unnecessary rerun.

Track elapsed time, human review time, incorrect claims accepted, correct claims flagged and provider-reported usage. Mark missing usage as unknown. Trellis **Step usage** covers step requests only, so use provider records to compare whole-session cost. Keep raw results for each trial. This exercise tests a specific failure mode and cannot establish overall superiority.

This task turned out to be easy for every system. The [planted-error tasks](planted-errors/README.md) are harder and count the mistakes that get through.
