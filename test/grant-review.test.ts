import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { budgetReport } from '../src/engine/budget.ts';
import { sha, Store } from '../src/engine/project.ts';
import { submissionBlocked, submissionReview } from '../src/engine/readiness.ts';
import { projectRowSummary } from '../src/ui/review.ts';
import { make, step } from './make.ts';

const fresh = () => join(mkdtempSync(join(tmpdir(), 'trellis-grant-review-')), 'Study');
const draft = (s: Store, id: string, text: string) => {
  const a = s.begin(id);
  writeFileSync(join(s.attemptDir(a), s.step(id).file), text);
  s.update(a, { state: 'ready', sha: sha(text) });
  return sha(text);
};
const checklist = [
  '# Submission checklist', '', '## Readiness', '', '**Recommendation: HOLD.**', '',
  '| No. | Blocker | Required owner | Evidence that closes it | Status |',
  '|---|---|---|---|---|', '| 1 | Missing rates | Finance | Signed rates | Open |',
  '| 2 | Permissions | Team | Memo | Resolved |', '', '| Unrelated | Table |', '|---|---|', '| 3 | Text |',
].join('\n');

test('only a stated decision blocks submission, and only explicit open blocker rows are listed', () => {
  assert.deepEqual(submissionReview('check', 2, checklist), {
    step: 'check', version: 2, blocked: true, blockers: [{ issue: 'Missing rates', owner: 'Finance', evidence: 'Signed rates' }],
  });
  for (const phrase of ['Status: BLOCKED.', '## Readiness\n\nDo not submit.', 'Status: On hold', 'No-go',
    '# Example study\n## 1. Readiness\nBlocked.', 'Decision — HOLD']) assert.ok(submissionBlocked(phrase), phrase);
  for (const phrase of ['Status: Not blocked', 'Status: No longer on hold', 'Ready for applicant review.\n\nIf blocked later, contact staff.', 'Hold a meeting']) {
    assert.equal(submissionBlocked(phrase), false, phrase);
  }
  assert.equal(submissionReview('check', 3, checklist.replace('HOLD', 'Ready for applicant review')).blockers.length, 0);
});

test('a blocked checklist survives reopening, takes priority over count warnings and updates with approval', () => {
  const s = make(fresh(), [], { name: 'Submission checklist' });
  const id = 'submission-checklist';
  s.approve(id, draft(s, id, checklist + '\n\nUnexpected 500 racks.'));
  const t = Store.open(s.folder);
  const row = () => projectRowSummary({ folder: t.folder, name: t.project.name, note: '', view: t.view() });
  assert.ok(t.view().flags?.[id]?.numbers);
  assert.equal(row().badge, 'Complete');
  assert.match(row().detail, /blockers to submission/);
  assert.deepEqual(row().target, { kind: 'notices' });
  const digest = draft(t, id, 'Status: Ready for applicant review.');
  assert.equal(t.view().submission?.version, 1);
  assert.equal(row().category, 'needs-approval');
  t.approve(id, digest);
  assert.equal(t.view().submission?.version, 2);
  assert.equal(row().badge, 'Complete');
  assert.match(row().detail, /applicant review/);
});

test('the submission review uses the version each writer received, even with a newer draft or approval', () => {
  const s = make(fresh(), [], { name: 'Proposal' }, 'Study ALPHA');
  s.change([{ do: 'add', id: 'sum', set: step({ name: 'Summary', needs: ['question', 'proposal'] }) },
    { do: 'add', id: 'check', set: step({ name: 'Submission checklist', needs: ['sum'] }) }]);
  s.approve('proposal', draft(s, 'proposal', 'Study ALPHA'));
  s.approve('summary', draft(s, 'summary', 'Study only.'));
  const note = () => s.view().reviewNotes?.summary?.join() ?? '';
  assert.match(note(), /ALPHA/);
  const digest = draft(s, 'proposal', 'Study only.');
  assert.match(note(), /ALPHA/);
  s.approve('proposal', digest);
  assert.match(note(), /ALPHA/);
  draft(s, 'summary', 'Study only.');
  assert.equal(note(), '');
});

test('exclude outside funding and summary rollups while keeping every request line and total', () => {
  const head = '| Item | Amount | Source |\n|---|---|---|\n';
  const quote = { id: 'q', version: 1, file: 'Vendor.md', text: 'Vendor quote\nMeter $500\nCable $200' };
  const text = head + '| Meter | $500 | Vendor.md |\n\n**Table 2. Work outside the request**\n\nSeparate funding.\n\n' +
    head + '| Cable | $200 | Vendor.md |\n| Staff | Pending | |\n\n**Table 3. Request totals**\n\n' +
    '| Item | Formula or rule | Amount |\n|---|---|---|\n| Year 1 direct | Meter | $500 |\n| Indirect base | unknown | Pending |\n| Total request | Year 1 | $500 |';
  const report = budgetReport(text, [quote]);
  assert.equal(report.verified, 1);
  assert.match(report.summary, /1 priced, 0 missing.*line amounts match/);
  assert.deepEqual(report.rows.map((r) => r.kind), ['Verified price', 'Outside request', 'Outside request', 'Summary', 'Summary', 'Summary']);
  assert.match(budgetReport(text.replace('Year 1 | $500', 'Year 1 | $600'), [quote]).summary, /disagree/);
  assert.match(budgetReport(text.replace('Meter | $500', 'Meter | Pending'), [quote]).summary, /0 priced, 1 missing/);
});

test('a general budget heading or a note about another item cannot hide purchases', () => {
  const report = budgetReport([
    '## Budget summary', 'Support is outside the request.', '',
    '| Item | Quantity | Formula or rule | Amount |', '|---|---|---|---|',
    '| Meter | 2 | 2 × $100 | $200 |', '| Cable | 1 | Pending | Pending |',
    '', '**Table 2. Work outside the request**', '| Role | Time |', '|---|---|', '| Staff | 1 month |',
    '', '| Item | Amount |', '|---|---|', '| Battery | $50 |',
  ].join('\n'));
  assert.match(report.summary, /2 priced, 1 missing/);
});
