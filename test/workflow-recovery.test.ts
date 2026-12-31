import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Agent } from '../src/agents/agent.ts';
import { Runner } from '../src/engine/run.ts';
import { Store, sha } from '../src/engine/project.ts';
import { propose } from '../src/engine/template.ts';
import { evidence, mapEvidencePages } from '../src/engine/evidence.ts';
import { submissionBlocked } from '../src/engine/readiness.ts';
import { nowDoing, status } from '../src/ui/status.ts';
import { weave } from '../src/ui/layout.ts';
import { Plain, type AgentInfo, type Choice, type Evidence } from '../src/shared/types.ts';
import { claude, codex, make, step } from './make.ts';

const folder = () => join(mkdtempSync(join(tmpdir(), 'trellis-workflow-')), 'Study');
const backup = { ...codex, model: 'gpt-alt', name: 'Backup' };
const catalog = (): AgentInfo[] => [claude, codex].map(({ provider }) => ({
  provider, ok: true, note: '', models: [claude, codex, backup].filter((x) => x.provider === provider)
    .map((x) => ({ id: x.model, name: x.name, effort: 'low', efforts: ['low', 'high', 'max'] })),
}));
const agent = (ask: Agent['ask']): Agent => ({ ask, info: async () => catalog()[0]!, limits: async () => true });
const approve = (s: Store, id: string, text: string) => {
  const a = s.begin(id);
  writeFileSync(join(s.attemptDir(a), s.step(id).file), text);
  s.update(a, { state: 'ready', sha: sha(text) });
  s.approve(id, sha(text));
};
const ideas = (choice: Choice) => ({ question: 'How?', finding: 'Scope', ideas: ['A', 'B', 'C'].map((letter) => ({
  name: choice.name + letter, what: 'Test', good: 'Useful', risk: 'Slow',
})) });

test('revised requirements refresh an old Direction draft once, after approval only', async () => {
  const s = make(folder(), [], { name: 'Requirements' });
  s.change([{ do: 'add', id: 'direction', set: step({ format: 'ideas', name: 'Direction', needs: ['requirements'], checks: [] }) }]);
  const who = agent(async ({ doing, choice }) => doing?.includes('proposing') ? ideas(choice) :
    doing?.includes('comparing') ? { groups: [] } : { choose: 'B', why: 'Clear' });
  const runner = new Runner({ claude: who, codex: who });
  approve(s, 'requirements', 'Duration 2 years.');
  await runner.start(s, 'direction');
  const old = s.project.attempts.direction!;
  assert.equal(old.state, 'ready');
  approve(s, 'requirements', 'Duration  **2** years.');
  assert.equal(s.queue.size, 0);
  approve(s, 'requirements', 'Duration 3 years.');
  assert.deepEqual([...s.queue], ['direction']);
  runner.advance(s);
  const next = s.project.attempts.direction!;
  assert.notEqual(next.id, old.id);
  assert.equal(next.from.requirements, 3);
  assert.equal(s.project.tries?.direction?.at(-1)?.attempt, old.id);
  assert.equal(s.queue.size, 0);
  await new Promise((done) => setImmediate(done));
  assert.equal(next.state, 'ready');
});

for (const mode of ['quota', 'silence', 'failure']) test('only the affected reviewer switches on ' + mode, async () => {
  const s = make(folder(), [], { format: 'review', reviewers: [claude, codex], minutes: 0 });
  const calls: string[] = [];
  const who = agent(async ({ choice, signal, trouble }) => {
    calls.push(choice.name);
    if (choice.model === codex.model) {
      if (mode === 'failure') throw new Plain('Provider unavailable');
      if (mode === 'silence') return new Promise(() => {}); // ignores even the abort signal
      return new Promise((_, fail) => {
        signal.addEventListener('abort', () => fail(signal.reason));
        if (mode === 'quota') trouble!('Usage limit reached');
      });
    }
    return { summary: 'Clear.', recommend: 'Accept.' };
  });
  const runner = new Runner({ claude: who, codex: who }, catalog, 80);
  await runner.start(s, 'report');
  const a = s.project.attempts.report!;
  assert.equal(a.state, 'ready', a.note);
  assert.equal(a.clock, undefined);
  assert.deepEqual(calls, [claude.name, codex.name, backup.name]);
  assert.deepEqual(a.panel?.map((x) => x.choice.name), [claude.name, backup.name]);
  assert.equal(Store.open(s.folder).step('report').reviewers?.[1]?.model, codex.model);
  await runner.retryPanelist(s, 'report', a.id, 0);
  assert.deepEqual(calls.slice(3), [claude.name]);
});

test('replacement ballot does not relabel proposals or recall finished voters', async () => {
  const s = make(folder(), [], { format: 'ideas', checks: [] });
  const calls: string[] = [];
  const who = agent(async ({ doing, choice }) => {
    calls.push(choice.name + ' ' + doing);
    if (doing?.startsWith('proposing')) return ideas(choice);
    if (doing?.startsWith('comparing')) return { groups: [] };
    if (choice.model === codex.model) throw new Plain('Quota reached');
    return { choose: 'A', why: 'Sound' };
  });
  await new Runner({ claude: who, codex: who }, catalog).start(s, 'report');
  const a = s.project.attempts.report!;
  assert.equal(a.state, 'ready', a.note);
  assert.deepEqual(a.votes?.map((x) => x.name), [claude.name, backup.name]);
  assert.deepEqual(a.replies?.map((x) => x.choice.name), [claude.name, codex.name]);
  assert.equal(calls.length, 6);
});

test('file writer fallback rebuilds the text request without forwarding partial output', async () => {
  const s = make(folder(), [], { checker: null, minutes: 0 });
  const who = agent(async ({ prompt, choice }) => {
    assert.equal(choice.model, codex.model);
    assert.doesNotMatch(prompt, /partial output/);
    return { document: 'The replacement text.' };
  });
  const writer = { ...who, async work({ folder }: { folder: string }) {
    writeFileSync(join(folder, 'Report.md'), 'partial output');
    throw new Plain('Capacity');
  } };
  await new Runner({ claude: writer, codex: who }, catalog).start(s, 'report');
  assert.equal(s.draft('report'), 'The replacement text.');
  assert.equal(s.project.attempts.report?.worker.name, codex.name);
  assert.equal(s.step('report').worker?.name, claude.name);
});

test('no substitute on user stop or when it would make a writer its own checker', async () => {
  const s = make(folder(), [], { worker: codex, checker: claude });
  let calls = 0;
  const who = agent(async ({ signal }) => {
    if (++calls === 1) return new Promise((_, fail) => signal.addEventListener('abort', () => fail(signal.reason)));
    throw new Plain('Capacity');
  });
  const runner = new Runner({ claude: who, codex: who }, () => catalog().slice(0, 1));
  const end = runner.start(s, 'report');
  runner.stop(s, 'report');
  await end;
  assert.equal(calls, 1);
  await runner.start(s, 'report');
  assert.equal(calls, 2);
  assert.equal(s.state('report'), 'failed');
});

test('grant drafting defaults use the recommended model at maximum effort and no fixed deadline', () => {
  const s = Store.create({ folder: folder(), name: 'Grant', question: 'Grant', files: [], coordinator: claude });
  propose(s, 'grant', catalog(), { worker: backup });
  s.decide(s.project.chat[0]!.id, true);
  for (const name of ['draft', 'proposal']) {
    assert.deepEqual(s.step(name).worker, { ...codex, effort: 'max' });
    assert.equal(s.step(name).minutes, 0);
  }
  assert.equal(s.step('requirements').worker?.model, backup.model);
  const w = weave(s.project.steps);
  const at = (id: string) => w.nodes.find((n) => n.id === id)!.top;
  for (const name of ['direction', 'outline', 'work-plan', 'draft', 'proposal', 'summary', 'submission-checklist'])
    assert.equal(at(name), at('requirements'), name);
});

test('one group description and a completed workflow with a distinct readiness finding', () => {
  const s = make(folder(), [], { name: 'Submission checklist' });
  const id = 'submission-checklist';
  approve(s, id, '## Readiness\nBlocked. Missing signatures.');
  const view = s.view();
  const noop = () => {};
  assert.match(status(view, noop, noop, noop).text, /^Submission checklist is finished.*blockers to submission/);
  assert.equal(submissionBlocked('## Readiness\nReady for applicant review. If blocked, call staff.\nStatus: Blocked'), false);
  const a = s.begin(id);
  a.doing = [claude, codex].map((c) => ({ ...c, what: 'reviewing the draft', at: a.startedAt }));
  assert.equal(nowDoing(a), 'Claude Test 1 and Codex Test 1 are reviewing the draft');
});

test('section references are not quantities, and short PDF headings use exact lines', () => {
  const s = make(folder(), [], { format: 'ideas' });
  const a = s.begin('report'), text = 'Section 2.1 and sections 4.1–4.3 require 4.1% growth.';
  writeFileSync(join(s.attemptDir(a), 'Report.md'), text);
  s.update(a, { state: 'ready', sha: sha(text) });
  assert.deepEqual(evidence(s, 'report', 'draft')!.blocks.flatMap((b) => b.marks.map((m) => m.words)), ['4.1']);
  const report: Evidence = { blocks: [{ text: '### Aim', marks: [] }], behind: [] };
  mapEvidencePages(report, ['This is the aim.', '2.1 Aim\nDetails']);
  assert.equal(report.blocks[0]?.page, 2);
});

test('Direction traces budget shares and separates illustrative arithmetic from unsupported claims', () => {
  const s = make(folder(), [], { format: 'ideas' }, 'Add $12,000 participant support per year. Total $147,000/year or $294,000 over two years.');
  const a = s.begin('report');
  const marks = (text: string) => {
    writeFileSync(join(s.attemptDir(a), 'Report.md'), text);
    s.update(a, { state: 'ready', sha: sha(text) });
    return evidence(s, 'report', 'draft')!.blocks.flatMap((b) => b.marks.map((m) => [m.words, m.kind]));
  };
  assert.deepEqual(marks('Participant support is only $24,000 ÷ $294,000 = 8.2% of the total.'), [
    ['24,000', 'computed'], ['294,000', 'sourced'], ['8.2', 'computed'],
  ]);
  assert.equal(marks('Equipment is $24,000 ÷ $294,000 = 8.2% of the total.')[0]![1], 'unverified');
  assert.deepEqual(marks('For example, $1,400,000 × 0.70 = $980,000.').map(([, k]) => k), ['judged', 'judged', 'computed']);
  assert.equal(marks('For example, $1,400,000 × 0.70 = $970,000.').at(-1)![1], 'unverified');
});
