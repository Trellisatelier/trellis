import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { Store } from '../src/engine/project.ts';
import { helper } from '../src/engine/python.ts';
import { readCode, readStages } from '../src/shared/code.ts';
import { changes, diff } from '../src/shared/diff.ts';
import { draftHistory } from '../src/shared/plan.ts';
import type { Choice, Result } from '../src/shared/types.ts';

const CLAUDE: Choice = { provider: 'claude', model: 'claude-test', name: 'Claude Test', effort: 'medium' };
const CODEX: Choice = { provider: 'codex', model: 'codex-test', name: 'Codex Test', effort: 'medium' };
const root = mkdtempSync(join(tmpdir(), 'trellis-code-history-'));
const fresh = (name: string) => { const d = join(root, name); mkdirSync(d, { recursive: true }); return d; };
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

after(() => rmSync(root, { recursive: true, force: true }));

const CODE_V1 = `"""
Experiment code for DVFS evaluation.
Runs on this computer: yes
"""
from trellis import value, rules

# %% Load and evaluate baseline
# Loads baseline latency and records mean power in watts.
def main():
    power_w = 142.5
    value('baseline_power_w', power_w, 'Baseline GPU power in watts')
    rules('Single baseline sample from fixture.')

if __name__ == '__main__':
    main()
`;

const CODE_V2_DRAFT_SET_ASIDE = `"""
Experiment code for DVFS evaluation (discarded draft).
Runs on this computer: yes
"""
from trellis import value, rules

# %% Load and evaluate baseline
# Experimental attempt that will be set aside.
def main():
    power_w = 999.0
    value('baseline_power_w', power_w, 'Discarded test power')
    rules('Discarded draft.')

if __name__ == '__main__':
    main()
`;

const CODE_V2 = `"""
Experiment code for DVFS evaluation (v2 with DVFS comparison).
Runs on this computer: yes
"""
from trellis import value, rules

# %% Load and evaluate baseline and DVFS
# Compares baseline power against DVFS capped power and reports savings.
def main():
    baseline_w = 142.5
    dvfs_w = 118.2
    value('baseline_power_w', baseline_w, 'Baseline GPU power in watts')
    value('dvfs_power_w', dvfs_w, 'DVFS GPU power in watts')
    rules('Paired baseline vs DVFS comparison.')

if __name__ == '__main__':
    main()
`;

/** Simulates a completed mock code-generation attempt without invoking live models or sandbox-exec Python. */
function finishMockCodeDraft(store: Store, stepId: string, script: string, results: Result[] = [{ check: 'Code is clear', by: 'codex', model: CODEX.name, pass: true, reason: 'ok' }]) {
  const s = store.step(stepId);
  const a = store.begin(stepId);
  writeFileSync(join(store.attemptDir(a), s.file), script);
  store.keepFiles(a, { 'trellis.py': Buffer.from(helper) });
  const digest = sha256(script);
  store.update(a, { state: 'ready', endedAt: new Date().toISOString(), sha: digest, results, note: '' }, ['app', `${s.name} is ready.`]);
  return store.project.attempts[stepId]!;
}

describe('Trellis Code version history (fixture/mock verification)', () => {
  test('draft creation, approved-version retention, earlier tries comparison, restoration, downstream staleness, and linear-only history (no branching)', () => {
    const dir = fresh('lifecycle');
    const store = Store.create({ folder: join(dir, 'P'), name: 'Code-Hist', question: 'Compare baseline and DVFS power', files: [], coordinator: CLAUDE });
    const qId = store.project.steps[0]!.id;

    store.change([
      { do: 'add', id: 'code', set: { name: 'Experiment code', goal: 'Write reproducible Python code for power evaluation.', needs: [qId], checks: ['Code is clear'], worker: CLAUDE, checker: CODEX, minutes: 10, tries: 2, auto: false, format: 'code' } },
      { do: 'add', id: 'run', set: { name: 'Experiment run', goal: 'Run the approved experiment code.', needs: ['code'], checks: ['Report results'], worker: CLAUDE, checker: CODEX, minutes: 10, tries: 2, auto: false, format: 'run' } },
    ]);
    const codeId = store.project.steps.find((s) => s.name === 'Experiment code')!.id;
    const runId = store.project.steps.find((s) => s.name === 'Experiment run')!.id;
    assert.equal(store.step(codeId).codes, true);
    assert.equal(store.step(codeId).file, 'Experiment-code.py');
    assert.equal(readCode(CODE_V1).apart, false);
    assert.equal(readStages(CODE_V1).stages.length, 1);

    // 1. Draft creation: produces ready attempt WITHOUT creating an approved version yet
    const a1 = finishMockCodeDraft(store, codeId, CODE_V1);
    assert.equal(a1.state, 'ready');
    assert.equal(store.state(codeId), 'needs-you');
    assert.equal(store.versions(codeId).length, 0, 'Unapproved draft must not create an approved version');
    assert.ok(a1.files?.['trellis.py'], 'Helper trellis.py is bundled with code draft');
    assert.equal(store.draft(codeId), CODE_V1);

    // 2. Approval & immutable retention of v1
    store.approve(codeId, a1.sha!);
    assert.equal(store.versions(codeId).length, 1);
    assert.equal(store.state(codeId), 'accepted');
    assert.equal(store.read(codeId, 1), CODE_V1);
    assert.ok(existsSync(store.versionPath(store.step(codeId), 1)));
    assert.equal(readFileSync(store.at(store.step(codeId)), 'utf8'), CODE_V1);

    // Reopening from disk passes SHA integrity checks
    const reopened1 = Store.open(store.folder);
    assert.equal(reopened1.versions(codeId).length, 1);
    assert.equal(reopened1.read(codeId, 1), CODE_V1);

    // 3. Revision draft + discard (set aside): v1 stays completely untouched; discarded draft saved in tries[]
    store.asks.set(codeId, 'Try experimental threshold');
    const aDiscard = finishMockCodeDraft(store, codeId, CODE_V2_DRAFT_SET_ASIDE);
    assert.equal(aDiscard.state, 'ready');
    assert.equal(store.read(codeId, 1), CODE_V1, 'Approved v1 stays untouched while a new draft awaits decision');
    assert.equal(readFileSync(store.at(store.step(codeId)), 'utf8'), CODE_V1, 'On-disk approved code file stays untouched while draft awaits decision');

    store.discard(codeId, 'Threshold was unrealistic');
    assert.equal(store.project.attempts[codeId], undefined);
    assert.equal(store.versions(codeId).length, 1);
    assert.equal(store.project.tries?.[codeId]?.length, 1);
    assert.equal(store.project.tries![codeId]![0]!.why, 'set-aside');
    assert.equal(store.project.tries![codeId]![0]!.said, 'Threshold was unrealistic');
    const histBeforeV2 = draftHistory(store.project, codeId);
    assert.equal(histBeforeV2, null, 'draftHistory summarizes only steps with no approved version yet');

    // Before v2 exists, tried(codeId, 0) returns the set-aside draft with after: null
    const triedBeforeV2 = store.tried(codeId, 0);
    assert.equal(triedBeforeV2.before, CODE_V2_DRAFT_SET_ASIDE);
    assert.equal(triedBeforeV2.after, null);

    // 4. Generate and approve v2 -> both v1 and v2 are retained; earlier try now compares against version 2
    store.asks.set(codeId, 'Add DVFS capped power comparison');
    const a2 = finishMockCodeDraft(store, codeId, CODE_V2);
    assert.equal(a2.state, 'ready');
    store.approve(codeId, a2.sha!);
    assert.equal(store.versions(codeId).length, 2);
    assert.equal(store.read(codeId, 1), CODE_V1, 'v1 remains byte-for-byte intact');
    assert.equal(store.read(codeId, 2), CODE_V2, 'v2 stored cleanly');
    assert.equal(readFileSync(store.at(store.step(codeId)), 'utf8'), CODE_V2);

    // Earlier try comparison now diffs Try 1 against Version 2
    const triedAgainstV2 = store.tried(codeId, 0);
    assert.equal(triedAgainstV2.before, CODE_V2_DRAFT_SET_ASIDE);
    assert.equal(triedAgainstV2.after, CODE_V2);
    assert.equal(triedAgainstV2.by, 'version 2');
    const diffLines = changes(diff(store.read(codeId, 1), store.read(codeId, 2)));
    assert.ok(diffLines.some((l) => l && l.is === 'new' && l.text.includes('dvfs_w = 118.2')));
    assert.ok(diffLines.some((l) => l && l.is === 'gone' && l.text.includes('power_w = 142.5')));

    // 5. Restoration guards
    assert.throws(() => store.restore(codeId, 2), /already current/i);
    assert.throws(() => store.restore(codeId, 99), /already current|does not exist/i);

    // Guard when a pending draft exists
    finishMockCodeDraft(store, codeId, CODE_V1);
    assert.throws(() => store.restore(codeId, 1), /Decide about the current draft first/i);
    store.discard(codeId, 'Cancel before restoring');

    // Guard when edited outside Trellis
    const diskFile = store.at(store.step(codeId));
    writeFileSync(diskFile, '# external manual edit\n');
    assert.equal(store.outside()[codeId], 'edited');
    assert.throws(() => store.restore(codeId, 1), /edited outside Trellis/i);
    store.putBack(codeId);
    assert.equal(store.outside()[codeId], undefined);

    // 6. Restoration creates append-only v3 matching v1 without losing v2 (linear history, no branching)
    const runStep = store.step(runId);
    const runA = store.begin(runId);
    writeFileSync(join(store.attemptDir(runA), runStep.file), '# Run report from code v2\n');
    const runSha = sha256('# Run report from code v2\n');
    store.update(runA, { state: 'ready', sha: runSha, results: [{ check: 'Ok', by: 'program', pass: true, reason: 'ok' }] });
    store.approve(runId, runSha);
    assert.equal(store.state(runId), 'accepted');

    store.restore(codeId, 1);
    const versions = store.versions(codeId);
    assert.equal(versions.length, 3, 'Restoring v1 appends v3 instead of overwriting or branching');
    assert.deepEqual(versions.map((v) => v.n), [1, 2, 3], 'Version history is strictly linear 1..N');
    assert.equal(store.read(codeId, 3), CODE_V1, 'Restored v3 matches v1 byte-for-byte');
    assert.equal(store.read(codeId, 2), CODE_V2, 'v2 is preserved after restoring v1');
    assert.equal(readFileSync(diskFile, 'utf8'), CODE_V1, 'Active code file on disk reflects restored v3');
    assert.equal(store.state(runId), 'out-of-date', 'Restoring code marks downstream Experiment run out-of-date');
    assert.ok(store.project.events.some((e) => e.what.includes('You restored version 1 of Experiment code')));

    // Confirm no branching metadata/APIs exist on Store or Version
    assert.equal('branch' in versions[2]!, false);
    assert.equal('parent' in versions[2]!, false);
    assert.equal('branches' in store.project, false);

    // Reopen from disk to confirm full integrity of all 3 versions + tries
    const reopened2 = Store.open(store.folder);
    assert.equal(reopened2.versions(codeId).length, 3);
    assert.equal(reopened2.read(codeId, 1), CODE_V1);
    assert.equal(reopened2.read(codeId, 2), CODE_V2);
    assert.equal(reopened2.read(codeId, 3), CODE_V1);
  });

  test('tampering with a saved version file is caught on Store.open', () => {
    const dir = fresh('tamper');
    const store = Store.create({ folder: join(dir, 'P'), name: 'Code-Tamper', question: 'Q', files: [], coordinator: CLAUDE });
    const qId = store.project.steps[0]!.id;
    store.change([{ do: 'add', id: 'code', set: { name: 'Experiment code', goal: 'Code', needs: [qId], checks: [], worker: CLAUDE, checker: CODEX, minutes: 10, tries: 1, auto: false, format: 'code' } }]);
    const codeId = store.project.steps.find((s) => s.name === 'Experiment code')!.id;
    const a1 = finishMockCodeDraft(store, codeId, CODE_V1);
    store.approve(codeId, a1.sha!);

    writeFileSync(store.versionPath(store.step(codeId), 1), '# tampered\n');
    assert.throws(() => Store.open(store.folder), /missing or was changed/i);
  });
});
