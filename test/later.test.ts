import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Agents } from '../src/agents/agent.ts';
import { evidence } from '../src/engine/evidence.ts';
import { entries } from '../src/engine/checks.ts';
import { checkReferences, withYears } from '../src/engine/latex.ts';
import { Store, sha } from '../src/engine/project.ts';
import { Runner } from '../src/engine/run.ts';
import { stale } from '../src/shared/plan.ts';
import { compose, type Found } from '../src/shared/sources.ts';
import type { Choice } from '../src/shared/types.ts';
import { claude, codex, make, step } from './make.ts';

const gemini: Choice = { provider: 'gemini', model: 'gemini-test-1', name: 'Gemini Test 1', effort: 'low' };
const paper = (key: string, title: string, author: string, year: string): Found => ({ key, kind: 'paper', title, authors: [author], year, venue: 'J', doi: '', url: '', copies: '', cited: '', from: 'OpenAlex', why: '', text: '' });
const src = entries([{ file: 'Need.md', list: true, text: compose([], [paper('levitt2025', 'Robots that insert drives in a rack', 'Ana Levitt', '2025'), paper('han2022', 'An in-depth study of correlated failures', 'Shujie Han', '2022')]) }]);
const list = (...x: string[]) => `\\begin{thebibliography}{9}\n${x.join('\n')}\n\\end{thebibliography}`;

test('every wrong reference is named at once, and a missing year is added by the program', () => {
  const levitt = '\\bibitem{levitt2025} A. Levitt. \\emph{Robots that insert drives in a rack}. arXiv:2501.12345.', han = '\\bibitem{han2022} S. Han. \\emph{An in-depth study of correlated failures}. 2021.';
  const r = checkReferences(list(levitt, han), src); assert.equal(r.pass, false); assert.match(r.reason, /levitt2025 is from 2025.*han2022 is from 2022/);
  const made = withYears(list(levitt, han), src); assert.deepEqual(made.keys, ['levitt2025'], 'another year is for the writer to settle'); assert.match(made.text, /arXiv:2501\.12345\. 2025\.\n/); assert.match(checkReferences(made.text, src).reason, /^han2022 is from 2022/);
  assert.deepEqual(withYears(list(levitt.replace('A. Levitt', 'B. Other')), src).keys, [], 'nor is a wrong author made to look right');
  const long = `\\bibitem{han2022} S. Han, ${'A. Longname, '.repeat(40)}\\emph{An in-depth study of correlated failures}. 2022.`; assert.deepEqual(withYears(list(long), src).keys, []); assert.ok(checkReferences(list(long), src).pass, 'the year may stand after many names');
});

test('a number the person asked for counts as given by them, and a quoted one or one from an AI does not', () => {
  const s = project(), mark = (wish: string, text: string) => { s.asks.set('plan', wish); const a = s.begin('plan'); writeFileSync(join(s.attemptDir(a), s.step('plan').file), text); s.update(a, { state: 'ready', sha: sha(text) }); const m = evidence(s, 'plan', 'draft')!.blocks.flatMap((b) => b.marks).find((x) => /\d/.test(x.words)); return [m?.kind, m?.says]; };
  const text = 'The test runs 299 trials.';
  assert.deepEqual(mark('Use 299 trials everywhere.', text), ['sourced', 'You asked for this in a change to Plan']);
  assert.equal(mark('Check “It runs 299 trials” again.', text)[0], 'unverified'); assert.equal(mark('Use 299 nodes.', text)[0], 'unverified'); assert.equal(mark('Use 299 trials everywhere.', 'We observed 299 trials.')[0], 'unverified', 'a wish is no measurement');
  s.project.decisions = [{ step: 'plan', do: 'change', what: 'Use 299 trials everywhere.', why: 'x', by: claude, at: '' } as never]; assert.equal(mark('Use 299 trials everywhere.', text)[0], 'unverified');
});

function project() {
  const s = make(join(mkdtempSync(join(tmpdir(), 'trellis-later-')), 'P'), [], { checker: null });
  s.change([
    { do: 'add', id: 'plan', set: step({ name: 'Plan', needs: ['report'], checker: null, checks: [] }) },
    { do: 'add', id: 'budget', set: step({ name: 'Budget', needs: ['plan'], checker: null, checks: [] }) },
    { do: 'add', id: 'proposal', set: step({ name: 'Proposal', needs: ['plan', 'budget'], checker: null, checks: [] }) },
    { do: 'add', id: 'checklist', set: step({ name: 'Checklist', needs: ['proposal'], checker: null, checks: [] }) }
  ]);
  for (const id of ['report', 'plan', 'budget', 'proposal', 'checklist']) { const a = s.begin(id), text = `First ${id}`; writeFileSync(join(s.attemptDir(a), s.step(id).file), text); s.update(a, { state: 'ready', sha: sha(text) }); s.approve(id, sha(text)); }
  return s;
}
const all = (s: Store) => ['plan', 'budget', 'proposal', 'checklist'].map((id) => s.state(id));

test('a later decision goes back into earlier documents, and what was made from them stays approved', async () => {
  const s = project(), asked: string[] = [], agent = { async ask(j: { prompt: string }) { asked.push(j.prompt); return { document: `Changed ${asked.length}`, remarks: '' }; } };
  const runner = new Runner({ claude: agent, codex: agent } as unknown as Agents), rest = async () => { for (let i = 0; i < 400 && runner.busy; i++) await new Promise((r) => setTimeout(r, 5)); assert.equal(runner.busy, false); };
  assert.throws(() => runner.align(s, 'proposal', 'Use 299 trials.', []), /Choose approved documents/); assert.throws(() => runner.align(s, 'proposal', 'Use 299 trials.', ['checklist']), /come before this one/);
  runner.align(s, 'proposal', 'Use 299 trials.', ['plan', 'budget']); await rest();
  assert.equal(asked.length, 1, 'the budget waits for the plan'); assert.match(asked[0]!, /Use 299 trials\.[\s\S]*decided in a document that comes later[\s\S]*among your files as later-document/); assert.match(asked[0]!, /First proposal/, 'the writer sees what was decided');
  assert.ok(!s.told(s.begin('report')).goal!.includes('later-document'), 'only for a decision that comes from there'); delete s.project.attempts['report'];
  s.approve('plan', s.project.attempts['plan']!.sha!); assert.deepEqual([s.state('proposal'), s.state('checklist')], ['accepted', 'accepted']);
  runner.advance(s); await rest(); assert.equal(asked.length, 2); s.approve('budget', s.project.attempts['budget']!.sha!);
  assert.deepEqual(all(s), ['accepted', 'accepted', 'accepted', 'accepted']); assert.deepEqual(stale(s.project, 'plan'), []);
  const v = s.current('proposal')!; assert.deepEqual([v.n, v.from, v.fits], [1, { plan: 1, budget: 1 }, { plan: 2, budget: 2 }], 'what it was made from stays on record');
  assert.deepEqual(Store.open(s.folder).state('proposal'), 'accepted');
});

test('an approved document can be kept when something before it changed, but not when its instructions did', async () => {
  const s = project(), again = (id: string) => { s.asks.set(id, 'Shorter.'); const a = s.begin(id), text = `Second ${id}`; writeFileSync(join(s.attemptDir(a), s.step(id).file), text); s.update(a, { state: 'ready', sha: sha(text) }); s.approve(id, sha(text)); };
  again('plan'); assert.deepEqual(all(s), ['accepted', 'out-of-date', 'out-of-date', 'out-of-date']); assert.deepEqual(s.view().fitting, ['budget'], 'the first of them comes first');
  assert.throws(() => s.stillFits('checklist'), /cannot be kept/); s.stillFits('budget'); s.stillFits('proposal'); assert.deepEqual(all(s), ['accepted', 'accepted', 'accepted', 'accepted']);
  again('plan'); assert.equal(s.state('budget'), 'out-of-date', 'only for that version');
  s.stillFits('budget'); s.change([{ do: 'change', id: 'budget', set: { goal: 'Something else.' } }]); assert.throws(() => s.stillFits('budget'), /cannot be kept/);
});

test('another checker reads the approved text again, and nothing is written', async () => {
  const s = project(), before = s.read('report'); s.change([{ do: 'change', id: 'checklist', set: { checks: ['It is clear'], checker: codex } }]);
  const calls: string[] = [], agent = (name: string) => ({ async ask() { calls.push(name); return { checks: [{ id: 'check-1', pass: true, reason: `${name} found it clear.`, quote: '' }], unsupported: [] }; }, async work() { throw new Error('nothing is written'); } });
  const runner = new Runner({ claude: { async ask() { throw new Error('nothing is written'); } }, codex: agent('codex'), gemini: agent('gemini') } as unknown as Agents), check = async () => { await runner.start(s, 'checklist', true); if (s.project.attempts['checklist']) s.approve('checklist', s.project.attempts['checklist']!.sha!); };
  await check(); assert.equal(s.state('checklist'), 'accepted'); s.change([{ do: 'change', id: 'checklist', set: { checker: gemini } }]); assert.equal(s.state('checklist'), 'accepted', 'who checks is no instruction');
  await check(); assert.deepEqual(calls, ['codex', 'gemini']); assert.equal(s.versions('checklist').length, 1); assert.match(s.current('checklist')!.results.find((r) => r.check === 'It is clear')!.reason, /gemini/); assert.equal(s.read('report'), before);
});

test('checking again reads the draft, or the approved text, and refuses what has none', async () => {
  const s = project(), did: string[] = [], runner = new Runner({} as Agents); runner.retryReview = async (_s, id) => { did.push(`draft ${id}`); }; runner.start = async (_s, id, again) => { did.push(`approved ${id} ${again}`); };
  assert.throws(() => runner.checkAgain(s, 'plan'), /no text that a second agent could check/); s.change([{ do: 'change', id: 'plan', set: { checker: claude, worker: codex } }]);
  runner.checkAgain(s, 'plan'); s.asks.set('plan', 'Shorter.'); const a = s.begin('plan'); writeFileSync(join(s.attemptDir(a), s.step('plan').file), 'x'); s.update(a, { state: 'ready', sha: sha('x') }); runner.checkAgain(s, 'plan');
  assert.deepEqual(did, ['approved plan true', 'draft plan']);
});
