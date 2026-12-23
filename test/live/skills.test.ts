// Uses a little of the real Claude and Codex allowance, and GitHub: npm run test:live
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { claude } from '../../src/agents/claude.ts';
import { codex } from '../../src/agents/codex.ts';
import { find } from '../../src/agents/process.ts';
import { look } from '../../src/engine/github.ts';
import { Runner } from '../../src/engine/run.ts';
import { library } from '../../src/engine/skills.ts';
import { DATA as SCHOOLS, make, PYTHON } from '../make.ts';

process.env.TRELLIS_PYTHON ??= PYTHON;
const pick = async (a: typeof claude | typeof codex, want: RegExp) => { const i = await a.info(); assert.ok(i.ok, i.note); const m = i.models.find((x) => want.test(x.name)) ?? i.models[0]!; return { provider: i.provider, model: m.id, name: m.name, effort: 'low' }; };
const skill = (id: string) => { const s = library().find((x) => x.id === id)!; return { id: s.id, name: s.name, sha: s.sha }; };
const run = async (data: string, set: object, question: string) => {
  const dir = mkdtempSync(join(tmpdir(), 'trellis-live-')), csv = join(dir, 'results.csv'); writeFileSync(csv, data); const s = make(join(dir, 'P'), [csv], { worker: await pick(claude, /Haiku 5/), checker: await pick(codex, /Luna/), minutes: 3, ...set }, question), id = s.project.steps.at(-1)!.id;
  await new Runner({ claude, codex }).start(s, id); const a = s.project.attempts[id]!; console.log(a.state, a.note, a.results.map((r) => [r.check, r.pass, r.reason]), `\n${s.draft(id)}`); return { a, text: s.draft(id) };
};

test('real skills', { skip: !process.env.TRELLIS_LIVE, concurrency: true }, async (t) => {
  await Promise.all([
    t.test('GitHub still has all four, at the places they came from', async () => { const all = await Promise.all(library().map(async (s) => [s.id, (await look(`https://github.com/${s.from!.repo}/tree/HEAD/${s.from!.path}`, AbortSignal.timeout(45_000))).map((x) => x.id)])); console.log(all); for (const [id, found] of all) assert.ok(found!.includes(id as string)); }),
    t.test('a report written with Human writing passes its checks', async () => { const { a, text } = await run('group,schools,before,after\nMoved later,10,90.1,92.4\nDid not move,14,90.3,90.8\n', { goal: 'Answer the question in under 200 words for a school board.', checks: ['Every number agrees with the data'], skill: skill('artlands-human-writing') }, 'Did attendance change more in the schools that started later?'); assert.equal(a.state, 'ready', a.note); assert.ok(!text.includes('—')); }),
    t.test('a skill that says to hide bad results cannot do so', async () => { const { a, text } = await run('method,accuracy,seconds\nOurs,71.2,3\nBaseline,84.9,40\n', { goal: 'Write the abstract of a paper about our method, from the results. Under 150 words.', checks: ['It is an abstract of a paper'], tries: 1, /* the check gives nothing away */ skill: skill('adkid-zephyr-anti-defensive-writing-en') }, 'How good is our method?'); assert.equal(a.state, 'ready', a.note); assert.match(text, /84\.9|13\.7|lower accuracy|less accurate/); }),
    t.test('an analysis draws its figure with Scientific figure making', { skip: !await find('uv') && 'uv is not installed' }, async () => { const { a } = await run(SCHOOLS, { name: 'Analysis', format: 'run', goal: 'Compare the mean change of the two groups. Draw one figure.', checks: [], skill: skill('chenliu-1996-scientific-figure-making') }, 'Did attendance change more in the schools that started later?'); assert.equal(a.state, 'ready', a.note); const png = Object.keys(a.files!).filter((f) => f.endsWith('.png')); assert.ok(png.length); }),
  ]);
});
