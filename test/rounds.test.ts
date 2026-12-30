import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { sha, Store } from '../src/engine/project.ts';
import { apply, previewProject } from '../src/shared/plan.ts';
import { baseline, roundRows, snapshot, textChanges } from '../src/shared/rounds.ts';
import type { RoundNote } from '../src/shared/types.ts';
import { make, step } from './make.ts';

function study() {
  const s = make(join(mkdtempSync(join(tmpdir(), 'trellis-rounds-')), 'Study'));
  s.change([{ do: 'add', id: 'end', set: step({ name: 'Review', needs: ['report'] }) }]);
  const approve = (id: string, text: string) => {
    const a = s.begin(id);
    writeFileSync(join(s.attemptDir(a), s.step(id).file), text);
    s.update(a, { state: 'ready', sha: sha(text) });
    s.approve(id, a.sha!);
  };
  approve('report', 'First draft');
  approve('review', 'Compare two samples.');
  return { s, approve };
}

test('a round follows the actual input versions and stops at the saved feedback boundary', () => {
  const { s, approve } = study();
  approve('review', 'Use a longer trial.');
  s.change([{ do: 'change', id: 'report', set: { feedback: { review: 1 } } }]);
  approve('report', 'Two samples.');
  approve('report', 'Two samples, with controls.');
  approve('review', 'Check the controls.');
  const p = s.project;
  assert.equal(baseline(p, 'review', 3), 1);
  assert.equal(baseline(p, 'report', 3), 1);
  assert.equal(baseline(p, 'review', 2), 1);
  const rows = roundRows(p, 'review', 1, 3);
  assert.deepEqual(rows.map((r) => [r.key, r.left, r.right]), [
    ['live:review', [1], [3]], ['live:report', [1], [3]], ['live:question', [1], [1]], ['feedback:review', [], [1]],
  ]);
  assert.equal(rows[1]!.last?.sha, sha('Two samples, with controls.'));
  s.change([{ do: 'change', id: 'report', set: { feedback: {} } }, { do: 'remove', id: 'report' }]);
  const older = roundRows(p, 'review', 1, 3);
  assert.equal(older[1]!.name, 'Report');
  assert.equal(older[1]!.active, false);
  assert.equal(baseline(p, 'review', 3), 1);
});

test('multiple saved branches keep distinct inputs and repeated visits terminate', () => {
  const { s } = study();
  const p = structuredClone(s.project);
  p.versions.question!.push({ ...p.versions.question![0]!, n: 2 });
  p.versions.review![0]!.from.question = 2;
  p.versions.question![0]!.from.review = 1;
  const rows = snapshot(p, 'review', 1);
  assert.deepEqual(rows.get('live:question')!.numbers, [2, 1]);
  assert.deepEqual(rows.get('live:review')!.numbers, [1]);
});

test('round decisions survive reopening, remain independent of approvals, and reject stale writes', () => {
  const { s, approve } = study(), p = s.project;
  const note: RoundNote = { step: 'review', version: 1, decision: 'continue', text: 'Compare the groups.' };
  const before = structuredClone(p.versions);
  s.saveRoundNote(p.id, note, null);
  assert.deepEqual(p.versions, before);
  assert.equal(s.state('review'), 'accepted');
  assert.equal(s.queue.size, 0);
  assert.throws(() => s.saveRoundNote(p.id, { ...note, text: 'stale' }, null), /changed elsewhere/);
  approve('review', 'Keep the sample size fixed.');
  const stop: RoundNote = { ...note, version: 2, decision: 'stop', text: '' };
  s.saveRoundNote(p.id, stop, null);
  const reopened = Store.open(s.folder);
  assert.deepEqual(reopened.project.roundNotes, [note, stop]);
  reopened.restore('review', 1);
  assert.equal(reopened.current('review')?.n, 3);
  assert.deepEqual(reopened.project.roundNotes, [note, stop]);
  reopened.saveRoundNote(p.id, { ...note, text: '  ', decision: 'open' }, note);
  assert.deepEqual(Store.open(s.folder).project.roundNotes, [stop]);
});

test('round notes require the active project, a saved result, and a valid decision', () => {
  const { s } = study();
  const note: RoundNote = { step: 'review', version: 1, decision: 'open', text: 'Check the assumptions.' };
  assert.throws(() => s.saveRoundNote('other', note, null));
  for (const patch of [{ version: 0 }, { version: 2 }, { step: 'missing' }, { decision: 'go' }, { text: 'x'.repeat(4001) }]) {
    assert.throws(() => s.saveRoundNote(s.project.id, { ...note, ...patch } as RoundNote, null));
  }
  assert.equal(s.project.roundNotes, undefined);
});

test('text changes show context, skip long common prefixes and flag truncated previews', () => {
  assert.deepEqual(textChanges('same', 'same').lines, []);
  const prefix = 'a\n'.repeat(4000);
  const result = textChanges(prefix + 'b\nend', prefix + 'c\nend');
  assert.deepEqual(result.lines.map((l) => l?.is), ['same', 'gone', 'new', 'same']);
  assert.equal(result.added, 1);
  assert.equal(result.removed, 1);
  assert.equal(result.cut, false);
  assert.equal(textChanges('a', 'b\n'.repeat(3100)).cut, true);
});

test('reviewing a draft cannot silently replace its saved feedback with another version', () => {
  const { s, approve } = study();
  approve('review', 'Second review');
  const pin = (review: number) => s.change([{ do: 'change', id: 'report', set: { feedback: { review } } }]);
  pin(1);
  const draft = s.begin('report');
  writeFileSync(join(s.attemptDir(draft), s.step('report').file), 'Used review one');
  s.update(draft, { state: 'ready', sha: sha('Used review one') });
  pin(2);
  assert.throws(() => s.beginReview('report'), /made from has changed/);
  assert.equal(s.project.attempts.report, draft);
  s.discard('report');
  const reopened = Store.open(s.folder);
  assert.throws(() => reopened.beginReview('report', 0), /made from has changed/);
  assert.equal(reopened.project.attempts.report, undefined);
  reopened.change([{ do: 'change', id: 'report', set: { feedback: { review: 1 } } }]);
  const retry = reopened.beginReview('report', 0);
  assert.deepEqual(retry.feedback, ['review']);
  assert.equal(retry.from.review, 1);
  reopened.update(retry, { state: 'ready', sha: draft.sha });
  reopened.approve('report', draft.sha!);
  assert.equal(reopened.current('report')!.from.review, 1);
});

test('changing a live dependency into feedback requires a new draft even for the same version', () => {
  const { s } = study();
  s.change([{ do: 'change', id: 'review', set: { needs: ['question', 'report'] } }]);
  const a = s.begin('review');
  writeFileSync(join(s.attemptDir(a), s.step('review').file), 'Review draft');
  s.update(a, { state: 'ready', sha: sha('Review draft') });
  s.discard('review');
  s.change([{ do: 'change', id: 'review', set: { needs: ['question'], feedback: { report: 1 } } }]);
  assert.throws(() => s.beginReview('review', 0), /made from has changed/);
});

test('malformed connection changes cannot erase a pin', () => {
  const { s } = study();
  s.change([{ do: 'change', id: 'report', set: { feedback: { review: 1 } } }]);
  for (const bad of [[], null, false, '']) {
    assert.throws(() => s.change([{ do: 'change', id: 'report', set: { feedback: bad as unknown as Record<string, number> } }]), /saved version/);
    assert.deepEqual(s.step('report').feedback, { review: 1 });
  }
});

test('a proposed replacement cannot inherit the history of a removed feedback source', () => {
  const { s } = study();
  s.change([{ do: 'remove', id: 'review' }]);
  const steps = apply(s.project.steps, [{ do: 'add', id: 'new', set: step({ name: 'Review', needs: ['report'] }) }]);
  const preview = previewProject(s.project, steps);
  assert.ok(steps.some((x) => x.id === 'review'));
  assert.equal(preview.versions.review, undefined);
  assert.equal(preview.versions.report?.length, 1);
  assert.equal(s.project.versions.review?.length, 1);
});

test('a modified historical file cannot silently become input to a later round', () => {
  const { s, approve } = study();
  approve('review', 'New review');
  s.change([{ do: 'change', id: 'report', set: { feedback: { review: 1 } } }]);
  writeFileSync(s.textPath(s.step('review'), 1), 'Unexpected text');
  assert.throws(() => s.read('review', 1), /changed after/);
  s.asks.set('report', 'Check the difference.');
  assert.throws(() => s.begin('report'), /changed after/);
  assert.equal(s.asks.get('report'), 'Check the difference.');
  assert.equal(s.project.wishes?.report, undefined);
  assert.equal(s.project.attempts.report, undefined);
  assert.equal(s.read('review', 2), 'New review');
});

test('invalid feedback provenance is rejected when reopening a project', () => {
  const { s, approve } = study();
  s.change([{ do: 'change', id: 'report', set: { feedback: { review: 1 } } }]);
  approve('report', 'Updated');
  s.current('report')!.from.review = 99;
  s.save();
  assert.throws(() => Store.open(s.folder), /damaged/);
});
