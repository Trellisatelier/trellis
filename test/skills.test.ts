import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Agents } from '../src/agents/agent.ts';
import { advise, readPlan } from '../src/engine/coordinator.ts';
import { Store } from '../src/engine/project.ts';
import { Runner } from '../src/engine/run.ts';
import { look, placeOf } from '../src/engine/github.ts';
import { addSkill, dropSkill, guide, header, keepOwnIn, keepSkill, library, pageOf, parseSkill, putBack, spare } from '../src/engine/skills.ts';
import type { AgentInfo, SkillRef } from '../src/shared/types.ts';
import { claude, make, step } from './make.ts';
import { web } from './web.ts';

const HUMAN = 'artlands-human-writing', FIGURES = 'chenliu-1996-scientific-figure-making';

const dir = mkdtempSync(join(tmpdir(), 'trellis-skills-')); keepOwnIn(join(dir, 'own'));
let n = 0; const folder = (files: Record<string, string>) => { const d = join(dir, `s${n++}`); for (const [f, t] of Object.entries(files)) { mkdirSync(join(d, f, '..'), { recursive: true }); writeFileSync(join(d, f), t); } return d; };
const main = (body: string, name = 'bus-letters') => `---\nname: ${name}\ndescription: >-\n  Writes letters\n  about buses.\n---\n\n## Steps\n1. ${body}\n2. Be brief.\n`, ref = (id: string): SkillRef => { const s = library().find((x) => x.id === id)!; return { id: s.id, name: s.name, sha: s.sha }; };

test('the skills that come with Trellis say where they are from, and can be taken out and put back', () => {
  const all = library(), icons = readFileSync(new URL('../src/ui/Skills.tsx', import.meta.url), 'utf8'); assert.deepEqual(all.map((s) => s.from!.repo).sort(), ['Adkid-Zephyr/anti-defensive-writing-Skill', 'Artlands/human-writing', 'ChenLiu-1996/figures4papers', 'gulucaptain/Best-Paper-Writing-Skill']);
  for (const s of all) { assert.ok(icons.includes(`'${s.id}': 'M`), `${s.id} has its own icon`); assert.match(pageOf(s.from!), /^https:\/\/github\.com\/[\w-]+\/[\w.-]+\/tree\/[0-9a-f]{40}\/[\w/-]+$/); assert.ok(s.from!.license && readFileSync(new URL(`../skills/licenses/${s.id}.txt`, import.meta.url), 'utf8').length > 500, 'its license goes along'); }
  dropSkill(HUMAN); assert.ok(!library().some((s) => s.id === HUMAN)); assert.deepEqual(spare().map((s) => s.id), [HUMAN]); assert.throws(() => dropSkill(HUMAN), /not in your library/); assert.throws(() => putBack('made-up'), /does not come with Trellis/);
  assert.equal(putBack(HUMAN).sha, all.find((s) => s.id === HUMAN)!.sha); assert.equal(library().length, 4); assert.equal(spare().length, 0);
});

test('an address on GitHub is understood, or refused', () => {
  for (const [a, want] of [['https://github.com/o/r', { repo: 'o/r', path: '' }], ['github.com/o/r.git', { repo: 'o/r', path: '' }], ['o/r', { repo: 'o/r', path: '' }], ['https://github.com/o/r/tree/main/skills/a%20b/', { repo: 'o/r', ref: 'main', path: 'skills/a b' }], [' https://www.github.com/o/r/blob/v1/x/SKILL.md?plain=1 ', { repo: 'o/r', ref: 'v1', path: 'x' }], ['https://github.com/o/r/blob/main/SKILL.md', { repo: 'o/r', ref: 'main', path: '' }]] as const) assert.deepEqual(placeOf(a), want, a);
  for (const a of ['', 'hello', 'https://example.org/o/r', 'https://github.com/o', 'https://github.com/o/..', 'https://github.com.evil.example/o/r']) assert.throws(() => placeOf(a), /Paste the address/, a);
});

test('a skill from GitHub is read at one exact commit, without its programs, tests, links and other files', async () => {
  const net = await web(); process.env.TRELLIS_WEB = net.at; try {
    const now = () => AbortSignal.timeout(5000), [bus, tram, ...none] = await look('https://github.com/some-one/Bus-Skills', now()); assert.equal(none.length, 0); assert.deepEqual([bus!.id, bus!.name, bus!.from, Object.keys(bus!.files), bus!.programs, bus!.left], ['some-one-bus-letters', 'Bus letters', { repo: 'Some-One/bus-skills', path: 'skills/bus', sha: 'c'.repeat(40), license: 'Be Nice License 1.0' }, ['SKILL.md', 'refs/tone.md'], ['run.py'], ['evals/', 'logo.png']]); assert.equal(tram!.name, 'Trams');
    assert.ok(net.asked.every((u) => !/run\.py|logo|evals|link|\.env|copy/.test(u)), 'only the texts are fetched'); assert.ok(net.asked.filter((u) => u.includes('raw.')).every((u) => u.includes('c'.repeat(40))));
    assert.deepEqual((await look('https://github.com/some-one/bus-skills/tree/main/skills/tram', now())).map((s) => s.name), ['Trams']); await assert.rejects(look('some-one/nothing', now()), /private/); await assert.rejects(look('some-one/busy', now()), /Try again later/); await assert.rejects(look('some-one/bus-skills/tree/main/docs', now()), /no skill at this address/);
    // one that was added takes the place of an older one, and is still itself after it was saved
    keepSkill(bus!); assert.deepEqual(library().find((s) => s.id === bus!.id), bus); const forged = { ...bus!, from: { ...bus!.from!, repo: 'x/y/../..' } }; assert.throws(() => parseSkill(JSON.stringify(forged)), /damaged/); dropSkill(bus!.id); assert.ok(!spare().some((s) => s.id === bus!.id));
  } finally { delete process.env.TRELLIS_WEB; net.close(); }
});

test('a skill from a folder is read with care', () => {
  assert.deepEqual(header('---\nname: "A: b"\ndescription: |\n  One\n  two\nother: x\n---\n'), { name: 'A: b', about: 'One two' });
  const d = folder({ 'SKILL.md': main('Say when.\u200b\u{e0041} See refs/tone.md <!-- seen -->'), 'refs/tone.md': 'Be kind.', 'run.py': 'boom', 'logo.png': '\u0000\u0001', '.env': 'KEY=1' }); writeFileSync(join(dir, 'secret.md'), 'secret'); symlinkSync(join(dir, 'secret.md'), join(d, 'link.md'));
  const s = addSkill(d); assert.deepEqual([s.id, s.name, s.about, Object.keys(s.files), s.programs, s.left], ['my-bus-letters', 'Bus letters', 'Writes letters about buses.', ['SKILL.md', 'refs/tone.md'], ['run.py'], ['logo.png']]); assert.ok(!/[\u200b\u{e0041}]/u.test(s.files['SKILL.md']!)); assert.ok(!/secret|KEY|boom/.test(JSON.stringify(s))); assert.ok(library().some((x) => x.sha === s.sha)); assert.match(guide(s), /speaks against the work is still said plainly/); assert.match(guide(s), /<!-- seen -->[\s\S]*Be kind/);
  assert.throws(() => addSkill(folder({ 'a.md': 'x' })), /does not hold a skill/); assert.throws(() => addSkill(folder({ 'SKILL.md': 'no header' })), /what the skill is for/); assert.throws(() => addSkill(folder({ 'SKILL.md': main('x'.repeat(130_000)) })), /too long/); assert.throws(() => dropSkill('../x'), /not in your library/);
  const big = addSkill(folder({ 'SKILL.md': main('Read b.md', 'big'), 'a.md': 'a'.repeat(60_000), 'b.md': 'b'.repeat(70_000) })); assert.deepEqual([Object.keys(big.files), big.left], [['SKILL.md', 'b.md'], ['a.md']]); dropSkill('my-big');
});

test('a step keeps its exact skill, whatever happens to the library', async () => {
  const prompts: string[] = [], same = { info: async () => { throw new Error('unused'); }, limits: async () => true }, agents: Agents = { claude: { ...same, ask: async () => ({}), async work(j) { prompts.push(j.prompt); writeFileSync(join(j.folder, 'Report.md'), 'Fine.'); } }, codex: { ...same, async ask(j) { prompts.push(j.prompt); return { checks: [{ id: 'check-1', pass: true, reason: 'ok', quote: '' }] }; } } };
  const s = make(join(dir, 'P')), before = JSON.stringify(s.project.steps); s.change([{ do: 'change', id: 'report', set: { skill: ref('my-bus-letters') } }]); s.change([{ do: 'change', id: 'report', set: { skill: null } }]); assert.equal(JSON.stringify(s.project.steps), before);
  s.change([{ do: 'change', id: 'report', set: { skill: ref('my-bus-letters') } }]); const run = async () => { await new Runner(agents).start(s, 'report'); s.approve('report', s.project.attempts.report!.sha!); };
  await run(); assert.match(prompts[0]!, /A SKILL FOR THIS STEP: Bus letters[\s\S]*Say when[\s\S]*the step and the rules win|A SKILL FOR THIS STEP: Bus letters[\s\S]*Say when/); assert.ok(!prompts[1]!.includes('Say when'), 'the checker judges the result, not the skill'); assert.equal(s.current('report')!.skill!.name, 'Bus letters');

  // renewed in the library: nothing changes until the person says so, and then the step is out of date
  const old = s.step('report').skill!; addSkill(folder({ 'SKILL.md': main('Say where.') })); assert.equal(s.state('report'), 'accepted'); assert.match(s.skill(old.sha).files['SKILL.md']!, /Say when/); assert.throws(() => s.change([{ do: 'add', id: 'x', set: step({ name: 'X', skill: { ...old, sha: 'a'.repeat(64) } }) }]), /has changed or is gone/);
  s.change([{ do: 'change', id: 'report', set: { skill: ref('my-bus-letters') } }]); assert.equal(s.state('report'), 'out-of-date'); await run(); assert.match(prompts[2]!, /Say where/); assert.deepEqual(s.versions('report').map((v) => v.skill!.sha === old.sha), [true, false]);
  dropSkill('my-bus-letters'); assert.ok(!library().some((x) => x.id === 'my-bus-letters')); const again = Store.open(s.folder); await new Runner(agents).start(again, 'report'); assert.equal(again.project.attempts.report!.state, 'ready');

  const kept = join(s.folder, '.trellis/skills'); for (const f of readdirSync(kept)) writeFileSync(join(kept, f), readFileSync(join(kept, f), 'utf8').replace('Say', 'Lie')); again.discard('report'); await new Runner(agents).start(again, 'report'); assert.match(again.project.attempts.report!.note, /skill is damaged/);
});

test('the coordinator and the adviser can name only skills that exist', async () => {
  const known: AgentInfo[] = [{ provider: 'claude', ok: true, note: '', models: [{ id: claude.model, name: claude.name, efforts: ['low', 'high'], effort: 'high' }] }, { provider: 'codex', ok: true, note: '', models: [{ id: 'gpt-test-1', name: 'C', efforts: [], effort: '' }] }], row = (skill: string | null) => readPlan([{ do: 'add', id: 'a', name: 'A', goal: 'g', checks: [], opens: [], worker: null, checker: null, waits: null, skill }], [], known)[0]! as { set: { skill?: SkillRef | null } };
  assert.equal(row(HUMAN).set.skill!.name, 'Human writing'); assert.equal(row('none').set.skill, null); assert.equal(row(null).set.skill, undefined); assert.throws(() => row('made-up'), /no skill with the id/);
  let asked = '', effort = ''; const agents = { claude: { ask: async (j: { prompt: string; choice: { effort: string } }) => { asked = j.prompt; effort = j.choice.effort; return { best: 'made-up', why: 'w', others: [{ id: FIGURES, why: 'x' }, { id: 'nope', why: 'y' }] }; } } } as unknown as Agents;
  const a = await advise(agents, known, undefined, { name: 'Method', goal: 'Plan it.', format: 'md' }, AbortSignal.timeout(1000)); assert.deepEqual(a, { best: null, why: 'w', others: [{ id: FIGURES, why: 'x' }], by: claude.name }); assert.equal(effort, 'low'); assert.match(asked, /Plan it\.[\s\S]*artlands-human-writing: Human writing/);
});
