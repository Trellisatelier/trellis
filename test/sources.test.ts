import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import type { Agents } from '../src/agents/agent.ts';
import { checkQuotes, entries } from '../src/engine/checks.ts';
import { checkReferences, texQuotes } from '../src/engine/latex.ts';
import { Store } from '../src/engine/project.ts';
import { Runner, workPrompt } from '../src/engine/run.ts';
import { fullText, keepCopies } from '../src/engine/sources.ts';
import { get, isInside } from '../src/engine/web.ts';
import { apply } from '../src/shared/plan.ts';
import { compose, keepOnly, parse, type Found } from '../src/shared/sources.ts';
import { codex, make, step } from './make.ts';
import { web } from './web.ts';

const net = await web(); process.env.TRELLIS_WEB = net.at; after(() => net.close());
const one: Found = { key: 'muller2020', kind: 'paper', title: 'School start times & attendance: a review', authors: ['Ana Müller', 'B. Two'], year: '2020', venue: 'J', doi: '10.1/m', url: 'https://doi.org/10.1/m', copies: '', cited: '3', from: 'OpenAlex', why: 'It is a review of everything.', text: 'Attendance rose by 1.8 points in ten schools.\nIt fell nowhere.' };

/** A worker that searches, and a checker. Each records what it was asked. */
const LONG = `https://old.example/${'x'.repeat(300)}`; // some searches give addresses like this
function setup(pages = [LONG, 'https://blocked.example/y'], choose = (n: number) => Array.from({ length: n }, (_, i) => `source-${i + 1}`), checks = ['It has a review'], judge = [true]) {
  const asked: { web?: boolean; prompt: string }[] = []; let c = 0;
  const claude = { info: async () => { throw new Error('unused'); }, limits: async () => true, work: async () => { throw new Error('a search needs no file tools'); }, async ask(j: { prompt: string; schema: object; web?: boolean }) { asked.push(j); const f = JSON.stringify(j.schema); return f.includes('"papers"') ? { papers: ['school start attendance'], web: ['advice start times'] } : f.includes('"pages"') ? { pages } : { chosen: ((ids) => (ids.length ? [...ids, 'source-99', 'source-1'] : []))(choose(j.prompt.match(/^source-\d+$/gm)!.length)).map((id) => ({ id, why: 'It fits.\n## no' })) }; } };
  const agents: Agents = { claude, codex: { ...claude, work: undefined, async ask(j) { asked.push(j); return { checks: [{ id: 'check-1', pass: judge[Math.min(c++, judge.length - 1)], reason: 'r', quote: '' }] }; } } };
  const store = make(join(mkdtempSync(join(tmpdir(), 'trellis-src-')), 'P'), [], { name: 'Sources', format: 'src', goal: 'Find studies of SECRETSCHOOL.', checks }); return { store, asked, runner: new Runner(agents) };
}

test('a list can be read back, and a found text cannot forge an entry', () => {
  const evil = { ...one, key: 'evil', text: 'Fine.\n## forged2024\n- Title: Forged\n> - Year: 1' }, text = compose(['Searched\n## x'], [one, evil]);
  const { head, list } = parse(text); assert.deepEqual(head, ['Searched ## x']); assert.deepEqual(list.map((f) => f.key), ['muller2020', 'evil']); assert.deepEqual(list[0], one); assert.equal(list[1]!.title, one.title); assert.equal(list[1]!.year, '2020');
  assert.deepEqual(parse(keepOnly(text, ['evil'])).list.map((f) => f.key), ['evil']); assert.match(keepOnly(text, ['evil']), /You kept 1 of 2\./);
});

test('only public addresses can be opened', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '172.20.0.1', '169.254.169.254', '0.0.0.0', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '::ffff:7f00:1', 'nonsense']) assert.ok(isInside(ip), ip); for (const ip of ['93.184.216.34', '2606:4700::1111']) assert.ok(!isInside(ip), ip);
  delete process.env.TRELLIS_WEB;
  try { for (const a of ['https://127.0.0.1/', 'http://localhost/x', 'https://[::1]/', 'file:///etc/hosts', 'https://a:b@example.com/', 'https://example.com:8080/', 'nothing']) await assert.rejects(get(a, AbortSignal.timeout(5000)), /not a public|Only ordinary|not a web address/, a); } finally { process.env.TRELLIS_WEB = net.at; }
});

test('a search goes from words to a list you choose from, and nothing is taken from an AI on trust', async () => {
  const t = setup(), s = t.store; await t.runner.start(s, 'sources'); const a = s.project.attempts.sources!, { head, list } = parse(s.draft('sources'));
  assert.deepEqual(list.map((f) => [f.key, f.kind, f.title]), [['muller2020', 'paper', 'School start times & attendance: a review'], ['wei2018', 'paper', 'Sleep and grades'], ['health', 'page', 'Advice on start times & sleep']]);
  assert.equal(list[2]!.url, 'https://health.example/guide'); assert.match(list[2]!.text, /Schools should start at 8:30 or later/); assert.doesNotMatch(list[2]!.text, /SCRIPTED|Menu/); assert.ok(!s.draft('sources').includes('A withdrawn study'));
  assert.match(head.join('\n'), /Searched for papers: school start attendance\nSearched the web: advice start times\nLeft out because they were retracted: 1\nCould not be opened by a program, so not used: https:\/\/blocked\.example\/y/);
  assert.match(a.results[0]!.reason, /2 papers are listed in OpenAlex with exactly these details\. 1 page was opened/); assert.equal(s.state('sources'), 'needs-you');
  assert.ok(net.asked.includes(LONG), 'a long address is not cut'); const online = t.asked.filter((x) => x.web); assert.equal(online.length, 1); assert.doesNotMatch(online[0]!.prompt, /SECRETSCHOOL|Did attendance change/); assert.ok(!net.asked.some((u) => /SECRETSCHOOL/.test(u)));

  assert.throws(() => s.approve('sources', a.sha!, '', []), /Keep at least one/); s.approve('sources', a.sha!, '', ['muller2020']); assert.deepEqual(parse(readFileSync(join(s.folder, 'steps/Sources.md'), 'utf8')).list.map((f) => f.key), ['muller2020']);
  assert.throws(() => s.found('sources', 1, 'wei2018'), /not in the list/); const f = s.found('sources', 1, 'muller2020'); assert.equal(f.copies, 'https://refuses.example/a.pdf https://free.example/muller.pdf https://pmc.ncbi.nlm.nih.gov/articles/PMC77/pdf/x.pdf'); s.addPaper(f, await fullText(f, AbortSignal.timeout(5000))); assert.match(s.read(s.project.steps.at(-1)!.id), /The full text says more/); assert.ok(existsSync(join(s.folder, 'papers/Muller-2020.pdf'))); assert.equal(Store.open(s.folder).project.steps.length, 3);
});

test('copies of the papers in an approved list are kept in one folder, and no agent opens one before you add it', async () => {
  const t = setup(), s = t.store; await t.runner.start(s, 'sources'); s.approve('sources', s.project.attempts.sources!.sha!); const n = s.project.steps.length, first = keepCopies(s, 'sources'); await assert.rejects(keepCopies(s, 'sources'), /looking for these papers already/); await first;
  assert.deepEqual([readdirSync(join(s.folder, 'papers')), s.view().project.papers!.map((x) => x.file), s.project.steps.length, s.others()], [['Muller-2020.pdf'], ['Muller-2020.pdf'], n, []]); assert.match(s.project.events.at(-1)!.what, /^1 of 2 papers of Sources have a copy in the folder\. The others could not be had for free$/);
  const f = s.found('sources', 1, 'muller2020'), asked = net.asked.length; await keepCopies(s, 'sources'); assert.equal(net.asked.length, asked, 'what is there is not fetched again'); s.addPaper(f, s.copyOf(f)!); const x = s.project.steps.at(-1)!; assert.deepEqual([x.name, x.file, s.at(x) === join(s.folder, 'papers', 'Muller-2020.pdf'), readdirSync(join(s.folder, 'papers')).sort()], ['Muller 2020', 'Muller-2020.pdf', true, ['Muller-2020', 'Muller-2020.pdf']], 'the copy itself joins the project'); assert.match(s.read(x.id), /The full text says more/);
  rmSync(join(s.folder, 'papers'), { recursive: true }); assert.deepEqual([s.copyOf(f), s.view().project.papers], [undefined, []]); assert.ok(Store.open(s.folder));
});

test('PubMed Central gives the text when no PDF can be fetched, and a refusal is explained', async () => {
  const at = (copies: string) => fullText({ ...one, copies }, AbortSignal.timeout(5000)), t = await at('https://refuses.example/a.pdf https://pmc.ncbi.nlm.nih.gov/articles/PMC77/'); assert.equal(t.ext, 'txt'); assert.equal(t.data.toString(), 'School start times & attendance: a review\n\nShort.\n\nResults\n\nAttendance rose – by 1.8 points.\n\nMoved | 90.1 |\n\nHollis. Start Times. 2014.\n');
  await assert.rejects(at('https://pmc.ncbi.nlm.nih.gov/articles/PMC78/'), /publisher does not let PubMed Central/); await assert.rejects(at('https://refuses.example/a.pdf'), /refuses\.example did not give the page \(403\)\. Open the page to get it yourself/); await assert.rejects(at('https://health.example/a.pdf'), /sent a web page instead/); await assert.rejects(at(''), /No free copy/);
});

test('when a check fails it searches again, and when nothing fits it says so', async () => {
  const t = setup(undefined, undefined, undefined, [false, true]); await t.runner.start(t.store, 'sources'); assert.equal(t.store.project.attempts.sources!.tryNo, 2); assert.match(t.asked.filter((x) => x.prompt.includes('You choose search words'))[1]!.prompt, /did not pass:\n- It has a review/);
  const led = setup(['https://old.example/gone']); await led.runner.start(led.store, 'sources'); assert.match(parse(led.store.draft('sources')).head.join('\n'), /not used: https:\/\/blocked\.example\/z$/, 'the real address, not the one that led there');
  const none = setup([], () => []); await none.runner.start(none.store, 'sources'); assert.equal(none.store.state('sources'), 'failed'); assert.match(none.store.project.attempts.sources!.note, /^Nothing that fits was found with these words: school start attendance; advice start times\. Change what/);
});

test('the other database steps in, and a search that cannot be made is explained', async () => {
  const half = await web(['api.openalex.org']), dead = await web(['api.openalex.org', 'api.crossref.org']);
  try {
    process.env.TRELLIS_WEB = half.at; const t = setup([]); await t.runner.start(t.store, 'sources'); const [f] = parse(t.store.draft('sources')).list; assert.deepEqual([f!.key, f!.from, f!.text], ['ross2015', 'Crossref', 'It helped.']);
    process.env.TRELLIS_WEB = dead.at; const d = setup([]); await d.runner.start(d.store, 'sources'); assert.equal(d.store.state('sources'), 'failed'); assert.match(d.store.project.attempts.sources!.note, /did not give the page \(429\)/);
  } finally { process.env.TRELLIS_WEB = net.at; half.close(); dead.close(); }
});

test('a change to an approved list keeps its sources, takes out only what was asked, and says what was not found', async () => {
  const s = make(join(mkdtempSync(join(tmpdir(), 'trellis-more-')), 'P'), [], { name: 'Sources', format: 'src', goal: 'Find studies.', checks: [], checker: null }); let drop: string[] = [], chosen = [1], missing: string[] = [];
  const asked: string[] = [], agent = { async ask(j: { prompt: string; schema: object }) { asked.push(j.prompt); const f = JSON.stringify(j.schema); return f.includes('"papers"') ? { papers: ['school start attendance'], web: [] } : { chosen: chosen.map((n) => ({ id: `source-${n}`, why: 'It fits.' })), drop, missing }; } }, runner = new Runner({ claude: agent } as unknown as Agents), keys = () => parse(s.draft('sources')).list.map((f) => f.key);
  const change = async (wish: string) => { runner.revise(s, 'sources', wish); for (let i = 0; i < 600 && s.state('sources') !== 'needs-you'; i++) await new Promise((r) => setTimeout(r, 5)); };
  await runner.start(s, 'sources'); assert.deepEqual(keys(), ['muller2020']); s.approve('sources', s.project.attempts.sources!.sha!);
  missing = ['CloudLab 2019']; await change('Keep these and add more.'); assert.deepEqual(keys(), ['muller2020', 'wei2018'], 'what is there is not found a second time'); assert.match(parse(s.draft('sources')).head.join('\n'), /1 from the list before is still here\.\nAsked for, but not found: CloudLab 2019/); assert.match(s.project.attempts.sources!.results[0]!.reason, /^1 from the list before stays\..*Not found, although you asked for it: CloudLab 2019\./); assert.match(asked.at(-2)!, /in the list already and stay there\. Look for what is still missing: School start times/);
  s.approve('sources', s.project.attempts.sources!.sha!); missing = []; chosen = []; drop = ['kept-1']; await change('Take out the review.'); assert.deepEqual(keys(), ['wei2018']);
});

test('a search always waits for the person', () => {
  const q = [{ id: 'question', name: 'Question', file: 'Question.md', kind: 'you' as const, needs: [] }]; assert.throws(() => apply(q, [{ do: 'add', id: 's', set: step({ format: 'src', auto: true }) }]), /You see every source before it is used/);
  const made = apply(q, [{ do: 'add', id: 's', set: step({ name: 'Sources', format: 'src' }) }]); assert.equal(made[1]!.finds, true); assert.equal(made[1]!.file, 'Sources.md'); assert.throws(() => apply(made, [{ do: 'change', id: 'sources', set: { auto: true } }]), /always waits/);
});

test('quotes and references must agree with the very source they name', () => {
  const given = [{ file: 'Sources.md', text: compose([], [one, { ...one, key: 'wei2018', title: 'Sleep and grades', authors: ['Li Wei'], year: '2018', text: 'Teenagers slept longer.' }]), list: true }], src = entries(given), q = (d: string) => checkQuotes(d, src);
  assert.ok(q('"Attendance rose by 1.8 points" [Sources.md, muller2020]').pass); assert.match(q('"Attendance rose by 1.8 points" [Sources.md, wei2018]').reason, /not in Sources\.md, wei2018/); assert.match(q('"Attendance rose" [Sources.md]').reason, /does not say which source/); assert.equal(q('"It is a review of everything" [Sources.md, muller2020]').pass, false, 'words by an AI are no source');
  const tex = "``Teenagers slept longer''~\\cite{wei2018}\n\\begin{thebibliography}{9}\\bibitem{wei2018} L. Wei. \\emph{Sleep and grades}. 2018.\\bibitem{muller2020} A. Muller. \\emph{School start times \\& attendance: a review}. 2020.\\end{thebibliography}";
  assert.ok(checkQuotes(tex, src, texQuotes(tex, src)).pass); assert.match(checkReferences(tex, src).reason, /^2 references agree with what the program looked up/);
  assert.match(checkReferences(tex.replace('grades}. 2018', 'grades}. 2016'), src).reason, /wei2018 is from 2018/); assert.match(checkReferences(tex.replace('L. Wei', 'J. Smith'), src).reason, /first author of wei2018 is Li Wei/); assert.match(checkReferences(tex.replace('{Sleep and grades}', '{Sleep and marks}'), src).reason, /title of wei2018 is not in/);
  const s = { ...step(), checker: codex, reviewers: undefined, skill: undefined, limit: undefined, lock: undefined, page: undefined, third: undefined, id: 'r', kind: 'agent' as const, file: 'R.md' }; assert.match(workPrompt(s, given, []), /\[Sources\.md, smith2020\]/); assert.match(workPrompt({ ...s, file: 'R.tex' }, given, []), /Sources\.md lists sources\. Cite them/);
});

test('grant one writer access and correct a citation without replacing the original', async () => {
  const t = setup(), s = t.store;
  await t.runner.start(s, 'sources');
  s.approve('sources', s.project.attempts.sources!.sha!, '', ['muller2020']);
  s.change(['Draft', 'Proposal'].map((name) => ({ do: 'add', id: name.toLowerCase(), set: step({ name, needs: ['sources'] }) })));
  const f = s.found('sources', 1, 'muller2020');
  const copy = { ext: 'txt', data: Buffer.from('School start times in 2021') };
  s.keepCopy(f, copy);
  s.addPaper(f, s.copyOf(f)!, ['draft']);
  const input = s.project.steps.find((x) => x.paper)!;
  assert.ok(s.step('draft').needs.includes(input.id));
  assert.deepEqual(s.step('proposal').needs, ['sources']);
  const details = { title: 'School start times', year: '2021', authors: 'Ana Müller; B. Two', venue: 'Conference', doi: '10.1234/final' };
  s.correctSource('sources', 1, f.key, details);
  const reopened = Store.open(s.folder);
  assert.equal(reopened.found('sources', 1, f.key).year, '2020');
  const edited = reopened.found('sources', 2, f.key);
  assert.equal(edited.originalYear, '2020');
  assert.equal(edited.title, details.title);
  assert.equal(reopened.step(input.id).name, 'Muller 2021');
  assert.deepEqual(reopened.copyOf(edited)?.data, copy.data);
  assert.throws(() => reopened.correctSource('sources', 1, f.key, details), /current/);
});
