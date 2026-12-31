import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Agents } from '../src/agents/agent.ts';
import { find } from '../src/agents/process.ts';
import { compare, RULES } from '../src/engine/analysis.ts';
import { evidence } from '../src/engine/evidence.ts';
import { namesChanged } from '../src/engine/profile.ts';
import { checkMeant, checkNumbers, checkStages } from '../src/engine/checks.ts';
import { provided } from '../src/engine/files.ts';
import { Plain, Store } from '../src/engine/project.ts';
import { orderOf, readBrought } from '../src/engine/handover.ts';
import { helper, HELPER_API, lookAtProgram, python, runProgram, type Value } from '../src/engine/python.ts';
import { kit, plansProgram, Runner } from '../src/engine/run.ts';
import { opened, readCode, readResults, readStages, RESULTS, writeCode } from '../src/shared/code.ts';
import { ALLOWED, COVERED, DESCRIBED, MEANT, NUMBERS, PAGE_BOUNDS, REPROGRAMMED, STAGED, tally, verdict } from '../src/shared/plan.ts';
import type { Result } from '../src/shared/types.ts';
import { claude, codex, DATA, FIRST, make, PYTHON, REPORT, SECOND, step } from './make.ts';

process.env.TRELLIS_PYTHON ??= PYTHON;
const skip = !await find('uv') && 'uv is not installed', soon = () => AbortSignal.timeout(100_000), quiet = () => {};
if (!skip) await python(quiet, AbortSignal.timeout(600_000));

test('numbers in a text are compared with the calculated ones', () => {
  const src = [{ file: 'a', text: 'We asked 1,240 families.', values: [1.8346, 0.0004, 0.4512, 0.0000234, -3.25, 15300].map((value) => ({ name: 'x', value, meaning: 'x' })) }, { file: 'raw.csv', text: 'x\n77.7' }], ok = (t: string, tex = false) => checkNumbers(t, src, tex).pass;
  for (const t of ['It rose by 1.8 points (1.83).', 'p < 0.001', '45.1% and 45 percent', 'A drop of −3.25 or 3.3', '1,240 families in 2019, 12 schools', 'p = 2.3 × 10⁻⁵ or 2.3e-5', '15,300 people', 'See https://x.org/9.99 and doi 10.1234/5.678', '## 4.2 Method\nFine']) assert.ok(ok(t), t);
  for (const t of ['It rose by 1.9 points.', '1.84', 'p < 0.00001', '46.2%', '1,241 families', '77.7', '5.3kg', 'p = 2.4 × 10⁻⁵', '999 people', 'It passed 83% of the tests.', '83 percent']) assert.ok(!ok(t), t);
  assert.ok(ok('See Table 12 and Section 4.2; a 95% confidence interval.')); assert.equal(verdict(checkNumbers('Between 12 schools, it rose by 1.8.', src)), 'partly'); assert.match(checkNumbers('Between 12 schools, it rose by 1.8.', src).reason, /1 of 2 numbers were found.*look at: 12\./);
  assert.ok(ok('\\documentclass[11.5pt]{article}\\begin{document}\\vspace{2.7cm}\\includegraphics[width=0.85\\textwidth]{f.pdf} $1.83$, 15{,}300, $2.3 \\times 10^{-5}$, 45.1\\% % 9.9\n\\begin{thebibliography}{9} 123--456\\end{thebibliography}\\end{document}', true)); assert.match(checkNumbers('Fine. It rose by 9.9 points here.', src).quote!, /^It rose by 9\.9/); assert.ok(!ok('\\begin{document}It is $9.9$\\end{document}', true));
});

test('two programs must agree on every number', () => {
  const v = (name: string, value: number) => ({ name, value, meaning: '' }); assert.ok(compare([v('a', 1.8346)], [v('a', 1.83461)], 'Codex').pass); assert.deepEqual(compare([v('a', 1), v('b', 2)], [v('a', 1)], 'Codex').seen, { compared: 1, of: 2 }); assert.match(compare([v('a', 1.8), v('b', 2)], [v('a', 1.9)], 'Codex').reason, /a is 1\.8 in the first program and 1\.9 in the second; b was not calculated/);
});

test('a program reaches only its files', { skip }, async () => {
  const secret = join(homedir(), 'Library'), r = await runProgram(`import os, socket, subprocess
from trellis import value
def closed(name, f):
    try: f(); value(name, 1, 'reached')
    except (PermissionError, socket.gaierror): value(name, 0, 'closed')
closed('home', lambda: os.listdir(${JSON.stringify(homedir())})); closed('library', lambda: os.listdir(${JSON.stringify(secret)})); closed('project', lambda: open(${JSON.stringify(join(import.meta.dirname, '../package.json'))}).read()); closed('temp', lambda: os.listdir('/private/tmp')); closed('hosts', lambda: open('/etc/hosts').read())
closed('write', lambda: open(${JSON.stringify(join(tmpdir(), 'trellis-escaped'))}, 'w')); closed('python', lambda: open(${JSON.stringify(join(PYTHON, 'x'))}, 'w')); closed('shell', lambda: subprocess.check_output(['/bin/ls'])); closed('fork', os.fork); closed('net', lambda: socket.create_connection(('127.0.0.1', 80), 2)); closed('look_up', lambda: socket.gethostbyname('example.com'))
print(sorted(os.environ)); print(open('a.txt').read())`, [{ name: 'a.txt', data: Buffer.from('given') }], quiet, soon());
  assert.ok(!('error' in r), JSON.stringify(r)); assert.deepEqual(r.values.filter((v) => v.value).map((v) => v.name), []); assert.equal(r.values.length, 11); assert.match(r.printed, /given/); assert.ok(!/USER|SSH|TOKEN|SHELL/.test(r.printed));
});

test('what is wrong with a program is said, and nothing it writes is taken on trust', { skip, concurrency: 3 }, async (t) => {
  const says = (name: string, code: string, why: RegExp) => t.test(name, async () => { const r = await runProgram(code, [], quiet, soon()); assert.ok('error' in r); assert.match(r.error, why); });
  await Promise.all([says('an error', 'x = 1\nboom', /line 2[\s\S]*NameError/), says('no number', 'print(1)', /no number/), says('not finite', "from trellis import value\nvalue('a', float('nan'), 'x')", /not a finite/),
    says('a link instead of a result', "import atexit, os\nfrom trellis import value\nvalue('a', 1, 'x')\nos.symlink('/etc/hosts', 'trellis-results.json')", /Permission|Operation not permitted/), says('a link instead of a figure', "import os, trellis\ntrellis.value('a', 1, 'x'); trellis.figures.append({'name': 'f', 'caption': 'c'})\nfor e in ('pdf', 'png'): os.symlink('/etc/hosts', 'f.' + e)", /figure f is missing/),
    says('a name with a path', "import trellis\ntrellis.value('a', 1, 'x'); trellis.figures.append({'name': '../f', 'caption': 'c'})", /Figure 1 \(\.\.\/f\): its name may/), says('a false shape', "import trellis\ntrellis.values.append(5)", /Number 1 has no name/), says('a value without a meaning', "from trellis import value\nvalue('a', 1, ' ')", /a has no meaning/), says('a value given twice', "from trellis import value\nvalue('a', 1, 'x'); value('a', 2, 'x')", /a was given twice/)]);
  const fine = await runProgram("import sys\nfrom trellis import value\nvalue('a', 1, 'x')\nsys.exit()", [], quiet, soon()); assert.ok(!('error' in fine), 'ending with sys.exit() is not an error');
});

/** Claude and Codex as stand-ins that answer every form an analysis uses. */
function setup(say: { first?: string[]; second?: string; report?: string[]; paper?: string; code?: object[]; misses?: string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'trellis-run-')), csv = join(dir, 'attendance.csv'); writeFileSync(csv, DATA);
  const store = make(join(dir, 'P'), [csv], { name: 'Analysis', goal: 'Compare the change.', format: 'run' }), asked: { who: string; kind: string; prompt: string }[] = [], next = (list: string[], kind: string) => list[Math.min(asked.filter((a) => a.who === 'claude' && a.kind === kind).length - 1, list.length - 1)];
  const answer = (who: string) => async (j: { prompt: string; schema: object }) => {
    const shape = JSON.stringify(j.schema), kind = ['packages', 'program', 'report', 'document', 'checks'].find((k) => shape.includes(`"${k}"`))!; asked.push({ who, kind, prompt: j.prompt });
    return kind === 'packages' ? { runs: 'in_trellis', packages: '', says: 'It compares both groups.', program: FIRST, ...say.code?.[Math.min(asked.filter((a) => a.kind === kind).length, say.code.length) - 1] } : kind === 'program' ? { program: who === 'codex' ? say.second ?? SECOND : next(say.first ?? [FIRST], kind) } : kind === 'report' ? { report: next(say.report ?? [REPORT], kind), ...(shape.includes('"misses"') ? { misses: say.misses ?? '' } : {}) } : kind === 'document' ? { document: say.paper } : { checks: [...j.prompt.matchAll(/^(check-\d+): /gm)].map(([, id]) => ({ id, pass: true, reason: 'ok', quote: '' })) };
  };
  const same = { info: async () => { throw new Error('unused'); }, limits: async () => true }, agents: Agents = { claude: { ...same, ask: answer('claude') }, codex: { ...same, ask: answer('codex') } };
  const id = store.project.steps.at(-1)!.id; return { store, id, asked, runner: new Runner(agents), done: () => store.project.attempts[id]! };
}

test('an analysis is calculated twice, saved with its programs, and used in a paper', { skip }, async () => {
  const paper = String.raw`\documentclass{article}\usepackage{graphicx}\begin{document}Attendance rose by 1.6 points more. \begin{figure}\includegraphics[width=0.8\textwidth]{analysis-change.pdf}\caption{Mean change}\end{figure}\end{document}`, t = setup({ paper }); await t.runner.start(t.store, t.id);
  assert.equal(t.done().state, 'ready', t.done().note); assert.deepEqual(t.done().results.map((r) => [r.pass, r.reason]).slice(0, 3), [[true, 'It calculated 2 numbers and made 1 figure, twice with the same result.'], [true, 'Codex Test 1 wrote its own program, without seeing the first one or its results. All 2 numbers agree within 0.1%.'], [true, 'All 2 numbers were found among the results or in the given texts.']]); assert.deepEqual(t.done().results.map(verdict), ['passed', 'passed', 'passed', 'partly', 'unchecked', 'passed']);
  const second = t.asked.find((a) => a.who === 'codex' && a.kind === 'program')!.prompt; assert.ok(!second.includes('groupby') && !/\b1\.6|2\.0\b/.test(second.replace(DATA, ''))); assert.match(second, /This holds for all of them: All rows of attendance\.csv[\s\S]*- difference: moved_change minus/);
  const text = t.store.draft(t.id); assert.match(text, /!\[Mean change in attendance by group\]\(\.\.\/results\/Analysis\/change\.png\)/); assert.match(text, /## Numbers from the program\n\nAll rows of/); assert.match(text, /\| moved_change \| 2 \|/);
  t.store.approve(t.id, t.done().sha!); const at = join(t.store.folder, 'code', 'Analysis'); assert.deepEqual([at, join(t.store.folder, 'results', 'Analysis')].map((d) => readdirSync(d).sort()), [['program.py', 'second-program.py', 'trellis.py'], ['change.pdf', 'change.png', 'printed.txt', 'results.json', 'second-results.json', 'v1']], 'programs lie with the code'); assert.deepEqual(t.store.others(), []); assert.equal(Store.open(t.store.folder).state(t.id), 'accepted');
  assert.match(execFileSync(join(process.env.TRELLIS_PYTHON!, 'bin/python'), ['-B', join(at, 'second-program.py')], { cwd: join(t.store.folder, 'data') }).toString(), /difference = 1\.(6|59999)/); // it also runs without Trellis

  if (await find('tectonic')) {
    t.store.change([{ do: 'add', id: 'paper', set: step({ name: 'Paper', needs: [t.id], format: 'tex', worker: codex, checker: claude }) }]); await t.runner.start(t.store, 'paper'); const p = t.store.project.attempts.paper!;
    assert.deepEqual(p.results.map((r) => r.pass), [true, true, true, true, true, true, true], JSON.stringify(p.results)); assert.equal(p.results[1]!.check, PAGE_BOUNDS); assert.match(p.results.find((r) => r.check === NUMBERS)!.reason, /^The number was found/); assert.match(t.asked.findLast((a) => a.kind === 'document')!.prompt, /- figures\/analysis-1-change\.pdf: Mean change in attendance by group/); t.store.approve('paper', p.sha!); assert.ok(existsSync(join(t.store.folder, 'documents/analysis-change.pdf')), 'also under the name the text calls it by');
  }

  // a changed figure is kept aside, and one that is no longer made goes
  writeFileSync(join(t.store.folder, 'results/Analysis/change.png'), 'mine'); const u = t.store.current(t.id)!.n; await t.runner.start(t.store, t.id); t.store.approve(t.id, t.done().sha!); assert.equal(readFileSync(join(t.store.folder, 'results/Analysis/change-your-copy.png'), 'utf8'), 'mine'); assert.ok(existsSync(join(t.store.folder, 'results/Analysis/change.png'))); t.store.restore(t.id, u); assert.equal(t.store.current(t.id)!.files!['program.py'], t.store.versions(t.id)[0]!.files!['program.py']);
});

test('a wrong calculation or a wrong number in the report is found and goes back', { skip, concurrency: true }, async (t) => {
  await Promise.all([
    t.test('the program', async () => { const s = setup({ first: [FIRST.replace("m['moved'] - m['stayed']", "m['moved'] + m['stayed']"), FIRST] }); await s.runner.start(s.store, s.id); assert.equal(s.done().tryNo, 2); assert.ok(s.done().results.every((r) => r.pass)); assert.match(s.asked.filter((a) => a.who === 'claude' && a.kind === 'program')[1]!.prompt, /difference is 2\.4 in the first program and 1\.6 in the second/); }),
    t.test('the report', async () => { const s = setup({ report: [REPORT.replace('1.6', '1.7'), REPORT] }); await s.runner.start(s.store, s.id); assert.equal(s.done().tryNo, 2); assert.ok(s.done().results.every((r) => r.pass)); assert.match(s.asked.filter((a) => a.kind === 'report')[1]!.prompt, /1\.7 is not among the calculated numbers/); assert.equal(s.asked.filter((a) => a.kind === 'program').length, 2, 'the confirmed programs were kept'); assert.ok(s.done().files!['second-program.py']); }),
    t.test('a program that never works', async () => { const s = setup({ first: ['boom'] }); await s.runner.start(s.store, s.id); assert.equal(s.done().state, 'failed'); assert.match(s.done().note, /stopped with an error, also after it was corrected\. The message was: NameError/); }),
  ]);
});

test('when only the data changed, the approved program runs again, and is changed only if it no longer fits', { skip, concurrency: true }, async (t) => {
  /** Approves an analysis, gives it other data, and runs it again. */
  const again = async (data: string, then: Parameters<typeof setup>[0]) => {
    const say = {}, s = setup(say), csv = s.store.project.steps.find((x) => x.file === 'attendance.csv')!.id; await s.runner.start(s.store, s.id); s.store.approve(s.id, s.done().sha!); s.asked.length = 0; Object.assign(say, then);
    writeFileSync(s.store.at(s.store.step(csv)), data); s.store.useMine(csv); await s.runner.start(s.store, s.id); assert.equal(s.done().state, 'ready', s.done().note); assert.ok(s.done().results.every((r) => r.pass), JSON.stringify(s.done().results));
    return { ...s, csv, mine: (kind: string) => s.asked.filter((x) => x.who === 'claude' && x.kind === kind) };
  }, NEW = DATA.replace('92.0', '95.0'), RIGHT = REPORT.replace('2.0', '3.0').replace('1.6', '2.6'), ALL = FIRST.replace("value('", "# all groups\nvalue('");
  await Promise.all([
    t.test('it fits', async () => {
      const s = await again(NEW, { report: [RIGHT] }); assert.deepEqual(s.done().updates, [s.csv]); assert.equal(s.mine('program').length, 0, 'its author writes no program'); assert.equal(s.asked.filter((x) => x.who === 'codex' && x.kind === 'program').length, 1, 'the checker still writes its own, for the new data');
      assert.equal(s.store.made(s.id, 'draft')['program.py']!.toString(), FIRST); assert.match(s.done().results[0]!.reason, /^The approved program ran again on the new data\. It calculated 2 numbers/); assert.match(s.store.draft(s.id), /\| moved_change \| 3 \|/);
      const p = s.mine('report')[0]!.prompt; assert.match(p, /\+ Adams,moved,90\.0,95\.0[\s\S]*Your last report was:[\s\S]*Attendance rose/); assert.ok(!p.includes('## Numbers from the program')); assert.match(p, /attendance\.csv with the version before it\. No name, code or column is new or gone/);
      s.asked.length = 0; await s.runner.start(s.store, s.id); assert.equal(s.done().updates, undefined); assert.equal(s.mine('program').length, 1, 'done again with the draft there, the program is written anew');
    }),
    t.test('it stops', async () => {
      const s = await again(NEW.replace('before,after', 'earlier,later'), { report: [RIGHT], first: [FIRST.replace("pd.read_csv('attendance.csv')", "pd.read_csv('attendance.csv').rename(columns={'earlier': 'before', 'later': 'after'})")], second: SECOND.replaceAll("'before'", "list(r)[2]").replaceAll("'after'", "list(r)[3]") });
      assert.equal(s.done().tryNo, 1); assert.equal(s.mine('program').length, 1); assert.match(s.mine('program')[0]!.prompt, /stopped with an error on the new data[\s\S]*AttributeError[\s\S]*Your last program was:/); assert.match(s.done().results[0]!.reason, /^The approved program did not fit the new data, so it was changed\. The reason was: “AttributeError: .*” It calculated 2 numbers/);
    }),
    t.test('it leaves something out', async () => {
      const s = await again(`${NEW}Gray,left,90.0,91.0\n`, { report: [RIGHT], first: [ALL], misses: 'It ignores the new group.' }); assert.equal(s.mine('program').length, 1); assert.match(s.mine('program')[0]!.prompt, /was approved\. This happened since[\s\S]*does not fit the new data\. It ignores the new group\.[\s\S]*change only the lines that this affects/); assert.match(s.done().results[0]!.reason, /The reason was: “It ignores the new group\.” It calculated/); assert.ok(!s.asked.some((x) => /did not pass/.test(x.prompt))); assert.equal(s.mine('report').length, 2); for (const x of [s.mine('report')[0]!, s.mine('program')[0]!]) assert.match(x.prompt, /- "group": new "left"/); assert.equal(s.store.made(s.id, 'draft')['program.py']!.toString(), ALL);
    }),
    t.test('the question changed too', async () => { const s = setup(); await s.runner.start(s.store, s.id); s.store.approve(s.id, s.done().sha!); s.store.change([{ do: 'change', id: s.id, set: { needs: ['question', ...s.store.step(s.id).needs.filter((n) => n !== 'question')] } }]); await s.runner.start(s.store, s.id); s.store.approve(s.id, s.done().sha!); s.store.rewrite('question', 'Something else?'); await s.runner.start(s.store, s.id); assert.equal(s.done().updates, undefined); }),
  ]);
});

test('a changed program waits for the person, also when other steps go on, and says why after a correction', { skip, concurrency: true }, async (t) => {
  const NEW = DATA.replace('92.0', '95.0'), one = (x: string) => `Attendance rose by ${x} points in the schools that moved.`, FIXED = FIRST.replace("value('", "# all groups\nvalue('");
  /** An approved analysis with a step after it, asked only at key decisions. */
  const start = async (data: string, then: Parameters<typeof setup>[0]) => {
    const say: Parameters<typeof setup>[0] = { report: [one('2.0')] }, s = setup(say), csv = s.store.project.steps.find((x) => x.file === 'attendance.csv')!.id; await s.runner.start(s.store, s.id); s.store.approve(s.id, s.done().sha!); s.asked.length = 0; Object.assign(say, then);
    s.store.change([{ do: 'add', id: 'next', set: step({ name: 'Next', needs: [s.id] }) }]); s.store.setPilot('keys'); const give = (d: string) => { writeFileSync(s.store.at(s.store.step(csv)), d); s.store.useMine(csv); }; give(data); await s.runner.start(s.store, s.id); return { ...s, csv, give };
  };
  await Promise.all([
    t.test('it fits, so it goes on', async () => { const s = await start(NEW, { report: [one('3.0')] }); assert.equal(s.store.state(s.id), 'accepted'); assert.match(s.store.current(s.id)!.results[0]!.reason, /^The approved program ran again/); }),
    t.test('it was changed, so it waits', async () => { const s = await start(NEW, { report: [one('3.0')], first: [FIXED], misses: 'The unit changed.' }); assert.equal(s.store.state(s.id), 'needs-you'); assert.ok(s.done().results.every((r) => r.pass)); assert.deepEqual(s.store.view().reviewNotes?.[s.id], [REPROGRAMMED]); s.store.approve(s.id, s.done().sha!); assert.equal(s.store.view().reviewNotes, undefined); }),
    t.test('a corrected report still says why', async () => { const s = await start(NEW, { report: [one('3.0'), one('9.7'), one('3.0')], first: [FIXED], misses: 'The unit changed.' }); assert.equal(s.done().tryNo, 2); assert.match(s.done().results[0]!.reason, /The reason was: “The unit changed\.” It calculated/); assert.equal(s.store.state(s.id), 'needs-you'); }),
    t.test('other data while the update waits', async () => { const s = await start(NEW, { report: [one('3.0')], first: [FIXED], misses: 'The unit changed.' }); s.give(NEW.replace('93.5', '93.6')); await s.runner.start(s.store, s.id); assert.deepEqual(s.done().updates, [s.csv]); }),
  ]);
});

test('names that are new or gone are found in all rows of a table', () => {
  const t = (rows: string[], head = 'site,wave,ms,day') => Buffer.from(`${head}\n${rows.join('\n')}\n`), row = (site: string, wave = 1, i = 0) => `${site},${wave},${i}.5,2026-01-0${1 + (i % 9)}`, many = (n: number, x: string[] = []) => t([...Array.from({ length: 3000 }, (_, i) => row(`S${i % n}`, 1 + (i % 2), i)), ...x]);
  const hidden = many(30).toString().split('\n'); hidden.splice(1500, 0, row('NEW', 3)); const says = namesChanged('a.csv', many(30), Buffer.from(hidden.join('\n')))!;
  assert.match(says, /- "site": new "NEW"$/m, 'also in the middle of many'); assert.match(says, /- "wave": new "3"$/m, 'a code counts'); assert.ok(!/"ms"|"day"/.test(says), 'a measurement or a date does not');
  assert.match(namesChanged('a.csv', many(30), many(30, [row('S1', 1, 7)]))!, /No name, code or column is new or gone/); assert.match(namesChanged('a.csv', t([row('A'), row('B')]), t([row('A')]))!, /- "site": gone "B"/);
  assert.match(namesChanged('a.csv', t(['A,1,2,x']), t(['A,1,2,x'], 'site,wave,s,day'))!, /- Columns: new "s"; gone "ms"/); assert.match(namesChanged('a.csv', many(30), many(60))!, /new (?:"S\d+", ){19}"S\d+" and 10 more/); assert.match(namesChanged('a.csv', many(600), many(601))!, /"site": not compared, it has more than 500/);
  const ms = (k: number) => t([1200, 1300, 1450, 1390, 1210].map((v, i) => `S${i},1,${v / k + 0.0001},2026-01-01`)); assert.match(namesChanged('a.csv', ms(1), ms(1000))!, /- "ms": its middle value was about 1300 and is now about 1\.3001, so the unit may have changed/); assert.match(namesChanged('a.csv', ms(1), ms(2))!, /no size is very different/);
  assert.match(namesChanged('a.json', Buffer.from('{"rows":[{"g":"a"}]}'), Buffer.from('{"rows":[{"g":"a"},{"g":"b"}]}'))!, /- "g": new "b"/); assert.equal(namesChanged('a.txt', Buffer.from('a'), Buffer.from('b')), null);
});

test('a large table is kept whole, and agents read its beginning', () => {
  const dir = mkdtempSync(join(tmpdir(), 'trellis-big-')), csv = join(dir, 'big.csv'), all = `a,b\n${'1,2\n'.repeat(120_000)}`; writeFileSync(csv, all); const p = provided(csv); assert.equal(p.data.length, all.length); assert.ok(p.text!.length < 21_000); assert.match(p.text!, /which has 120001 lines/);
  const s = make(join(dir, 'P'), [csv]), id = s.project.steps.find((x) => x.file === 'big.csv')!.id; assert.equal(readFileSync(s.versionPath(s.step(id), 1), 'utf8'), all); assert.equal(s.read(id), p.text); assert.equal(readFileSync(join(s.folder, 'data/big.csv'), 'utf8'), all); Store.open(s.folder);
});

/** One step writes the program, and the next one runs it. */
function apart(say: Parameters<typeof setup>[0] = {}) {
  const t = setup(say), data = t.store.project.steps.find((s) => s.file === 'attendance.csv')!.id; t.store.change([{ do: 'remove', id: t.id }, { do: 'add', id: 'code', set: step({ name: 'Code', goal: 'Write it.', needs: [data], format: 'code' }) }, { do: 'add', id: 'experiment', set: step({ name: 'Experiment', goal: 'Run it.', needs: ['code'], format: 'run' }) }]);
  return { ...t, last: (id: string) => t.store.project.attempts[id]!, idle: async () => { while (t.runner.busy) await new Promise((r) => setTimeout(r, 20)); } };
}

test('a program is written and approved in one step, and exactly that program runs in the next', { skip }, async () => {
  const t = apart(); await t.runner.start(t.store, 'code'); const a = t.last('code'); assert.equal(a.state, 'ready', a.note); assert.deepEqual(a.results.map((r) => [r.pass, r.check]).slice(0, 1), [[true, 'Python can read the program']]); assert.match(a.results[0]!.reason, /not been run yet/); assert.ok(!t.asked.some((x) => x.kind === 'report'));
  assert.match(t.asked.at(-1)!.prompt, /def figure\(/, 'the checker can read the helper'); const text = t.store.draft('code'); assert.deepEqual(readCode(text), { says: 'It compares both groups.', apart: false, packages: '', hands: [], differs: [] }); assert.ok(text.endsWith(FIRST)); t.runner.go(t.store, ['experiment']); assert.equal(t.store.state('experiment'), 'waiting', 'nothing runs before you approve'); t.runner.stop(t.store, 'experiment'); assert.equal(evidence(t.store, 'code', 'draft'), null);
  t.store.approve('code', a.sha!); assert.ok(existsSync(join(t.store.folder, 'code/Code.py'))); assert.equal(t.store.state('experiment'), 'waiting'); await t.runner.start(t.store, 'experiment'); const b = t.last('experiment'); assert.equal(b.state, 'ready', b.note); assert.ok(b.results.every((r) => r.pass), JSON.stringify(b.results));
  assert.equal(t.store.made('experiment', 'draft')['program.py']!.toString(), text); assert.equal(t.asked.filter((x) => x.kind === 'program').length, 1, 'only the checker writes another one'); const second = t.asked.find((x) => x.kind === 'program')!; assert.equal(second.who, 'codex'); assert.ok(!second.prompt.includes('groupby')); assert.match(second.prompt, /Adams,moved/);
  assert.throws(() => t.store.change([{ do: 'add', id: 'c2', set: step({ name: 'Other', needs: ['question'], format: 'code' }) }, { do: 'change', id: 'experiment', set: { needs: ['code', 'c2'] } }]), /only one program/);
});

test('an approved program that stops goes back to its author, and runs again once it is approved', { skip }, async () => {
  const t = apart({ code: [{ program: `${FIRST}\nboom` }, { program: FIRST }] }); await t.runner.start(t.store, 'code'); t.store.approve('code', t.last('code').sha!); await t.runner.start(t.store, 'experiment'); assert.equal(t.last('experiment').state, 'failed'); assert.match(t.last('experiment').note, /approved program stopped with an error\. Claude Test 1 can correct it in Code/); assert.equal(t.last('experiment').tryNo, 1);
  t.runner.correct(t.store, 'experiment'); await t.idle(); assert.match(t.asked.findLast((x) => x.kind === 'packages')!.prompt, /NameError: name 'boom'/); assert.equal(t.store.state('code'), 'needs-you'); assert.ok(t.store.queue.has('experiment')); assert.ok(!t.store.project.attempts.experiment, 'nothing runs before you approve');
  t.store.approve('code', t.last('code').sha!); t.runner.advance(t.store); await t.idle(); assert.equal(t.last('experiment').state, 'ready', t.last('experiment').note); assert.throws(() => t.runner.correct(t.store, 'experiment'), /no error/);
});

test('when the data changed, a program from a step of its own and its report start from what was approved', { skip }, async () => {
  const say: Parameters<typeof setup>[0] = {}, t = apart(say), csv = t.store.project.steps.find((x) => x.file === 'attendance.csv')!.id; await t.runner.start(t.store, 'code'); t.store.approve('code', t.last('code').sha!); await t.runner.start(t.store, 'experiment'); t.store.approve('experiment', t.last('experiment').sha!); t.asked.length = 0;
  say.report = [REPORT.replace('2.0', '3.0').replace('1.6', '2.6')]; writeFileSync(t.store.at(t.store.step(csv)), DATA.replace('92.0', '95.0')); t.store.useMine(csv); await t.runner.start(t.store, 'code'); assert.deepEqual(t.last('code').updates, [csv]);
  const p = t.asked.find((x) => x.kind === 'packages')!.prompt; assert.match(p, /\+ Adams,moved,90\.0,95\.0[\s\S]*hand it over unchanged/); assert.ok(p.includes(FIRST.trim()), 'the approved program is there'); t.store.approve('code', t.last('code').sha!);
  await t.runner.start(t.store, 'experiment'); const b = t.last('experiment'); assert.equal(b.state, 'ready', b.note); assert.ok(b.results.every((r) => r.pass), JSON.stringify(b.results)); assert.ok(b.updates?.includes('code')); assert.match(b.results[0]!.reason, /^It calculated 2 numbers/);
  const r = t.asked.filter((x) => x.kind === 'report'); assert.equal(r.length, 1); assert.match(r[0]!.prompt, /Your last report was:[\s\S]*Attendance rose/); assert.ok(!r[0]!.prompt.includes('In misses'), 'nobody but the person changes this program');
});

test('the folder with the program gives the approved numbers again, without Trellis', { skip }, async () => {
  const t = apart(); await t.runner.start(t.store, 'code'); t.store.approve('code', t.last('code').sha!); assert.ok(existsSync(join(t.store.folder, 'code/trellis.py')), 'the program finds its helper beside it'); assert.deepEqual(t.store.others(), []);
  assert.match(execFileSync(join(process.env.TRELLIS_PYTHON!, 'bin/python'), ['-B', '../code/Code.py'], { cwd: join(t.store.folder, 'data') }).toString(), /moved_change = 2\.0/);
  const copy = t.store.versionFolder('code', 1);
  assert.equal(readFileSync(join(copy, 'attendance.csv'), 'utf8'), DATA);
  assert.match(execFileSync(join(process.env.TRELLIS_PYTHON!, 'bin/python'), ['-B', 'Code.py'], { cwd: copy }).toString(), /moved_change = 2\.0/);
  assert.ok(!('expected-results.json' in kit(t.store, 'code')), 'nothing is approved yet'); await t.runner.start(t.store, 'experiment'); t.store.approve('experiment', t.last('experiment').sha!);
  const dir = mkdtempSync(join(tmpdir(), 'trellis-fresh-')), files = kit(t.store, 'code'); for (const [f, d] of Object.entries(files)) writeFileSync(join(dir, f), d); assert.match(files['requirements.txt']!.toString(), /^numpy==[\d.]+\n/); assert.match(files['How-to-run-it.txt']!.toString(), /compared with the new ones/);
  const again = () => execFileSync(join(process.env.TRELLIS_PYTHON!, 'bin/python'), ['-B', 'run.py'], { cwd: dir }).toString(); assert.match(again(), /2 of 2 numbers agree with the approved ones/);
  const want = JSON.parse(files['expected-results.json']!.toString()); want.values[0].value = 9; writeFileSync(join(dir, 'expected-results.json'), JSON.stringify(want)); assert.match(again(), /1 of 2 numbers agree with the approved ones\.\nmoved_change was 9 and is now 2\.0/);
});

test('a program for your own hardware runs there, and its results come back', { skip }, async () => {
  const t = apart({ code: [{ runs: 'own_hardware', packages: 'torch==2.9' }] }); t.runner.go(t.store); await t.idle(); t.store.approve('code', t.last('code').sha!); t.runner.advance(t.store); await t.idle();
  assert.equal(t.store.state('experiment'), 'your-turn'); assert.deepEqual(t.store.view().apart, ['experiment']); assert.throws(() => t.runner.start(t.store, 'experiment'), /your own hardware/);
  const files = kit(t.store, 'experiment'), dir = mkdtempSync(join(tmpdir(), 'trellis-kit-')); assert.deepEqual(Object.keys(files).sort(), ['Code.py', 'How-to-run-it.txt', 'attendance.csv', 'requirements.txt', 'run.py', 'trellis-run.json', 'trellis.py']); assert.match(files['How-to-run-it.txt']!.toString(), /pip install -r requirements\.txt[\s\S]*python run\.py/); assert.equal(files['requirements.txt']!.toString(), 'torch==2.9\n'); for (const [f, d] of Object.entries(files)) writeFileSync(join(dir, f), d);
  const py = () => execFileSync(join(process.env.TRELLIS_PYTHON!, 'bin/python'), ['-B', 'run.py'], { cwd: dir, stdio: 'pipe' }).toString(); assert.match(py(), /Choose this file in Trellis/); const back = readFileSync(join(dir, RESULTS));
  t.runner.bring(t.store, 'experiment', back); await t.idle(); const a = t.last('experiment'); assert.equal(a.state, 'ready', a.note); assert.deepEqual(a.results.slice(0, 3).map((r) => r.check), ['The results come from the program you approved', 'A second program gets the same numbers', 'Every number agrees with what was calculated']); assert.match(a.results[0]!.reason, /run \d{8}-\d{6}-\w{8} ended without an error[\s\S]*Darwin arm64, \d+ cores\), so Trellis did not see it run/); assert.deepEqual(a.results.slice(0, 2).map(verdict), ['passed', 'unchecked']); assert.match(a.results[1]!.reason, /nobody has calculated/); assert.equal(t.asked.filter((x) => x.kind === 'program').length, 0);
  const marks = evidence(t.store, 'experiment', 'draft')!.blocks.flatMap((b) => b.marks); assert.ok(marks.some((m) => m.kind === 'reviewed' && /own hardware\. Nobody calculated it a second time/.test(m.says)) && !marks.some((m) => m.kind === 'computed'));
  t.runner.revise(t.store, 'experiment', 'Shorter, please.'); await t.idle(); assert.equal(t.last('experiment').state, 'ready', 'the results are still here'); assert.deepEqual(Object.keys(t.store.made('experiment', 'draft')).sort(), ['change.pdf', 'change.png', 'program.py', 'results.json', 'trellis.py']);
  const made = JSON.parse(back.toString()), order = JSON.parse(files['trellis-run.json']!.toString()), but = (x: object) => Buffer.from(JSON.stringify({ ...made, ...x })), one = made.values[0], bare = ({ meaning: _, ...x }: Value) => x;
  for (const [d, why] of [[Buffer.from('x'), /not a file with results/], [but({ format: 'other' }), /not a file with results/], [but({ format: 'trellis-results' }), /older version/], [but({ values: [] }), /no number/], [but({ figures: [{ name: '../x', caption: 'c' }] }), /Figure 1 \(\.\.\/x\): its name may/], [but({ figures: [{ ...made.figures[0], png: Buffer.from('<svg>').toString('base64') }] }), /figure change is missing/],
    [but({ values: [one, one] }), /Number 2 \(moved_change\): this name is there twice/], [but({ values: [{ value: 3 }] }), /Number 1 has no name/], [but({ values: [one, bare({ ...one, name: 'b' })] }), /Number 2 \(b\) has no meaning/], [but({ values: [{ ...one, value: '2' }] }), /\(moved_change\): its value is not a number/], [but({ values: [{ ...one, condition: 5 }] }), /its condition is not text/],
    [but({ state: 'running' }), /has not finished/], [but({ exit: 1 }), /has not finished/], [but({ ended: undefined }), /does not say “ended”/], [but({ order: 'x' }), /another program or other files/], [but({ program: 'print(1)' }), /not the one you approved/], [but({ inputs: { 'attendance.csv': 'x' } }), /attendance\.csv was not the file/]] as const) assert.throws(() => readBrought(d, order), why);
  assert.throws(() => readBrought(back, { ...order, hands: ['moved_change', 'spread'] }), /without spread/);
});

test('only a run that ended well and handed over everything counts, however often it is run in one folder', { skip }, async () => {
  // what the program does is decided by the environment, so that the program itself stays the approved one
  const program = `import os, time
from trellis import value
# %% Hand over two numbers
# It stops where the test says.
how = os.environ.get('HOW')
if how == 'early': raise RuntimeError('no graphics card')
value('first', 1, 'The first number')
if how == 'late': raise RuntimeError('out of memory')
if how == 'exit': raise SystemExit(0)
if how == 'hard': os._exit(0)
if how == 'wait': print('waiting', flush=True); time.sleep(60)
value('second', 2, 'The second number')
`, t = apart({ code: [{ runs: 'own_hardware', packages: '', program, hands_over: ['first', 'second'] }] }); t.runner.go(t.store); await t.idle(); t.store.approve('code', t.last('code').sha!);
  const dir = mkdtempSync(join(tmpdir(), 'trellis-four-')), at = join(dir, RESULTS), there = () => existsSync(at), runs = () => readdirSync(join(dir, 'runs')).sort(); for (const [f, d] of Object.entries(kit(t.store, 'experiment'))) writeFileSync(join(dir, f), d); const order = JSON.parse(readFileSync(join(dir, 'trellis-run.json'), 'utf8'));
  const start = (how: string) => spawn(join(process.env.TRELLIS_PYTHON!, 'bin/python'), ['-B', 'run.py'], { cwd: dir, env: { ...process.env, HOW: how }, stdio: ['ignore', 'pipe', 'pipe'] }), ends = (p: ReturnType<typeof start>) => new Promise<number | null>((r) => p.on('close', r)), seen = new Set<string>(), record = () => { const r = runs().find((x) => !seen.has(x))!; seen.add(r); return JSON.parse(readFileSync(join(dir, 'runs', r, 'run.json'), 'utf8')); };
  assert.equal(await ends(start('')), 0); assert.ok(there()); assert.equal(record().state, 'complete'); const good = readFileSync(at); assert.ok(!('stopped' in readBrought(good, order)));
  for (const [how, why] of [['late', /out of memory[\s\S]*code 1/], ['early', /no graphics card/], ['exit', /without second/], ['hard', /without handing over/]] as const) { assert.equal(await ends(start(how)), 1, how); assert.ok(!there(), `${how}: neither its own results nor the old ones are there`); const r = record(); assert.equal(r.state, 'failed'); assert.match(r.error, why); const got = readBrought(Buffer.from(JSON.stringify(r)), order); assert.ok('stopped' in got); }
  const p = start('wait'); await new Promise<void>((r) => p.stdout.on('data', (d) => String(d).includes('waiting') && r())); p.kill('SIGTERM'); assert.equal(await ends(p), 1); assert.ok(!there()); assert.equal(record().state, 'interrupted');
  assert.equal(runs().length, 6, 'every try is kept'); assert.ok(runs().some((r) => existsSync(join(dir, 'runs', r, RESULTS)))); assert.equal(await ends(start('')), 0); record(); assert.ok(there()); assert.notEqual(JSON.parse(readFileSync(at, 'utf8')).id, JSON.parse(good.toString()).id);
  // a run that stopped brings its message, and nothing else
  t.runner.advance(t.store); const bad = runs().map((r) => readFileSync(join(dir, 'runs', r, 'run.json'))).find((r) => r.includes('out of memory'))!; t.runner.bring(t.store, 'experiment', bad); assert.equal(t.last('experiment').state, 'failed'); assert.match(t.last('experiment').results[0]!.quote!, /out of memory/); assert.equal(t.store.current('experiment'), undefined); t.runner.correct(t.store, 'experiment'); await t.idle(); assert.match(t.asked.findLast((x) => x.kind === 'packages')!.prompt, /out of memory/);
  writeFileSync(join(dir, 'attendance.csv'), 'other'); assert.equal(await ends(start('')), 1); assert.match(record().error, /attendance\.csv is not the file that Trellis saved/); assert.ok(!there());
});

const VALUES: Value[] = [{ name: 'new', value: 90, meaning: 'Share of tests that passed', metric: 'pass rate', unit: '%', condition: 'new method', baseline: 'old method', outcome: 'met the target' }, { name: 'old', value: 70, meaning: 'Share of tests that passed', metric: 'pass rate', unit: '%', condition: 'old method', outcome: 'missed the target' }, { name: 'gap', value: 20, meaning: 'Difference', metric: 'gap', condition: 'new method', baseline: 'old method' }];
test('a number has to be said of the condition and the outcome it was calculated for', () => {
  const m = (t: string, tex = false) => { const r = checkMeant(t, VALUES, tex); return [verdict(r), r.seen!.compared, r.seen!.of]; };
  assert.deepEqual(m('The new method passed 90% of the tests, and the old method 70%.'), ['passed', 2, 2]);
  for (const t of ['It was 90% with the new method and 70% with the old method.', 'The new method and the old method passed 90% and 70%, respectively.', '| Method | Rate |\n|---|---|\n| New method | 90% |\n| Old method | 70% |', '| | New method | Old method |\n|---|---|---|\n| Rate | 90% | 70% |', 'The new method met the target. The old method did not meet it.']) assert.deepEqual(m(t), ['passed', 2, 2], t);
  assert.deepEqual(m('\\begin{document}\\begin{tabular}{lr}Method & Rate \\\\ New method & 90\\% \\\\ Old method & 70\\% \\\\\\end{tabular}\\end{document}', true), ['passed', 2, 2]);
  for (const t of ['The new method passed 70% of the tests, and the old method 90%.', 'It was 70% with the new method and 90% with the old method.', '| Method | Rate |\n|---|---|\n| New method | 70% |\n| Old method | 90% |']) assert.deepEqual(m(t), ['failed', 0, 2], t);
  for (const t of ['The new method passed 90% but did not meet the target.', 'The old method passed 70% and met the target.', 'The old method met the target.', 'The new method was 20.0% lower than the old method did before.', 'The new method passed 70%.']) assert.equal(m(t)[0], 'failed', t);
  assert.equal(checkNumbers('The new method passed 83%.', [{ file: 'r', text: '', values: VALUES }]).pass, false); assert.deepEqual(m('About 90% passed.'), ['unchecked', 0, 1]); assert.deepEqual(m('Nothing here.'), ['unchecked', 0, 0]); assert.deepEqual(m('The new method passed 90%, compared with 70% before.'), ['partly', 1, 2]);
});

test('nothing that compared nothing is called passed', () => {
  const r = (pass: boolean, compared?: number, of = 0): Result => ({ check: 'c', by: 'program', pass, reason: '', ...(compared === undefined ? {} : { seen: { compared, of } }) });
  assert.deepEqual([r(true), r(true, 2, 2), r(true, 1, 2), r(true, 0, 2), r(true, 0, 0), r(false, 2, 3)].map(verdict), ['passed', 'passed', 'partly', 'unchecked', 'unchecked', 'failed']); assert.equal(verdict({ ...r(true), reason: 'It quotes nothing, so there was nothing to compare.' }), 'unchecked', 'also in projects from before');
  assert.equal(tally([r(true), r(true, 2, 2)]), 'All 2 checks passed.'); assert.equal(tally([r(true), r(true, 0, 0), r(true, 0, 3), r(true, 1, 2)]), '1 check passed, 1 was only partially verified, 1 could not be checked, 1 had nothing to check.'); assert.equal(tally([r(false), r(true)]), '1 check failed, 1 passed.'); assert.equal(tally([r(true, 0, 0)]), '1 had nothing to check.');
});

test('the plan, the program and its check are held to the same rules, and a conflict is named before anything runs', { skip }, async () => {
  const t = setup({ paper: 'Compare both groups.', code: [{ conflicts: [{ asked: 'write a CSV file', rule: 'only numbers and figures are kept.', done: 'it hands over the numbers' }, { asked: '', rule: 'x', done: '' }] }] }); t.store.change([{ do: 'add', id: 'plan', set: step({ name: 'Research plan', needs: ['question'], lock: true, worker: codex, checker: claude }) }, { do: 'add', id: 'code', set: step({ name: 'Code', format: 'code', needs: ['plan', 'attendance'], auto: true }) }]);
  const id = (n: string) => t.store.project.steps.find((s) => s.name === n)!.id, plan = id('Research plan'); assert.ok(plansProgram(t.store.step(plan), t.store.project.steps)); assert.ok(!plansProgram(t.store.step(t.id), t.store.project.steps)); assert.ok(RULES.includes(HELPER_API)); const last = (s: string) => t.store.project.attempts[s]!;
  await t.runner.start(t.store, plan); const of = (k: string) => t.asked.filter((x) => x.kind === k).at(-1)!.prompt; assert.ok(of('document').includes(RULES), 'who plans is told the rules'); assert.ok(of('checks').includes(RULES) && of('checks').includes(ALLOWED), 'and who checks the plan'); assert.ok(last(plan).results.some((r) => r.check === ALLOWED));
  t.store.approve(plan, last(plan).sha!); await t.runner.start(t.store, id('Code')); assert.ok(of('packages').includes(HELPER_API)); assert.ok(of('checks').includes(RULES)); const { differs } = readCode(t.store.draft(id('Code'))); assert.deepEqual(differs, ['The plan asks for this: write a CSV file. Against it: only numbers and figures are kept. The program does this instead: it hands over the numbers.']);
  assert.equal(t.store.state(id('Code')), 'needs-you', 'it waits for you, although it was set to go on'); assert.ok(last(id('Code')).results.every((r) => r.pass), JSON.stringify(last(id('Code')).results));
  assert.deepEqual(readCode(writeCode({ says: 's', apart: false, packages: '', hands: [], differs: ['C:\\x "a" """b"""', 'two\nlines'] }, 'x')).differs, ['C:\\x "a" \'\'\'b\'\'\'', 'two lines']);
});

test('if the second agent fails, it alone is asked again, and the report is not lost', { skip }, async () => {
  for (const [fails, came] of [[1, 'passed'], [9, 'failed']] as const) {
    const t = setup(); let left: number = fails; const c = (t.runner as unknown as { agents: Agents }).agents.codex!, ask = c.ask.bind(c); c.ask = async (j) => { if (JSON.stringify(j.schema).includes('"program"') && left-- > 0) throw new Plain('Codex is busy.'); return ask(j); };
    t.store.change([{ do: 'change', id: t.id, set: { tries: 1 } }]); await t.runner.start(t.store, t.id); assert.equal(t.asked.filter((x) => x.kind === 'report').length, 1); const r = t.done().results[1]!; assert.equal(verdict(r), came); if (fails === 9) assert.match(r.reason, /Codex Test 1 did not answer, also when it was asked again/); assert.equal(t.done().state, 'ready');
  }
});

test('agents are told exactly the functions that the helper has', () => { const said = [...HELPER_API.matchAll(/^(\w+\(.*\))$/gm)].map((m) => m[1]!).slice(0, 3); assert.deepEqual(said, [...helper.matchAll(/^def ([a-z]\w*\(.*\)):/gm)].map((m) => m[1])); assert.equal(orderOf('a', { file: 'x', text: 'y' }, [], []).id, orderOf('a', { file: 'x', text: 'y' }, [], []).id); });

test('results you brought stay when you ask only for a change, also if Trellis could run the program', { skip }, async () => {
  const t = apart(); await t.runner.start(t.store, 'code'); t.store.approve('code', t.last('code').sha!); const dir = mkdtempSync(join(tmpdir(), 'trellis-kit-')); for (const [f, d] of Object.entries(kit(t.store, 'experiment'))) writeFileSync(join(dir, f), d);
  execFileSync(join(process.env.TRELLIS_PYTHON!, 'bin/python'), ['-B', 'run.py'], { cwd: dir, stdio: 'pipe' }); t.runner.bring(t.store, 'experiment', readFileSync(join(dir, RESULTS))); await t.idle(); assert.ok(t.last('experiment').results.every((r) => r.pass), JSON.stringify(t.last('experiment').results)); assert.ok(t.store.made('experiment', 'draft')['second-program.py'], 'the checker still writes one of its own');
  const on = () => 'on' in JSON.parse(t.store.made('experiment', 'draft')['results.json']!.toString()); assert.ok(on()); t.runner.revise(t.store, 'experiment', 'Shorter, please.'); await t.idle(); assert.equal(t.last('experiment').state, 'ready', t.last('experiment').note); assert.ok(on()); await t.runner.start(t.store, 'experiment'); assert.ok(!on(), 'run again means here');
});

test('a program explains itself: its stages, what goes in and what comes out', () => {
  const text = writeCode({ says: 'It reads "old.csv".', apart: false, packages: '', hands: ['gain', 'late'], differs: [] }, `from trellis import (value,
    figure as f)
import trellis, numpy as np
# %% Read the "data"
# Rows without a date
# are left out.
# Plan: compare the
# mean change
# Plan: “Six schools”

d = open('in/a b.csv').read(); note = """
# %% this is text, not a stage
x = 1
"""
# %% Hand over
# It gives the numbers.
trellis.value('gain', max(1, 2), "It's (b, c) " 'of all\\n rows', unit='points')
for g in 'ab': value(f'{g}_x', 1, f'Mean of {g}')
trellis.figure(fig, caption='One, two', name="plot"); np.value('no', 1, 'x'); trellis.rules('All rows.') # value('no2', 1, 'x')`), { stages, loose } = readStages(text);
  assert.equal(loose, undefined); assert.deepEqual(stages.map(({ title, says, plan }) => ({ title, says, plan })), [{ title: 'Read the "data"', says: 'Rows without a date are left out.', plan: ['compare the mean change', 'Six schools'] }, { title: 'Hand over', says: 'It gives the numbers.', plan: [] }]);
  for (const s of stages) assert.equal(text.split('\n')[s.from - 1], s.code.split('\n')[0]); assert.match(stages[0]!.code, /^d = open[\s\S]*x = 1\n"""$/);
  assert.deepEqual(readResults(text), { values: [{ name: 'gain', meaning: "It's (b, c) of all rows" }], figures: [{ name: 'plot', meaning: 'One, two' }], rules: ['All rows.'], open: ['late'] }); assert.deepEqual(opened(text, ['a b.csv', 'old.csv', 'c.csv']), ['a b.csv']);
  const src = [{ file: 'Plan.md', text: 'We *compare* the mean change. Six schools take part.' }], ok = checkStages(text, src); assert.ok(ok.pass, ok.reason);
  const bad = (p: string, why: RegExp) => { const r = checkStages(writeCode({ says: 's', apart: false, packages: '', hands: [], differs: [] }, p), src); assert.ok(!r.pass, p); assert.match(r.reason, why); };
  bad('x = 1', /not divided/); bad('import os\nx = 1\n# %% A\n# b\ny = 1', /^Line \d+ stands before/); bad('# %% A\nx = 1', /Stage 1 has no description/); bad('# %% A\n# b\n# %% B\n# c\nx = 1', /Stage 1 has no code/); bad('# %%\n# b\nx = 1', /Stage 1 has no title/); bad('# %% A\n# b\n# Plan: seven schools\nx = 1', /none of its files/);
  assert.equal(readStages(writeCode({ says: 's', apart: false, packages: '', hands: [], differs: [] }, 'import os\nx = 1\n# %% A\n# b\ny = 1')).loose! , 7);
});

test('the stages of a program are compared with its code and with the plan', { skip }, async () => {
  const none = FIRST.replace(/^# .*\n/gm, ''), t = setup({ paper: 'Compare both groups.', code: [{ program: none }, { program: FIRST.replace('mean change.\nfig', 'mean change.\n# Plan: compare both groups\nfig') }, { program: FIRST }] }); t.store.change([{ do: 'add', id: 'plan', set: step({ name: 'Research plan', needs: ['question'], lock: true, worker: codex, checker: claude }) }, { do: 'add', id: 'code', set: step({ name: 'Code', format: 'code', needs: ['plan', 'attendance'], checks: [] }) }]);
  const id = (n: string) => t.store.project.steps.find((s) => s.name === n)!.id, last = (s: string) => t.store.project.attempts[s]!; await t.runner.start(t.store, id('Research plan')); t.store.approve(id('Research plan'), last(id('Research plan')).sha!); await t.runner.start(t.store, id('Code'));
  const a = last(id('Code')), asked = t.asked.filter((x) => x.kind === 'checks').at(-1)!.prompt; assert.equal(a.tryNo, 2, 'a program without stages goes back'); assert.ok(a.results.every((r) => r.pass), JSON.stringify(a.results)); assert.ok([STAGED, DESCRIBED, COVERED].every((c) => a.results.some((r) => r.check === c))); assert.match(asked, /name each missing part/); assert.match(t.asked.filter((x) => x.kind === 'packages')[1]!.prompt, /not divided into stages/);
  // new checks on a program from before: it is not held to what nobody asked of it
  const o = apart({ code: [{ program: none }] }); o.store.change([{ do: 'change', id: 'code', set: { tries: 1 } }]); await o.runner.start(o.store, 'code'); o.store.approve('code', o.last('code').sha!, 'From before.'); o.store.change([{ do: 'change', id: 'code', set: { checks: ['It is short'] } }]); assert.deepEqual(o.store.view().tryable, ['code']); await o.runner.start(o.store, 'code', true);
  const now = o.store.project.attempts.code?.results ?? o.store.current('code')!.results; assert.ok(now.some((r) => r.check === 'It is short')); assert.ok(!now.some((r) => [STAGED, DESCRIBED].includes(r.check)), JSON.stringify(now));
});

test('a program is read before anyone approves it', { skip }, async () => {
  const look = (p: string, own = false, hands: string[] = []) => lookAtProgram(writeCode({ says: 'A """quote""" and C:\\new', apart: own, packages: '', hands, differs: [] }, p), own, quiet, soon()), use = 'from trellis import value\n';
  const calls = [["value('a', 1)", /line \d+, value\(\): missing a required argument: 'meaning'/], ["value('a', 1, 'x', units='kg')", /unexpected keyword argument 'units'/], ["import trellis; trellis.table('a')", /trellis has no table/], ["from trellis import save", /trellis has no save/], ["value('a', 1, 'x')", /says that it hands over b, but/, ['a', 'b']], ["value('a', 1, 'x'); value('c', 1, 'x')", /hands over c, which its list/, ['a']]] as const;
  for (const [r, why] of (await Promise.all(calls.map(([p, why, hands]) => look(`${use}${p}`, false, [...(hands ?? [])]).then((r) => [r, why] as const))))) { assert.ok(!r.pass); assert.match(r.reason, why); } assert.ok((await look(`${use}for n in 'ab': value(n, 1, 'x')`, false, ['a', 'b'])).pass, 'names made while it runs are checked when it has run');
  const [ok, wrong, none, there, own] = await Promise.all([look(`${use}import numpy.linalg, json\nopen('never', 'w')`), look(`${use}x = (`), look('print(1)'), look(`${use}import torch`), look(`${use}import torch`, true)]);
  assert.ok(ok.pass, ok.reason); assert.match(wrong.reason, /mistake in line \d+/); assert.match(none.reason, /hands over no results/); assert.ok(!there.pass); assert.match(there.reason, /uses torch, which is not/); assert.ok(own.pass); assert.match(own.reason, /needs torch/);
  assert.equal(readCode(writeCode({ says: 'C:\\new', apart: true, packages: 'a b', hands: ['a'], differs: ['It asks for C:\\x.', 'b'] }, 'x')).says, 'C:\\new');
});

test('a share that is compared with another is not taken for a difference', () => {
  const at = (name: string, value: number, condition: string, baseline: string) => ({ name, value, meaning: 'Fraction of the simulated groups with a shared birthday, 0.5 or more after the change', unit: 'probability', condition, baseline }), v = [at('p_star', 0.5075, 'at 23 people', 'at 22 people'), at('p_prev', 0.4758, 'at 22 people', 'at 23 people'), { name: 'gain', value: 1.6, meaning: 'Moved minus stayed', condition: 'moved', baseline: 'stayed' }];
  const m = (t: string) => { const r = checkMeant(t, v); return [verdict(r), r.seen!.compared, r.seen!.of]; };
  assert.deepEqual(m('At 22 people, the share was 0.4758, below one half.'), ['passed', 1, 1]); assert.deepEqual(m('At 22 people, the share was 0.4758, above 0.4.'), ['unchecked', 0, 1], 'the target is another one, so it stays open');
  v.push({ ...at('error', 0.0016, 'at 23 people', ''), meaning: 'Its standard error' }); assert.deepEqual(m('At 22 people, the share was 0.4758, below one half.'), ['unchecked', 0, 1], 'it is not clear which number is meant');
  assert.deepEqual(m('Schools that moved gained 1.6 points more.'), ['passed', 1, 1]); assert.deepEqual(m('Schools that moved had 1.6 points less.'), ['failed', 0, 1]);
});

test('a signed result cannot change direction or units in the report or its summary', { skip }, async () => {
  const first = `from trellis import value
value('change', 9.5 - 12, 'Treatment minus control latency', metric='change', unit='ms', condition='Treatment', baseline='Control')`;
  const wrong = 'Treatment latency change was +2.5 seconds.';
  const t = setup({ first: [first], second: first.replace('9.5 - 12', 'sum([-12, 9.5])'), report: [wrong], paper: wrong });
  await t.runner.start(t.store, t.id);
  const check = (id: string) => {
    const a = t.store.project.attempts[id]!;
    assert.equal(a.state, 'ready', a.note);
    assert.deepEqual(a.results.filter((r) => r.by === 'program' && !r.pass).map((r) => r.check), [NUMBERS, MEANT]);
    const mark = evidence(t.store, id, 'draft')!.blocks[0]!.marks[0]!;
    assert.equal(mark.kind, 'unverified');
    assert.match(mark.says, /sign or unit/);
    assert.throws(() => t.store.approve(id, a.sha!), /Say why/);
  };
  check(t.id);
  t.store.approve(t.id, t.done().sha!, 'Deliberately retaining a bad example for the downstream check.');
  t.store.change([{ do: 'add', id: 'summary', set: step({ name: 'Summary', needs: [t.id], worker: codex, checker: claude }) }]);
  await t.runner.start(t.store, 'summary');
  check('summary');
});

test('recalculation distinguishes incompatible units and accepts aliases', () => {
  const result = { name: 'delta', meaning: 'Change in latency', value: -2, unit: 'ms' };
  const same = (unit: string) => compare([result], [{ ...result, unit }], 'Checker');
  assert.ok(same('milliseconds').pass);
  assert.equal(same('seconds').pass, false);
  const source = [{ file: 'Analysis.md', text: '', values: [result] }];
  assert.ok(checkNumbers('Change was −2 milliseconds.', source).pass);
  for (const claim of ['Change was +2 ms.', 'Change was −2 seconds.']) assert.equal(checkNumbers(claim, source).pass, false);
  const costs = [{ file: 'Costs.md', text: '', values: [{ ...result, unit: 'USD', value: 2500000 }] }];
  assert.ok(checkNumbers('Costs were $2.5 million.', costs).pass);
  assert.equal(checkNumbers('Costs were $2.5 billion.', costs).pass, false);
});

test('a result cannot be reassigned to a different site or corroborated by a mistaken summary', () => {
  const values = [{ name: 'latency', condition: 'Site A', value: -2.51, unit: 'ms', meaning: 'Latency change' }];
  for (const text of ['Site B changed by −2.5 ms.', 'Site A changed by +2.5 ms.', 'Site A changed by −2.5 seconds.']) {
    assert.equal(checkNumbers(text, [{ file: 'Analysis.md', text, values }]).pass, false, text);
    assert.equal(checkMeant(text, values).pass, false, text);
  }
  assert.ok(checkNumbers('Site A changed by −2.5 ms.', [{ file: 'Analysis.md', text: '', values }]).pass);
});

test('a second program that rounds as the rules say agrees, and a different number does not', () => {
  const v = (value: number, meaning = 'Change at Site A.') => [{ name: 'change_a', value, meaning }], rule = 'Changes are rounded to one decimal place in the report.', ok = (a: number, b: number, rules = rule, meaning?: string) => compare(v(a, meaning), v(b), 'Codex', rules).pass;
  assert.ok(ok(-2.51, -2.5)); assert.ok(ok(2.5, 2.51), 'whichever of the two is rounded'); assert.ok(ok(-2.51, -2.5, '', 'Change, rounded to one decimal place.'));
  assert.match(compare(v(-2.51), v(-2.5), 'Codex', rule).reason, /after rounding.*change_a/, 'the person is told');
  assert.doesNotMatch(compare(v(-2.51), v(-2.51), 'Codex', rule).reason, /rounding/);
  assert.ok(!ok(-2.51, -2.5, ''), 'nothing was said about rounding'); assert.ok(!ok(-2.51, 2.5)); assert.ok(!ok(-2.56, -2.5)); assert.ok(!ok(-2.51, -2.4));
  assert.ok(!ok(2.51, 3), 'a whole number can be a count'); assert.ok(!ok(0.049, 0.1), 'one digit says too little'); assert.ok(!ok(0.0449, 0.04));
});

test('the second program is told not to round', async () => {
  const s = setup(); await s.runner.start(s.store, s.id);
  assert.match(s.asked.find((x) => x.prompt.includes('Write your own program that calculates each of them again'))!.prompt, /full number, never a rounded one/);
});
