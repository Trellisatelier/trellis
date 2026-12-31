import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import type { Agents } from '../src/agents/agent.ts';
import { readJudgments } from '../src/engine/checks.ts';
import { grouped, inShort } from '../src/engine/choices.ts';
import { Store, sha } from '../src/engine/project.ts';
import { Runner } from '../src/engine/run.ts';
import { addSource, completeList } from '../src/engine/sources.ts';
import { reviewVerdict } from '../src/shared/plan.ts';
import { facts, readChoice, writeChoice } from '../src/shared/choice.ts';
import { compose, incomplete, parse, type Found } from '../src/shared/sources.ts';
import { make, step } from './make.ts';
import { web } from './web.ts';

const net = await web(); process.env.TRELLIS_WEB = net.at; after(() => net.close());
const old: Found = { key: 'stone2021', kind: 'paper', title: 'Buses and absence', authors: ['Eva Stone'], year: '2021', venue: 'Transport', doi: '10.1234/bus', url: '', copies: '', cited: '', from: 'OpenAlex', why: 'It fits.', text: 'Absence fell.' }, other: Found = { ...old, key: 'lee2019', title: 'Another paper', year: '2019', doi: '10.1234/unknown' };
const fresh = (more = {}) => make(join(mkdtempSync(join(tmpdir(), 'trellis-hand-')), 'P'), [], more);
/** A list that waits for the person. */
function listed(list: Found[]) {
  const s = fresh({ name: 'Sources', format: 'src', checks: [], checker: null }), a = s.begin('sources'), text = compose(['Searched'], list);
  writeFileSync(join(s.attemptDir(a), 'Sources.md'), text); s.update(a, { state: 'ready', sha: sha(text) }); return s;
}

test('a person adds a source by its DOI or a link, to a draft and to an approved list', async () => {
  const s = listed([other]), keys = (w: number | 'draft') => parse(w === 'draft' ? s.draft('sources') : s.read('sources', w)).list.map((f) => f.key);
  await addSource(s, 'sources', 'draft', 'https://dl.example/doi/pdf/10.1234/BUS?download=1'); const f = parse(s.draft('sources')).list[1]!;
  assert.deepEqual([f.key, f.title, f.authors, f.volume, f.issue, f.pages, f.from, f.why, f.text], ['stone2021', 'Buses and absence', ['Eva Stone', 'Raj Two'], '7', '2', '11-19', 'OpenAlex and Crossref, added by you', '', 'Absence fell.']);
  await assert.rejects(addSource(s, 'sources', 'draft', 'doi:10.1234/bus.'), /in the list already/);
  s.approve('sources', s.project.attempts.sources!.sha!); s.change([{ do: 'add', id: 'draft', set: step({ name: 'Draft', needs: ['sources'] }) }]); const a = s.begin('draft'); writeFileSync(join(s.attemptDir(a), 'Draft.md'), 'x'); s.update(a, { state: 'ready', sha: sha('x') }); s.approve('draft', sha('x'));
  await addSource(s, 'sources', 1, 'https://health.example/guide'); assert.deepEqual(keys(2), ['lee2019', 'stone2021', 'health']); assert.equal(s.current('sources')!.by, 'you'); assert.deepEqual([s.state('sources'), s.state('draft'), s.view().fitting], ['accepted', 'out-of-date', ['draft']], 'what was made from it is not lost');
  assert.equal(parse(Store.open(s.folder).read('sources')).list[2]!.title, 'Advice on start times & sleep');
  await assert.rejects(addSource(s, 'sources', 1, '10.1234/only'), /Open the current/, 'an older version stays as it is'); await assert.rejects(addSource(s, 'sources', 2, '10.1234/nowhere'), /No public record/); await assert.rejects(addSource(s, 'sources', 2, '10.1234/bad'), /retracted/); await assert.rejects(addSource(s, 'sources', 2, 'a paper about buses'), /Give a DOI/);
  await addSource(s, 'sources', 2, '10.1234/only').catch((e) => assert.match(e.message, /in the list already/)); assert.equal(s.versions('sources').length, 2, 'the same title and year is the same paper');
});

test('an earlier list gets its missing details, and nothing in it is replaced', async () => {
  const s = listed([{ ...old, title: 'BUSES and absence' }, other]); s.approve('sources', s.project.attempts.sources!.sha!); await completeList(s, 'sources', 1);
  const { head, list } = parse(s.read('sources')), f = list[0]!; assert.deepEqual([f.title, f.why, f.volume, f.pages, f.authors.length], ['BUSES and absence', 'It fits.', '7', '11-19', 2]); assert.deepEqual(list[1], other); assert.equal(head.at(-1), 'Details were completed for 1 of 2 papers.');
  await assert.rejects(completeList(s, 'sources', 2), /say no more/); assert.equal(s.versions('sources').length, 2);
  assert.deepEqual([old, { ...old, pages: '1-2' }, { ...old, doi: '10.48550/arXiv.2501.1' }, { ...old, originalId: 'x' }, { ...old, pages: '1', authors: Array(12).fill('A') }].map(incomplete), [true, false, false, false, true]);
});

test('a search that stopped while the agent was choosing goes on from its results', async () => {
  const s = fresh({ name: 'Sources', format: 'src', goal: 'Find studies.', checks: [], checker: null }), asked: string[] = []; let hang = true;
  const agent = { async ask(j: { prompt: string; schema: object; signal: AbortSignal }) { const k = JSON.stringify(j.schema); asked.push(k.includes('"papers"') ? 'words' : 'choice'); if (k.includes('"papers"')) return { papers: ['school start attendance'], web: [] }; if (hang) return new Promise((_, no) => j.signal.addEventListener('abort', () => no(j.signal.reason))); return { chosen: [{ id: 'source-1', why: 'It fits.' }], drop: [], missing: [] }; } };
  const runner = new Runner({ claude: agent } as unknown as Agents), until = async (f: () => boolean) => { for (let i = 0; i < 400 && !f(); i++) await new Promise((r) => setTimeout(r, 5)); assert.ok(f()); };
  const stop = async (n: number) => { await until(() => asked.length === n && asked.at(-1) === 'choice'); runner.stop(s, 'sources'); await until(() => s.state('sources') === 'stopped' || s.project.attempts.sources?.state === 'stopped'); await until(() => !runner.busy); };
  void runner.start(s, 'sources'); await stop(2); assert.deepEqual(s.view().kept, ['sources']); const web = net.asked.length;
  hang = false; await runner.start(s, 'sources'); assert.deepEqual(asked, ['words', 'choice', 'choice']); assert.equal(net.asked.length, web, 'nothing is looked up again'); assert.deepEqual(parse(s.draft('sources')).list.map((f) => f.key), ['muller2020']); assert.match(parse(s.draft('sources')).head.join('\n'), /Searched for papers: school start attendance/);
  await runner.start(s, 'sources'); assert.deepEqual(asked.slice(3), ['words', 'choice'], 'a finished search is made anew'); s.approve('sources', s.project.attempts.sources!.sha!);
  hang = true; runner.revise(s, 'sources', 'Add more about sleep.'); await stop(7); hang = false; await runner.start(s, 'sources'); assert.equal(asked.length, 8); assert.equal(s.project.attempts.sources!.once, 'Add more about sleep.'); assert.deepEqual(parse(s.draft('sources')).list.map((f) => f.key), ['muller2020', 'wei2018'], 'the request and the list before it are not forgotten');
  hang = true; void runner.start(s, 'sources'); await stop(10); s.change([{ do: 'change', id: 'sources', set: { goal: 'Find something else.' } }]); assert.deepEqual(s.view().kept, [], 'what to look for changed');
});

test('another idea can be taken after the approval, and what was made from the first one is out of date', () => {
  const s = fresh({ name: 'Way', format: 'pick', checks: [] }), c = { question: 'Which?', finding: 'f', options: ['In', 'Out'].map((name) => ({ name, what: 'x', good: 'y', risk: 'z' })), views: [{ who: 'M', pick: 'A', why: 'w' }] }, text = writeChoice(c), a = s.begin('way');
  writeFileSync(join(s.attemptDir(a), s.step('way').file), text); s.update(a, { state: 'ready', sha: sha(text) }); s.approve('way', sha(text), '', ['A', 'Only for one year.'], { name: 'Model X', provider: 'claude', why: 'w' });
  s.change([{ do: 'add', id: 'next', set: step({ name: 'Next', needs: ['way'] }) }]); const b = s.begin('next'); writeFileSync(join(s.attemptDir(b), 'Next.md'), 'x'); s.update(b, { state: 'ready', sha: sha('x') }); s.approve('next', sha('x'));
  assert.throws(() => s.repick('way', 1, 'C'), /Choose one/); s.repick('way', 1, 'B', 'In two years.'); const now = readChoice(s.read('way'))!; assert.deepEqual([now.chosen, now.chooser, now.added], ['B', undefined, 'In two years.'], 'it is the choice of the person now');
  assert.deepEqual([s.state('way'), s.state('next'), s.versions('way').length], ['accepted', 'out-of-date', 2]); assert.equal(readChoice(s.read('way', 1))!.chosen, 'A'); assert.equal(readFileSync(s.at(s.step('way')), 'utf8'), s.read('way')); assert.throws(() => s.repick('way', 1, 'A'), /Open the current/);
  s.restore('way', 1); assert.equal(readChoice(s.read('way'))!.chooser, 'Model X');
});

test('many ideas get a short comparison, which is a judgment and stays with its idea', () => {
  const o = ['a', 'b', 'c'].map((name) => ({ name, what: 'x', good: 'y', risk: 'z' })), short = ['A', 'B', 'C'].map((letter) => ({ letter, cost: `low | ${letter}`, time: '2 years', risk: 'wear', fit: 'good' })), groups = [{ letters: ['A', 'C'], common: 'c', differences: ['A', 'C'].map((letter) => ({ letter, only_here: 'q' })) }];
  const g = grouped(inShort(o, { short }), { groups }); assert.deepEqual(g.map((x) => [x.name, x.brief!.cost]), [['a', 'low | A'], ['c', 'low | C'], ['b', 'low | B']]);
  const c = { question: 'Which?', finding: 'f', options: g, views: [{ who: 'M', pick: 'A', why: 'w' }], short: 'Model X' }, text = writeChoice(c), back = readChoice(text)!; assert.equal(back.options[1]!.brief!.cost, 'low / C'); assert.equal(writeChoice(back), text); assert.deepEqual([back.short, back.views], ['Model X', c.views]); assert.doesNotMatch(facts(text), /2 years/, 'nobody has to find a source for it');
  assert.deepEqual(inShort(o, { short: short.slice(1) }), o, 'all of them or none'); assert.deepEqual(inShort(o, null), o);
});

test('a check that fails on an idea does not ask everyone to vote again', async () => {
  const s = fresh({ name: 'Ideas', format: 'ideas', checks: ['No idea assumes too much'] }), asked: string[] = [];
  const agent = (who: string) => ({ async ask(j: { schema: object }) { const k = JSON.stringify(j.schema), kind = ['ideas', 'choose', 'groups'].find((x) => k.includes(`"${x}"`)) ?? 'judge'; asked.push(kind); return kind === 'ideas' ? { question: 'Which?', finding: 'f', ideas: [1, 2, 3].map((n) => ({ name: `${who} ${n}`, what: 'x', good: 'y', risk: 'z' })) } : kind === 'choose' ? { choose: 'A', why: 'w' } : kind === 'groups' ? { groups: [], short: [] } : { unsupported: [], checks: [{ id: 'check-1', pass: false, reason: 'One does.', quote: '' }] }; } });
  await new Runner({ claude: agent('claude'), codex: agent('codex') } as unknown as Agents).start(s, 'ideas'); assert.deepEqual([asked.filter((x) => x === 'choose').length, asked.filter((x) => x === 'judge').length, s.state('ideas'), s.project.attempts.ideas!.tryNo], [2, 1, 'needs-you', 1]);
});

test('what the checker could not read is not given to the writer to correct', async () => {
  const at = (missing: string) => readJudgments(['x'], [{ id: 'check-1', pass: false, reason: 'r', quote: '', missing }], 'codex', 'd', true, ['Data.md'])[0]!; assert.deepEqual([at('Data.md breaks off').unseen, reviewVerdict(at('Data.md breaks off')), at('').unseen, at('a total').unseen], [true, 'missing', undefined, undefined]);
  let wrote = 0, answer = (): object => ({ id: 'check-1', pass: false, reason: 'It breaks off.', quote: '', missing: 'Question.md' }); const s = fresh();
  const runner = new Runner({ claude: { ask: async () => (wrote++, { document: 'It rose.', remarks: '' }) }, codex: { ask: async () => ({ unsupported: [], checks: [answer()] }) } } as unknown as Agents);
  await runner.start(s, 'report'); assert.deepEqual([wrote, s.state('report')], [1, 'needs-you'], 'the writer is not asked again'); assert.match(s.project.attempts.report!.results.at(-1)!.reason, /could not read all of Question\.md/); assert.match(s.project.events.at(-1)!.what, /needs your decision/);
  answer = () => ({ id: 'check-1', pass: false, reason: 'It goes too far.', quote: '', missing: '' }); await runner.start(s, 'report'); assert.equal(wrote, 3, 'a real fault is still corrected');
});
