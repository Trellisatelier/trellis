// Items you provide, choices, counted limits, locking, trying new checks, and ready-made plans.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Agents } from '../src/agents/agent.ts';
import { checkLength, checkNumbers, checkParts, checkPrivate, expand } from '../src/engine/checks.ts';
import { grouped } from '../src/engine/choices.ts';
import { Plain, Store } from '../src/engine/project.ts';
import { Runner } from '../src/engine/run.ts';
import { library } from '../src/engine/skills.ts';
import { hardwareIn, propose } from '../src/engine/template.ts';
import { directions, readChoice, writeChoice } from '../src/shared/choice.ts';
import { changes, diff } from '../src/shared/diff.ts';
import { isSmall, keyStep, atMost, counted, limitIn, limitOf, need, notices, PROPOSED, QUOTES, REVIEWED, thirdOf, verdict } from '../src/shared/plan.ts';
import { TEMPLATES } from '../src/shared/templates.ts';
import type { AgentInfo, Change } from '../src/shared/types.ts';
import { claude, codex, make, step } from './make.ts';

const fresh = () => join(mkdtempSync(join(tmpdir(), 'trellis-kinds-')), 'P'), add = (id: string, more: Parameters<typeof step>[0]): Change => ({ do: 'add', id, set: step({ name: id, ...more }) });
const options = { question: 'Which?', finding: 'Two differ.', options: [{ name: 'Out', what: 'x', good: 'fair', risk: 'small' }, { name: 'In', what: 'y', good: 'large', risk: 'unfair' }], recommend: 'A', why: 'Fair.' };
function run(judge: (prompt: string) => boolean = () => true, text = 'One two three four five.') {
  let wrote = 0; const same = { info: async () => { throw new Error('unused'); }, limits: async () => true };
  const ask = async (j: { prompt: string; schema: object }) => { const s = JSON.stringify(j.schema); return s.includes('"recommend"') ? options : s.includes('"choose"') ? { choose: 'B', why: 'Larger.' } : { unsupported: [], checks: [...j.prompt.matchAll(/^(check-\d+): (.*)$/gm)].map((m) => ({ id: m[1]!, pass: judge(m[2]!), reason: 'r', quote: '' })) }; };
  const agents = { claude: { ...same, ask, async work(j: { folder: string; prompt: string }) { wrote++; writeFileSync(join(j.folder, /to the file "(.*?)"/.exec(j.prompt)![1]!), text); } }, codex: { ...same, ask } } as unknown as Agents, runner = new Runner(agents);
  return { runner, agents, wrote: () => wrote, idle: async () => { while (runner.busy) await new Promise((r) => setTimeout(r, 5)); } };
}

test('an item you provide is asked for when the work gets there, and what waits for it then starts', async () => {
  const s = make(fresh()), t = run(); s.change([add('notes', { format: 'you', needs: ['report'], goal: 'Add your notes.' }), add('themes', { needs: ['notes'] })]);
  assert.equal(s.state('notes'), 'waiting'); t.runner.go(s); await t.idle(); s.approve('report', s.project.attempts.report!.sha!); t.runner.advance(s);
  assert.equal(s.state('notes'), 'your-turn'); assert.equal(need(s.view()), 'Your turn'); assert.throws(() => s.begin('notes'), /No agent/);
  s.give('notes', { file: '/x/My Data.CSV', data: Buffer.from('a,b\n1,2\n') }); t.runner.advance(s); await t.idle();
  assert.equal(s.step('notes').file, 'notes.csv'); assert.ok(existsSync(join(s.folder, 'data/notes.csv'))); assert.equal(s.state('themes'), 'needs-you'); assert.throws(() => s.give('notes', { file: 'b.md', data: Buffer.from('x') }), /Nothing is needed/);
  assert.equal(Store.open(s.folder).state('notes'), 'accepted'); assert.throws(() => s.change([{ do: 'change', id: 'question', set: { goal: 'x' } }]), /You provide Question/);
});

test('a choice shows what both agents would do, and only you make it', async () => {
  const s = make(fresh()), t = run(); s.change([add('way', { format: 'pick' }), add('next', { needs: ['way'] })]); assert.throws(() => s.change([{ do: 'change', id: 'way', set: { auto: true } }]), /only you can make it/);
  await t.runner.start(s, 'way'); const sha = s.project.attempts.way!.sha!, c = readChoice(s.draft('way'))!;
  assert.deepEqual(c.views, [{ who: 'Claude Test 1', pick: 'A', why: 'Fair.' }, { who: 'Codex Test 1', pick: 'B', why: 'Larger.' }]); assert.equal(need(s.view()), 'Your decision');
  assert.throws(() => s.approve('way', sha), /Choose one of the options/); assert.throws(() => s.approve('way', sha, '', ['D']), /Choose one/);
  s.approve('way', sha, '', ['B']); assert.match(readFileSync(join(s.folder, 'steps/way.md'), 'utf8'), /\*\*You chose B\. In\*\*/); assert.equal(readChoice(s.read('way'))!.chosen, 'B'); assert.equal(s.state('way'), 'accepted');
  assert.deepEqual(readChoice(writeChoice({ ...c, chosen: 'A' })), { ...c, chosen: 'A' }); { const more = { ...c, chosen: 'A', added: 'Take over the plan of B, with 2 rooms.' }, text = writeChoice(more); assert.match(text, /You chose A\.[^\n]*\n\n\*\*This counts as well:\*\* Take over/); assert.deepEqual(readChoice(text), more); } assert.equal(readChoice('# Just a text\n\nHello.'), null);
});

test('in a brainstorm two models propose ideas apart from each other, and you choose one of them', async () => {
  const s = make(fresh()), asked: { who: string; prompt: string }[] = [], bad = { on: false }; s.change([add('ideas', { format: 'ideas' }), add('next', { needs: ['ideas'] })]); assert.throws(() => s.change([{ do: 'change', id: 'ideas', set: { auto: true } }]), /only you can make it/);
  const agent = (who: string) => ({ info: async () => { throw new Error('unused'); }, limits: async () => true, ask: async (j: { prompt: string; schema: object }) => { const k = JSON.stringify(j.schema); asked.push({ who, prompt: j.prompt });
    return k.includes('"ideas"') ? { question: `Which, says ${who}?`, finding: 'Little is known.', ideas: bad.on && who === 'codex' ? [] : [1, 2, 3, 4].map((n) => ({ name: `${who} ${n}`, what: 'x', good: 'y', risk: 'z' })) } : k.includes('"choose"') ? { choose: who === 'claude' ? 'F' : 'H', why: 'Best.' } : { unsupported: [], checks: [...j.prompt.matchAll(/^(check-\d+): /gm)].map((m) => ({ id: m[1]!, pass: true, reason: 'r', quote: '' })) }; } });
  const runner = new Runner({ claude: agent('claude'), codex: agent('codex') } as unknown as Agents); await runner.start(s, 'ideas'); const c = readChoice(s.draft('ideas'))!;
  assert.deepEqual(c.options.map((o) => [o.name, o.by]), [1, 2, 3].flatMap((n) => [[`claude ${n}`, 'Claude Test 1'], [`codex ${n}`, 'Codex Test 1']])); assert.deepEqual(c.views, [{ who: 'Claude Test 1', pick: 'F', why: 'Best.' }], 'H is none of the six');
  assert.ok(asked.filter((a) => a.prompt.includes('This step is a brainstorm')).every((a) => !/claude 1|codex 1/.test(a.prompt)), 'neither sees the other'); assert.ok(asked.filter((a) => a.prompt.startsWith('A person has to decide')).every((a) => a.prompt.includes('codex 3') && !a.prompt.includes('Codex Test 1')), 'nor who proposed what');
  const sha = s.project.attempts.ideas!.sha!; for (const no of ['G', '', 'AB']) assert.throws(() => s.approve('ideas', sha, '', [no]), /Choose one/); s.approve('ideas', sha, '', ['F']); assert.match(readFileSync(join(s.folder, 'steps/ideas.md'), 'utf8'), /\*\*You chose F\. codex 3\*\*/); assert.deepEqual(readChoice(s.read('ideas')), { ...c, chosen: 'F' });
  s.change([{ do: 'change', id: 'ideas', set: { third: { provider: 'codex', model: 'gpt-test-2', name: 'Codex Test 2', effort: 'low' } } }]); assert.equal(s.state('ideas'), 'accepted', 'who works on it does not change the result'); assert.throws(() => s.change([{ do: 'change', id: 'ideas', set: { third: codex } }]), /already proposes ideas/);
  await runner.start(s, 'ideas'); const three = readChoice(s.draft('ideas'))!; assert.equal(three.options.length, 9); assert.deepEqual(three.options.slice(0, 3).map((o) => o.by), ['Claude Test 1', 'Codex Test 1', 'Codex Test 2']); assert.equal(three.views.length, 3); s.approve('ideas', s.project.attempts.ideas!.sha!, '', ['I']); assert.equal(readChoice(s.read('ideas'))!.chosen, 'I');
});

test('ideas that are much alike stand together, and none is merged, lost or renamed', () => {
  const o = ['a', 'b', 'c', 'd'].map((name, i) => ({ name, what: 'x', good: 'y', risk: 'z', by: `Model ${i}` })), d = (...x: string[]) => x.map((l) => ({ letter: l, only_here: `only ${l}` }));
  const g = grouped(o, { groups: [{ letters: ['D', 'A'], common: 'Same data', differences: d('A', 'D') }] }); assert.deepEqual(g.map((x) => [x.name, x.by, x.like, x.special]), [['a', 'Model 0', ['B'], 'only A'], ['d', 'Model 3', ['A'], 'only D'], ['b', 'Model 1', undefined, undefined], ['c', 'Model 2', undefined, undefined]]);
  for (const bad of [null, {}, { groups: [{ letters: ['A', 'B'], common: 'c', differences: d('A') }] }, { groups: [{ letters: ['A', 'Z', 'A'], common: 'c', differences: d('A') }] }]) assert.deepEqual(grouped(o, bad), o, 'without what is special, they are not grouped'); assert.equal(grouped(o, { groups: [{ letters: ['A', 'B'], common: 'c', differences: d('A', 'B') }, { letters: ['B', 'C'], common: 'c', differences: d('B', 'C') }] }).filter((x) => x.like).length, 2, 'each is in one group at most');
  const c = { question: 'Which?', finding: 'f', options: g, views: [{ who: 'M', pick: 'A', why: 'w' }] }; assert.deepEqual(readChoice(writeChoice(c)), c); assert.equal(directions(c), 3);
});

test('what a model would choose is saved as its vote, and the rest of the document is still checked for sources', async () => {
  const s = make(fresh()), t = run(() => true), seen: string[] = []; s.change([add('way', { format: 'pick', checks: ['It is fair'] })]);
  const b = t.agents.codex!, was = b.ask.bind(b); b.ask = async (j) => { const r = await was(j) as object; if (!JSON.stringify(j.schema).includes('"unsupported"')) return r; seen.push(j.prompt); return { ...r, unsupported: ['Two differ.', 'Larger.'] }; };
  await t.runner.start(s, 'way'); const w = s.project.attempts.way!; assert.deepEqual(w.votes!.map((v) => [v.model, v.pick, v.why]), [['claude-test-1', 'A', 'Fair.'], ['gpt-test-1', 'B', 'Larger.']]);
  assert.ok(!seen[0]!.includes('What each agent would choose')); assert.deepEqual(w.unsupported, ['Two differ.']); assert.deepEqual([w.given!.name, w.given!.files], ['Codex Test 1', ['Question.md']]);
  assert.ok(w.doing!.every((d) => d.end === 'done')); const said = s.project.events.map((e) => e.what); for (const x of ['Claude Test 1 is working out the options of way', 'Codex Test 1 is choosing among the options of way', 'Codex Test 1 is judging 1 check of way']) assert.ok(said.includes(x), `${x}: ${said.join('; ')}`);
  s.approve('way', w.sha!, '', ['A']); assert.equal(s.current('way')!.votes!.length, 2); assert.equal(s.current('way')!.given!.name, 'Codex Test 1');
});

test('one model that fails, or gives too few ideas, costs nothing that the others gave', async () => {
  const s = make(fresh()); let claudes = 0, codexes = 0, first = 0; const how: { codex: () => number } = { codex: () => { throw new Plain('Codex refused the request.'); } }, prompts: string[] = [];
  s.change([add('ideas', { format: 'ideas' })]); const idea = (who: string, n: number) => ({ name: `${who} ${n}`, what: 'x', good: 'y', risk: 'z' }), judge = (j: { prompt: string }) => ({ unsupported: [], checks: [...j.prompt.matchAll(/^(check-\d+): /gm)].map((m) => ({ id: m[1]!, pass: true, reason: 'r', quote: '' })) }), same = { info: async () => { throw new Error('unused'); }, limits: async () => true };
  const agents = { claude: { ...same, ask: async (j: { schema: object; prompt: string }) => { const k = JSON.stringify(j.schema); if (!k.includes('"ideas"')) return k.includes('"choose"') ? { choose: 'A', why: 'w' } : judge(j); claudes++; return { question: 'Which?', finding: 'f', ideas: [1, 2, 3].map((n) => idea('claude', n)) }; } },
    codex: { ...same, ask: async (j: { schema: object; prompt: string }) => { const k = JSON.stringify(j.schema); if (!k.includes('"ideas"')) return k.includes('"choose"') ? { choose: 'A', why: 'w' } : judge(j); codexes++; prompts.push(j.prompt); const n = how.codex(); return { question: 'Which?', finding: 'f', ideas: Array.from({ length: n }, () => idea('codex', ++first)) }; } } } as unknown as Agents, runner = new Runner(agents), a = () => s.project.attempts.ideas!;
  await runner.start(s, 'ideas'); assert.equal(a().state, 'failed'); assert.deepEqual([claudes, codexes], [1, 2], 'only the one that failed is asked again'); assert.deepEqual(a().replies!.map((r) => [r.choice.name, r.asked, r.ideas.length, r.state]), [['Claude Test 1', 3, 3, 'here'], ['Codex Test 1', 3, 0, 'failed']]); assert.match(a().note, /Codex Test 1 gave none of 3 ideas\. What came in is saved/); assert.equal(a().replies![1]!.problem, 'Codex refused the request.');
  // also after the app was closed: the saved answers count, and only the other model is asked
  const t = Store.open(s.folder); how.codex = () => 1; const again = new Runner(agents); await again.start(t, 'ideas'); const b = () => t.project.attempts.ideas!; assert.deepEqual([claudes, codexes], [1, 4]); assert.equal(b().state, 'failed'); assert.match(b().note, /gave 2 of 3 ideas/); assert.match(prompts.at(-1)!, /proposed these already:\n- codex 1: x\nGive only 2 more/); assert.match(prompts.at(-1)!, /ideas: exactly 2\./);
  // the person goes on with what is there, and the check says how many that were
  again.enough(t, 'ideas'); while (again.busy) await new Promise((r) => setTimeout(r, 5)); assert.deepEqual([claudes, codexes], [1, 4], 'nobody is asked again'); assert.equal(b().state, 'ready'); assert.equal(readChoice(t.draft('ideas'))!.options.length, 5); const c = b().results.find((r) => r.check === PROPOSED)!; assert.deepEqual([c.seen, verdict(c)], [{ compared: 5, of: 6 }, 'partly']); assert.match(c.reason, /Claude Test 1 3 of 3, Codex Test 1 2 of 3\..* You went on with fewer/);
  t.approve('ideas', b().sha!, '', ['A']); assert.match(notices(t.project).map((x) => x.says).join(), /partially verified, 5 of 6/); assert.throws(() => again.enough(t, 'ideas'), /not enough ideas/);
});

test('every try is kept with its checks and what was said about it, and can be compared with what took its place', async () => {
  const s = make(fresh()); let n = 0; const same = { info: async () => { throw new Error('unused'); }, limits: async () => true }, ask = async (j: { prompt: string }) => ({ unsupported: [], checks: [...j.prompt.matchAll(/^(check-\d+): /gm)].map((m) => ({ id: m[1]!, pass: n !== 1, reason: n === 1 ? 'It goes too far.' : 'r', quote: '' })) });
  const runner = new Runner({ claude: { ...same, ask, async work(j: { folder: string }) { n++; writeFileSync(join(j.folder, 'Report.md'), `Same line.\nDraft ${n}.\n`); } }, codex: { ...same, ask } } as unknown as Agents);
  await runner.start(s, 'report'); assert.equal(s.project.attempts.report!.tryNo, 2); assert.deepEqual(s.project.tries!.report!.map((t) => [t.why, t.no, t.to, t.results.find((r) => !r.pass)?.reason]), [['corrected', 1, 1, 'It goes too far.']]);
  assert.deepEqual(s.tried('report', 0), { before: 'Same line.\nDraft 1.\n', after: 'Same line.\nDraft 2.\n', by: 'the draft that waits for you' });
  s.discard('report', 'Too short.'); await runner.start(s, 'report'); s.approve('report', s.project.attempts.report!.sha!);
  const t = Store.open(s.folder); assert.deepEqual(t.project.tries!.report!.map((x) => [x.why, x.said]), [['corrected', undefined], ['set-aside', 'Too short.']]); assert.equal(t.tried('report', 0).after, 'Same line.\nDraft 2.\n'); assert.deepEqual(t.tried('report', 1), { before: 'Same line.\nDraft 2.\n', after: 'Same line.\nDraft 3.\n', by: 'version 1' });
  assert.deepEqual(changes(diff('a\nb\nc\nd\ne', 'a\nb\nX\nd\ne')).map((l) => l && `${l.is} ${l.text}`), [null, 'same b', 'gone c', 'new X', 'same d', null]);
  const x = t.project.tries!.report![0]!; writeFileSync(join(t.folder, `.trellis/tries/report/${x.attempt}-1.md`), 'other'); assert.throws(() => t.tried('report', 0), /changed in the folder/);
});

test('what the person accepted anyway is settled, and what an AI accepted or nobody could verify is counted beside the finished steps', async () => {
  const s = make(fresh()), t = run(() => false); await t.runner.start(s, 'report'); s.approve('report', s.project.attempts.report!.sha!, 'It is only a pilot.');
  assert.deepEqual(notices(s.project), []); assert.equal(s.current('report')!.override, 'It is only a pilot.'); s.current('report')!.decided = { name: 'Codex Test 1', provider: 'codex', why: 'It is only a pilot.' };
  assert.deepEqual(notices(s.project).map(({ step, n, kind, says, why }) => ({ step, n, kind, says, why })), [{ step: 'report', n: 1, kind: 'exception', says: 'Did not pass: No claim goes further than the data.', why: 'It is only a pilot.' }]); assert.equal(counted(notices(s.project)), '1 exception'); assert.equal(s.current('report')!.results.some((r) => !r.pass), true, 'accepting it does not turn the check into a pass');
  const v = s.current('report')!; v.unsupported = ['a', 'b']; assert.equal(counted(notices(s.project)), '1 exception and 1 warning'); assert.equal(counted([]), '');
});

test('hardware named in the question is carried into the plan, and what is not known stays open', () => {
  assert.equal(hardwareIn('Does sleep help memory? We run everything on two A100 GPUs of the Dune cluster, with Slurm. Use small models.'), 'We run everything on two A100 GPUs of the Dune cluster, with Slurm.');
  for (const q of ['Does cloud cover change school attendance?', 'How do remote work and commuting relate?', 'Are clusters of galaxies older?', 'Which node of the network matters?', 'Did attendance change?']) assert.equal(hardwareIn(q), '', q); assert.match(hardwareIn('Compare them. I have access to a server at work.'), /server at work/);
  const infos = [{ provider: 'claude', ok: true, note: '', models: [{ id: 'claude-test-1', name: 'Claude Test 1', efforts: ['low'], effort: 'low' }] }, { provider: 'codex', ok: true, note: '', models: [{ id: 'gpt-test-1', name: 'Codex Test 1', efforts: ['low'], effort: 'low' }] }] as unknown as AgentInfo[], plan = (question: string) => { const s = Store.create({ folder: fresh(), name: 'P', question, files: [], coordinator: claude }); propose(s, 'paper', infos); s.decide(s.project.chat.at(-1)!.id, true); return Store.open(s.folder); };
  const s = plan('Is it faster? Run it on node07 over ssh, which has an H100.'), hw = s.project.steps.find((x) => x.name === 'Hardware')!; assert.match(hw.starts!, /“Run it on node07 over ssh, which has an H100\.”[\s\S]*not for this Mac/); assert.match(hw.starts!, /Memory: not known yet/); assert.doesNotMatch(hw.starts!, /There is no other hardware/); assert.match(plan('Did attendance change?').project.steps.find((x) => x.name === 'Hardware')!.starts!, /There is no other hardware/);
});

test('the third model is of another company if there is one, and never one that is used already', () => {
  const info = (provider: string, ...ids: string[]) => ({ provider, ok: true, note: '', models: ids.map((id) => ({ id, name: id, efforts: ['low'], effort: 'low' })) }) as unknown as AgentInfo, two = [info('claude', 'claude-test-1', 'claude-test-2'), info('codex', 'gpt-test-1')];
  assert.equal(thirdOf(two, claude, codex)?.model, 'claude-test-2'); assert.equal(thirdOf([...two, info('gemini', 'gemini-3')], claude, codex)?.model, 'gemini-3'); assert.equal(thirdOf([info('claude', 'claude-test-1'), info('codex', 'gpt-test-1')], claude, codex), null); assert.equal(thirdOf(two, claude, codex, codex)?.model, 'claude-test-2'); assert.equal(thirdOf(two, claude, codex, { ...claude, model: 'kept' })?.model, 'kept');
});

test('a program counts words and pages', async () => {
  assert.deepEqual(checkLength("It's 1,000 words, or so.", { of: 'words', most: 5 }, false), { check: 'At most 5 words', by: 'program', pass: true, reason: 'It has 5 words.' });
  assert.equal(checkLength('\\begin{document}\\section{One two}\nThree \\emph{four}. % not this\n\\end{document}', { of: 'words', most: 4 }, true).reason, 'It has 4 words.'); assert.equal(checkLength('', { of: 'pages', most: 1 }, true, ['a', 'b']).pass, false); assert.equal(atMost({ of: 'pages', most: 1 }), 'At most 1 page');
  const s = make(fresh(), [], { limit: { of: 'words', most: 3 } }), t = run(); await t.runner.start(s, 'report'); assert.equal(t.wrote(), 2); assert.ok(s.project.attempts.report!.results.some((r) => r.check === 'At most 3 words' && !r.pass));
});

test('a limit that is only said in words is counted too', () => {
  const says = (t: string, kind: 'md' | 'tex' | 'deck' = 'tex', name = 'Paper') => { const l = limitIn(t, kind, name)?.limit; return l && `${l.most} ${l.of}${l.bare ? ' bare' : ''}`; };
  assert.deepEqual(['Write a note of at most one page that proposes a test.', 'A one-page summary', 'Fit it on a single page.', 'Write a paper. Write a note of at most one page for the editor.', 'Write a summary table of one page'].map((t) => says(t)), ['1 pages', '1 pages', '1 pages', undefined, undefined]);
  for (const [t, want] of [['Write a two-page paper.', '2 pages'], ['Keep it to 2 pages, excluding references.', '2 pages bare'], ['At most three pages', '3 pages'], ['no more than 1,500 words', '1500 words'], ['Make it 4 pages long', '4 pages'], ['Shorten it to two pages and make the abstract 150 words', '2 pages'], ['fewer than 5 pages', '4 pages'],
    ['Write about two pages.', undefined], ['at least 2 pages', undefined], ['more than 3 pages', undefined], ['Cut the introduction to one page', undefined], ['See page 3 of the call', undefined], ['It has a one-page appendix', undefined], ['Compare ten schools', undefined]] as const) assert.equal(says(t), want, t);
  assert.equal(says('Make ten slides for the board', 'deck'), '10 pages'); assert.equal(says('A 12-slide deck', 'deck'), '12 pages'); assert.equal(says('A two-page paper', 'deck'), undefined); assert.equal(says('A two-page paper', 'md'), undefined); assert.equal(says('Summarize it on one page', 'tex', 'Summary'), '1 pages');
  const s = make(fresh(), [], { name: 'Paper', format: 'tex' }), p = () => s.project.steps.at(-1)!, of = (w: string[] = [], q = '') => { const l = limitOf(p(), s.project.steps, w, q); return l && `${l.most}${l.bare ? ' bare' : ''}`; };
  assert.equal(of(), undefined); assert.equal(of([], 'Did it help? Write a two-page paper.'), '2'); assert.equal(of(['Use 3 pages at most', 'Say more about buses'], 'A two-page paper'), '3', 'what was asked last counts'); s.change([{ do: 'change', id: p().id, set: { limit: { of: 'pages', most: 5 } } }]); assert.equal(of([], 'A two-page paper'), '5');
  s.change([{ do: 'add', id: 'memo', set: step({ name: 'Memo', format: 'tex', needs: ['question'] }) }]); assert.equal(limitOf(p(), s.project.steps, [], 'A two-page paper'), undefined, 'nobody said which document is meant'); assert.equal(limitOf(p(), s.project.steps, [], 'A two-page memo')?.most, 2);
});

test('pages are counted on the finished PDF, and it is said whether references are among them', () => {
  const tex = '\\begin{document}x\\begin{thebibliography}{9}\\end{thebibliography}\\end{document}', text = 'Attendance rose in all of the schools that moved their start, and it stayed the same elsewhere, as the first table shows.', two = { of: 'pages' as const, most: 2 }, long = checkLength(tex, two, true, [text, text, 'References\n[1] A. Smith']);
  assert.equal(long.pass, false); assert.equal(long.check, 'At most 2 pages'); assert.equal(long.reason, 'It has 3 pages. The references begin on page 3 and are counted. That is 1 page too many.');
  const bare = checkLength(tex, { ...two, bare: true }, true, [text, text, '3\nReferences\n[1] A. Smith']); assert.ok(bare.pass); assert.equal(bare.check, 'At most 2 pages, not counting the references'); assert.match(bare.reason, /without them it has 2 pages/); assert.equal(checkLength(tex, { ...two, bare: true }, true, [text, text, `${text}\nReferences\n[1] A. Smith`]).pass, false);
  assert.equal(checkLength(tex, two, true, []).pass, false);
});

test('what only sets the look is not read as a number, and what a reader sees is', () => {
  const doc = (s: string) => `\\documentclass{beamer}\\newcommand{\\gain}{7.7}\\newcommand{\\gap}{0.3em}\\begin{document}\\begin{frame}{Results}\\renewcommand{\\arraystretch}{1.4}\\setlength{\\tabcolsep}{4.5pt}\\begin{tabular}{p{0.45\\textwidth}r}Rise & 1.6\\\\[0.35em] \\end{tabular}${s}\\end{frame}\\end{document}`, src = [{ file: 'a.md', text: 'It rose by 1.6 points.' }], r = (s: string) => checkNumbers(doc(s), src, true);
  assert.deepEqual([r('').pass, r('').seen], [true, { compared: 1, of: 1 }]); assert.match(r('It rose by 9.9 points.').reason, /^9\.9 is not among/); assert.match(r('It rose by \\gain{} points.').reason, /^7\.7 is not among/, 'a number behind a name is still read');
  for (const s of ['\\scalebox{0.85}{9.9}', '\\href{https://x.org/3.3}{9.9}', '\\textcolor{red!55.5}{9.9}', '\\multicolumn{2}{c}{9.9}', '\\end{frame}\\begin{frame}{A rise of 9.9}', '\\begin{block}{9.9}x\\end{block}', '\\only<2>{9.9}']) assert.match(r(s).reason, /^9\.9 is not among/, s);
  assert.equal(expand('\\def\\a{one}\\newcommand{\\b}[1]{#1}\\a{} \\b{two} % \\a').trim(), 'one two', 'simple single-argument macros display their visible argument');
});

test('words of the checker are found in a document, and its own words are not', () => {
  const said = 'The document claims a rise in every school although two of the ten schools are missing from the table.', first = 'It rose in every school.', check = (doc: string) => checkPrivate(doc, [said], first, [{ file: 'a.md', text: 'We read the previous draft of this report.' }]);
  assert.ok(check('It rose in the eight schools of the table.').pass); assert.equal(check(`It rose. Note that ${said.toLowerCase()}`).pass, false); assert.equal(check('It rose. This was removed, as the reviewer noted.').pass, false); assert.equal(check('It rose. The reviewer noted a gap.').pass, false); assert.ok(check('We read the previous draft of this report.').pass);
});

test('new checks are tried on the approved version first, and what uses it stays as it is', async () => {
  const s = make(fresh()), good = run(), bad = run((c) => !c.includes('short')); s.change([add('letter', { needs: ['report'] })]);
  for (const id of ['report', 'letter']) { await good.runner.start(s, id); s.approve(id, s.project.attempts[id]!.sha!); }
  s.change([{ do: 'change', id: 'report', set: { checks: ['It is clear'] } }]); assert.equal(s.state('report'), 'out-of-date'); assert.deepEqual(s.view().tryable, ['report']);
  await good.runner.start(s, 'report', true); assert.equal(good.wrote(), 2, 'nothing was written again'); assert.equal(s.state('report'), 'accepted'); assert.equal(s.state('letter'), 'accepted'); assert.equal(s.versions('report').length, 1);
  s.change([{ do: 'change', id: 'report', set: { checks: ['It is short'] } }]); await bad.runner.start(s, 'report', true); assert.equal(s.state('report'), 'needs-you'); s.approve('report', s.project.attempts.report!.sha!, 'Long is fine'); assert.equal(s.current('report')!.override, 'Long is fine'); assert.equal(s.state('letter'), 'accepted');
  s.change([{ do: 'change', id: 'report', set: { goal: 'Another goal.' } }]); assert.deepEqual(s.view().tryable, []); assert.throws(() => s.begin('report', true), /Do the step again/);
  writeFileSync(join(s.folder, 'steps/Report.md'), 'My own words.'); s.useMine('report'); assert.deepEqual(s.view().tryable, []); // the goal is another one now
  writeFileSync(join(s.folder, 'steps/letter.md'), 'My letter.'); s.useMine('letter'); assert.equal(s.current('letter')!.by, 'you');
});

test('an approved and locked step changes only after you unlock it with a reason', async () => {
  const s = make(fresh(), [], { lock: true }), t = run(); await t.runner.start(s, 'report'); s.approve('report', s.project.attempts.report!.sha!);
  for (const f of [() => s.begin('report'), () => s.change([{ do: 'change', id: 'report', set: { goal: 'x' } }]), () => s.change([{ do: 'remove', id: 'report' }]), () => s.change([{ do: 'change', id: 'report', set: { lock: false } }])]) assert.throws(f, /is locked/);
  assert.throws(() => s.unlock('report', ' '), Plain); s.unlock('report', 'The data changed'); s.begin('report'); assert.match(s.project.events.map((e) => e.what).join('\n'), /You unlocked Report: The data changed/);
});

test('every ready-made plan works, with files and without', () => {
  const agents = [claude, codex].map((c) => ({ provider: c.provider, ok: true, note: '', models: [{ id: c.model, name: c.name, efforts: ['low'], effort: 'low' }] })) as unknown as AgentInfo[], skills = new Set(library().map((k) => k.id));
  for (const t of TEMPLATES) for (const file of [false, true]) {
    for (const x of t.steps) assert.ok(!x.skill || skills.has(x.skill), `${t.id}: ${x.skill}`);
    const folder = fresh(), csv = join(mkdtempSync(join(tmpdir(), 'trellis-csv-')), 'd.csv'); writeFileSync(csv, 'a\n1\n');
    const s = Store.create({ folder, name: 'Why', question: 'Why?', files: file ? [csv] : [], coordinator: claude }); propose(s, t.id, agents); assert.equal(s.project.steps.length, file ? 2 : 1, 'nothing changes before your click');
    s.decide(s.project.chat[0]!.id, true); assert.equal(s.project.steps.length, (file ? 2 : 1) + t.steps.filter((x) => !(file && x.unlessFiles)).length, t.id);
    const made = s.project.steps.filter((x) => x.kind === 'agent'); assert.ok(made.every((x) => x.needs.length && x.worker!.provider !== x.checker?.provider));
    assert.deepEqual(made.filter((x) => x.checker).map((x) => x.name), t.id === 'paper' ? ['Brainstorm', 'Code'] : ['Direction'], 'a second agent only where a program is written, or ideas are wanted');
    const brainstorm = made.find((x) => x.name === (t.id === 'paper' ? 'Brainstorm' : 'Direction'))!;
    assert.ok(brainstorm.ideas && brainstorm.picks && !brainstorm.auto);
    assert.ok(!brainstorm.third, 'two available models suffice');
    if (t.id === 'grant') {
      assert.deepEqual(brainstorm.needs, ['question', 'team-and-budget', 'requirements', ...(file ? ['d'] : [])]);
      for (const name of ['Outline', 'Draft']) assert.ok(made.find((x) => x.name === name)!.needs.includes(brainstorm.id));
      const needs = (name: string) => made.find((x) => x.name === name)!.needs;
      assert.ok(needs('Work plan').includes('evidence-of-need'));
      assert.match(s.step('team-and-budget').starts!, /not decided yet/); for (const name of ['Outline', 'Work plan', 'Budget justification', 'Proposal']) assert.ok(needs(name).includes('team-and-budget'), name); assert.ok(!needs('Panel review').includes('team-and-budget'), 'reviewers see only what a panel would');
      for (const id of ['question', 'evidence-of-need', 'proposal', 'summary']) assert.ok(needs('Submission checklist').includes(id));
    }
    assert.deepEqual(made.filter((x) => x.reviews).map((x) => x.reviewers!.map((c) => c.provider)), [['claude', 'codex']], 'and several models review the paper or proposal');
  }
});

test('workflow documents keep their inputs and required sections when an attachment shares a step name', () => {
  const agents = [claude, codex].map((c) => ({ provider: c.provider, ok: true, note: '', models: [{ id: c.model, name: c.name, efforts: ['low'], effort: 'low' }] })) as unknown as AgentInfo[];
  for (const [template, attachment, result] of [['paper', 'Results.csv', 'Results 2'], ['grant', 'Proposal.md', 'Proposal 2']] as const) {
    const folder = fresh(), file = join(folder, '..', attachment);
    writeFileSync(file, template === 'paper' ? 'attendance\n92\n' : 'Call for proposals');
    const s = Store.create({ folder, name: 'Study', question: 'What changed?', files: [file], coordinator: claude });
    propose(s, template, agents);
    s.decide(s.project.chat[0]!.id, true);
    const steps = Store.open(folder).project.steps;
    const byName = (name: string) => steps.find((x) => x.name === name)!;
    assert.equal(byName(result).kind, 'agent');
    assert.ok(byName(template === 'paper' ? 'Code' : 'Requirements').needs.includes(steps[1]!.id));
    for (const step of steps) if (step.page) {
      const parts = step.page.map((p) => `## ${p.title}\nExample\n`);
      assert.ok(checkParts(parts.join(''), step.page).pass);
      assert.ok(!checkParts(parts.slice(1).join(''), step.page).pass);
    }
    if (template === 'paper') {
      assert.ok(byName('Research plan').lock);
      assert.ok(byName('Reproduction guide').needs.includes(byName(result).id));
      assert.ok(byName('Reviewer response').needs.includes(byName('Final paper').id));
    } else {
      assert.ok(!steps.some((x) => x.name === 'Funding call'));
      for (const name of ['Draft', 'Panel review', result, 'Submission checklist']) {
        assert.ok(byName(name).needs.includes(byName('Budget justification').id), name);
        assert.ok(byName(name).needs.includes(steps[1]!.id), name);
      }
      assert.deepEqual(byName('Summary').limit, { of: 'pages', most: 1 });
      assert.ok(byName('Submission checklist').needs.includes(byName(result).id));
    }
  }
});

test('a proposed plan can be changed before it is approved, and the project stays as it is', () => {
  const agents = [claude, codex].map((c) => ({ provider: c.provider, ok: true, note: '', models: [{ id: c.model, name: c.name, efforts: ['low'], effort: 'low' }] })) as unknown as AgentInfo[];
  const s = Store.create({ folder: fresh(), name: 'Why', question: 'Why?', files: [], coordinator: claude }); propose(s, 'paper', agents); const m = s.project.chat[0]!, set = (id: string) => { const c = m.plan!.changes.find((x) => x.id === id); return c?.do === 'add' ? c.set : undefined; }; for (const c of m.plan!.changes) if (c.do === 'add' && ['code', 'md'].includes(c.set.format)) assert.equal(c.set.minutes, 0, c.set.name); assert.ok(m.plan!.changes.some((c) => c.do === 'add' && c.set.format === 'code'));
  s.amend(m.id, [{ do: 'change', id: 'code', set: { name: 'Simulation', goal: 'Simulate it.', needs: ['question', 'research-plan'] } }]); assert.deepEqual([set('new-code')!.name, set('new-code')!.needs], ['Simulation', ['question', 'new-plan']]);
  s.amend(m.id, [{ do: 'remove', id: 'simulation' }]); assert.equal(set('new-code'), undefined); assert.ok(set('new-results')!.needs.includes('new-plan') && !set('new-results')!.needs.includes('new-code')); // it opens what the removed step opened
  const before = JSON.stringify(m.plan); assert.throws(() => s.amend(m.id, [{ do: 'change', id: 'results', set: { needs: ['slides'] } }]), Plain); assert.throws(() => s.amend(m.id, [{ do: 'change', id: 'results', set: { name: 'Paper' } }]), Plain); assert.equal(JSON.stringify(m.plan), before);
  assert.equal(s.project.steps.length, 1); s.decide(m.id, true); assert.equal(s.project.steps.length, 15); assert.ok(s.step('slides').slides); assert.throws(() => s.amend(m.id, []), Plain);
});

test('several models review a document apart from each other, and one that fails costs nothing that the others gave', async () => {
  const s = make(fresh()), asked: string[] = [], bad = { on: false }; s.change([add('Paper review', { format: 'review', reviewers: [claude, codex, codex] }), add('next', { needs: ['Paper review'] })]); const id = 'paper-review';
  assert.deepEqual([s.step(id).reviewers!.length, s.step(id).checker, s.step(id).worker!.model], [2, undefined, claude.model], 'each model once, and nobody checks the reviewers'); assert.throws(() => s.change([{ do: 'change', id, set: { auto: true } }]), /has to wait for your approval/);
  const agent = (who: string) => ({ info: async () => { throw new Error('unused'); }, limits: async () => true, ask: async (j: { prompt: string }) => { asked.push(`${who} ${j.prompt}`); if (bad.on && who === 'codex') throw new Plain('No.'); return { summary: `Seen by ${who}.`, strengths: ['Clear.'], must_fix: [{ where: 'Methods', problem: 'No baseline.', fix: 'Add one.' }], should_fix: [], questions: [], recommend: 'Major changes.' }; }, async work(j: { folder: string }) { writeFileSync(join(j.folder, 'Report.md'), 'It rose.'); } });
  const runner = new Runner({ claude: agent('claude'), codex: agent('codex') } as unknown as Agents), run = async (x: string) => { await runner.start(s, x); return s.project.attempts[x]!; }; s.change([{ do: 'change', id: 'report', set: { checker: null } }]); assert.equal(s.state('report'), 'waiting');
  const a = await run('report'); assert.deepEqual([a.state, a.results.map((r) => r.by), a.checker, asked.length], ['ready', ['program'], undefined, 0], 'without a second agent, only programs check, and nothing is called judged'); s.approve('report', a.sha!); s.change([{ do: 'change', id, set: { needs: ['report'] } }]);
  const r = await run(id), text = s.draft(id); assert.deepEqual(r.results.map((x) => [x.check, x.pass]), [[REVIEWED, true], [QUOTES, true]]); assert.match(text, /## Claude Test 1[\s\S]*Seen by claude[\s\S]*### Must be fixed\n\n- \*\*Methods:\*\* No baseline\. \*To fix it:\* Add one\.[\s\S]*## Codex Test 1[\s\S]*Seen by codex/); assert.ok(asked.length === 2 && asked.every((x) => !x.includes('Seen by') && x.includes('It rose.'))); s.approve(id, r.sha!);
  bad.on = true; const one = await run(id); assert.deepEqual([one.state, one.results[0]!.pass, one.results[0]!.seen], ['ready', false, { compared: 1, of: 2 }]); assert.match(one.results[0]!.reason, /Codex Test 1 gave no review/); assert.match(s.draft(id), /Seen by claude/); assert.ok(Store.open(s.folder));
});

test('a quick draft is suggested only for a request that one short text answers', () => {
  for (const x of ['Write an email to parents about the new bus times.', 'Summarize the attached report', 'Write a note of at most 300 words about the visit.']) assert.ok(isSmall(x), x);
  for (const x of ['Did attendance change?', 'Write a two-page grant proposal', 'Analyze the data and write a summary', 'Write a 20-page report on buses', '']) assert.ok(!isSmall(x), x);
});

const KEYS = { paper: ['Literature', 'Brainstorm', 'Research plan', 'Code', 'Next move', 'Final paper', 'Reviewer response', 'Slides'], grant: ['Direction', 'Evidence of need', 'Budget justification', 'Proposal', 'Submission checklist'] };
test('review levels add independent checks without changing manual approval or panel membership', () => {
  const agents = [claude, codex].map((c) => ({ provider: c.provider, ok: true, note: '', models: [{ id: c.model, name: c.name, efforts: ['low'], effort: 'low' }] })) as unknown as AgentInfo[];
  for (const level of ['standard', 'rigorous'] as const) for (const id of ['paper', 'grant']) {
    const store = Store.create({ folder: fresh(), name: 'Example', question: 'Review these results', files: [], coordinator: claude });
    propose(store, id, agents, {}, level);
    store.decide(store.project.chat[0]!.id, true);
    const steps = Store.open(store.folder).project.steps.filter((s) => s.kind === 'agent');
    const keys = id === 'paper' ? ['Research plan', 'Experiment', 'Results', 'Final paper'] : ['Requirements', 'Budget justification', 'Proposal', 'Summary', 'Submission checklist'];
    for (const key of keys) assert.equal(steps.find((s) => s.name === key)?.checker?.provider, 'codex', key);
    assert.ok(steps.every((s) => !s.auto));
    assert.deepEqual(steps.filter((s) => keyStep(s, steps)).map((s) => s.name), id === 'paper' ? KEYS.paper : KEYS.grant);
    assert.equal(steps.find((s) => s.reviews)?.reviewers?.length, 2);
    assert.equal(steps.every((s) => s.reviews || s.checker), level === 'rigorous');
  }
});
