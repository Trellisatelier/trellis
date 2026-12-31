import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Agents } from '../src/agents/agent.ts';
import { Store, sha } from '../src/engine/project.ts';
import { Runner } from '../src/engine/run.ts';
import { possibleReturns } from '../src/shared/diff.ts';
import { approvalSummary, lengthRule, limitIn, reviewVerdict } from '../src/shared/plan.ts';
import { coverage } from '../src/shared/rounds.ts';
import type { Choice } from '../src/shared/types.ts';
import { claude, codex, make, step } from './make.ts';

function draft(s: Store, id: string, text: string) {
  const a = s.begin(id);
  writeFileSync(join(s.attemptDir(a), s.step(id).file), text);
  s.update(a, { state: 'ready', sha: sha(text) });
  return a;
}
function project() {
  const s = make(join(mkdtempSync(join(tmpdir(), 'trellis-round-')), 'P'), [], { checker: null });
  s.change([
    { do: 'add', id: 'panel', set: step({ name: 'Panel', needs: ['report'], format: 'review', reviewers: [claude, codex], checks: [] }) },
    { do: 'add', id: 'paper', set: step({ name: 'Paper', needs: ['report', 'panel'], checker: null }) },
    { do: 'add', id: 'summary', set: step({ name: 'Summary', needs: ['paper'], checker: null }) }
  ]);
  for (const id of ['report', 'panel', 'paper', 'summary']) s.approve(id, draft(s, id, 'Original ' + id).sha!);
  return s;
}
function reviewers() {
  let issue = true;
  const calls: { prompt: string; choice: Choice }[] = [];
  const agent = { async ask(j: { prompt: string; choice: Choice; schema: object }) {
    calls.push(j);
    if (JSON.stringify(j.schema).includes('document')) return { document: 'Revised document' };
    return { summary: 'Independent assessment', recommend: 'Revise', input_issue: issue && j.choice.model === codex.model ? 'Missing final section of the file' : '' };
  } };
  const runner = new Runner({ claude: agent, codex: agent } as unknown as Agents);
  return { runner, calls, clear: () => { issue = false; }, async wait() {
    for (let i = 0; i < 300 && runner.busy; i++) await new Promise((r) => setTimeout(r, 5));
    assert.equal(runner.busy, false);
  } };
}

test('descriptions do not become constraints and empty checks do not become passes', () => {
  const s = { ...project().step('paper'), file: 'Paper.tex', limit: { of: 'pages' as const, most: 12 } };
  for (const t of ['Correct the current 18-page revised document.', 'Read the existing 18-page file.']) assert.equal(limitIn(t, 'tex'), undefined);
  assert.equal(lengthRule(s, [s], ['Use at most 18 pages'])?.limit.most, 12);
  assert.equal(lengthRule(s, [s])?.origin, 'Step settings');
  const footer = approvalSummary(s, [{ check: 'PDF', pass: true, by: 'program', reason: '' }, { check: 'quotes', pass: true, by: 'program', reason: '', seen: { of: 0, compared: 0 } }]);
  assert.match(footer, /1 check passed, 1 had nothing to check/);
  assert.doesNotMatch(footer, /passed for/);
  const request = ['Avoid implying confirmed rates, allocated hours, or commitments.'];
  assert.deepEqual(possibleReturns(request, 'No rates or hours are confirmed.'), []);
  assert.deepEqual(possibleReturns(request, 'Confirmed rates', 'Confirmed rates'), []);
});

test('a one-time request and its decisions survive review and approval without affecting a future run', () => {
  const s = project(), request = 'Update wording. Explain changes.';
  s.asks.set('paper', request);
  const a = draft(s, 'paper', 'Changed');
  assert.throws(() => s.markRevision('paper', 'stale', 0, 'deferred'));
  s.markRevision('paper', a.id, 0, 'addressed');
  s.markRevision('paper', a.id, 1, 'deferred');
  const reopened = Store.open(s.folder), retry = reopened.beginReview('paper');
  assert.deepEqual(retry.wishes, [request]);
  reopened.update(retry, { state: 'ready', sha: a.sha });
  reopened.approve('paper', a.sha!);
  assert.deepEqual(reopened.current('paper')?.items?.map((i) => i.decision), ['addressed', 'deferred']);
  assert.deepEqual(reopened.current('paper')?.wishes, [request]);
  assert.ok(!reopened.told(reopened.begin('paper')).goal!.includes(request));
});

test('pending replacement is separate from approved readiness and abandoning cancels follow-ups', async () => {
  const s = project(), t = reviewers();
  assert.throws(() => t.runner.startRound(s, 'panel', 'paper', 2, []));
  assert.throws(() => t.runner.startRound(s, 'panel', 'paper', 1, ['summary']));
  t.runner.startRound(s, 'panel', 'paper', 1, ['paper', 'summary']);
  assert.equal(s.ready('paper')?.n, 1);
  await t.wait();
  assert.equal(s.state('summary'), 'accepted');
  assert.equal(s.step('panel').feedback, undefined);
  s.discard('panel');
  t.runner.advance(s);
  assert.equal(s.queue.size, 0);
  assert.equal(s.asks.size, 0);
  assert.equal(s.state('paper'), 'accepted');
  assert.equal(t.calls.length, 2);
});

test('a round targets one version, retries just the affected reviewer and pauses at each approval', async () => {
  const s = project(), t = reviewers();
  t.runner.startRound(s, 'panel', 'paper', 1, ['paper', 'summary']);
  await t.wait();
  const a = s.project.attempts.panel!;
  assert.equal(a.state, 'ready', a.note);
  assert.ok(t.calls.every((j) => j.prompt.includes('Review target for this round: Paper.md (version 1)') && j.prompt.includes('Original paper')));
  assert.equal(a.panel?.[0]?.inputs?.find((i) => i.file === 'Paper.md')?.sha, sha('Original paper'));
  assert.equal(reviewVerdict(a.results.find((x) => !x.pass)!), 'missing');
  assert.throws(() => s.approve('panel', a.sha!), /Say why/);
  t.clear();
  await t.runner.retryPanelist(s, 'panel', a.id, 1);
  assert.deepEqual(t.calls.map((j) => j.choice.model), [claude.model, codex.model, codex.model]);
  assert.equal(s.project.attempts.panel!.panel?.[0]?.attempt, a.id);
  for (const id of ['panel', 'paper', 'summary']) {
    const current = s.project.attempts[id]!;
    assert.equal(current?.state, 'ready', current?.note);
    assert.equal(current.manual, true);
    s.approve(id, current.sha!);
    if (id === 'panel') assert.equal(s.state('summary'), 'out-of-date');
    t.runner.advance(s);
    await t.wait();
  }
  const saved = Store.open(s.folder);
  assert.deepEqual(coverage(saved.project).map(({ used, current }) => [used, current]), [[1, 2]]);
  assert.deepEqual(saved.step('panel').feedback, { paper: 1 });
  assert.equal(saved.current('summary')?.from.paper, 2);
  assert.equal(saved.state('summary'), 'accepted');
  assert.equal(saved.read('paper', 1), 'Original paper');
  assert.equal(t.calls.length, 5);
});

test('connecting the next panel input preserves approvals until a replacement is accepted', () => {
  const s = project();
  s.change([{ do: 'change', id: 'panel', set: { feedback: { paper: 1 } } }]);
  assert.equal(s.state('panel'), 'accepted');
  assert.equal(s.state('summary'), 'accepted');
  assert.equal(s.current('panel')?.from.paper, undefined);
  const a = s.begin('panel');
  assert.equal(a.from.paper, 1);
  s.update(a, { state: 'stopped' });
  const reopened = Store.open(s.folder);
  assert.equal(reopened.ready('summary')?.n, 1);
  reopened.change([{ do: 'change', id: 'panel', set: { goal: 'Use different criteria.' } }]);
  assert.equal(reopened.state('summary'), 'out-of-date');
});
