import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Agents } from '../src/agents/agent.ts';
import { Store } from '../src/engine/project.ts';
import { Projects } from '../src/engine/projects.ts';
import { Runner } from '../src/engine/run.ts';
import { make, step } from './make.ts';

const dir = mkdtempSync(join(tmpdir(), 'trellis-projects-')), tick = () => new Promise((r) => setTimeout(r, 5));
let words = 'It rose by 2 points.', hold: Promise<void> | undefined; const saw: string[] = [];
const same = { info: async () => { throw new Error('unused'); }, limits: async () => true };
const agents: Agents = { claude: { ...same, ask: async () => ({}), async work(j) { saw.push(j.prompt); await hold; j.signal.throwIfAborted(); writeFileSync(join(j.folder, /The step: (.*)/.exec(j.prompt)![1] + '.md'), words); } }, codex: { ...same, ask: async () => ({ checks: [{ id: 'check-1', pass: true, reason: 'ok', quote: '' }] }) } };
function two(name: string) {
  const all = new Projects(), runner = new Runner(agents); all.onArrival = (s) => { runner.advance(s); };
  const study = all.add(make(join(dir, name, 'Study'))), grant = all.add(make(join(dir, name, 'Grant'), [], { name: 'Aims' }, 'Ask for money'));
  const finish = async (s: Store, id: string) => { await runner.start(s, id); s.approve(id, s.project.attempts[id]!.sha!); };
  return { all, runner, study, grant, finish };
}

test('what an AI accepted elsewhere does not come in as if the person had accepted it', async () => {
  const { all, study, grant, finish } = two('accepted'); await finish(study, 'report'); const by = { name: 'Codex Test 1', provider: 'codex' as const, why: 'Good enough.' }; Object.assign(study.current('report')!, { override: by.why, decided: by });
  all.link(grant, study.folder, 'report'); all.settle(); const v = grant.current(grant.project.steps.at(-1)!.id)!; assert.deepEqual([v.override, v.decided], [by.why, by]);
});

test('a result comes in when it is ready, and a newer one only when the person takes it', async () => {
  const { all, runner, study, grant, finish } = two('a'); all.link(grant, study.folder, 'report'); const id = grant.project.steps.at(-1)!.id; assert.deepEqual([id, grant.state(id), grant.step(id).link!.by], ['report', 'waiting', 'claude']);
  assert.throws(() => all.link(grant, study.folder, 'report'), /already here/); assert.throws(() => all.link(study, study.folder, 'report'), /already in this project/); assert.throws(() => all.link(grant, '/etc', 'x'), /not open/);
  grant.change([{ do: 'add', id: 'd', set: step({ name: 'Draft', needs: [id] }) }]); runner.go(grant, ['draft']); assert.deepEqual([...grant.queue], ['draft'], 'it waits for the other project'); writeFileSync(join(grant.folder, 'steps/Report.md'), 'my own file');

  await runner.start(study, 'report'); all.settle(); assert.equal(grant.state(id), 'waiting', 'a draft nobody approved does not leave its project'); study.approve('report', study.project.attempts.report!.sha!); await tick(); await tick();
  assert.equal(grant.state(id), 'accepted'); assert.equal(readFileSync(join(grant.folder, 'steps/Report.md'), 'utf8'), words); assert.equal(readFileSync(join(grant.folder, 'steps/Report-your-copy.md'), 'utf8'), 'my own file'); assert.deepEqual([grant.current(id)!.origin, grant.current(id)!.model, grant.current(id)!.results.length], [1, 'Claude Test 1', 2]);
  for (let i = 0; grant.state('draft') !== 'needs-you' && i < 100; i++) await tick(); assert.match(saw.at(-1)!, /The step: Draft/); grant.approve('draft', grant.project.attempts.draft!.sha!);

  words = 'It rose by 3 points.'; await finish(study, 'report'); await tick(); assert.deepEqual(grant.offers, { [id]: 2 }); assert.deepEqual([grant.versions(id).length, grant.state('draft')], [1, 'accepted'], 'nothing changes by itself'); assert.equal(all.peek(grant, id), words); assert.throws(() => all.renew(grant, id, 1), /changed once more/);
  all.keep(grant, id); all.settle(); assert.deepEqual(grant.offers, {}); assert.throws(() => all.renew(grant, id, 2), /no newer version/);
  words = 'It rose by 4 points.'; await finish(study, 'report'); await tick(); assert.deepEqual(grant.offers, { [id]: 3 }); all.renew(grant, id, 3); all.settle(); assert.deepEqual([grant.offers, grant.state('draft'), grant.read(id)], [{}, 'out-of-date', words]);
  grant.restore(id, 1); all.settle(); assert.deepEqual(grant.offers, {}, 'going back on purpose is not nagged about');

  // an out-of-date result is not offered as finished, and an edit in the folder is not replaced
  words = 'It rose by 5 points.'; await finish(study, 'report'); await tick(); writeFileSync(join(grant.folder, 'steps/Report.md'), 'edited'); assert.throws(() => all.renew(grant, id, 4), /edited outside/); study.change([{ do: 'change', id: 'report', set: { goal: 'Something else.' } }]); await tick(); assert.deepEqual(grant.offers, {});
  const again = Store.open(grant.folder); assert.equal(again.step(id).link!.name, study.project.name); assert.equal(again.versions(id)[0]!.origin, 1);
});

test('files of an analysis, a PDF and a chain of projects come along whole', async () => {
  const { all, study, grant } = two('b'), third = all.add(make(join(dir, 'b', 'Talk'), [], {}, 'Give a talk')), v = (s: Store) => (s as unknown as { add: (...a: unknown[]) => void }); study.step('report').runs = true;
  v(study).add(study.step('report'), { data: Buffer.from('# R'), files: { 'results.json': Buffer.from('{"values":[],"figures":[]}'), 'change.png': Buffer.from('png') } }, { by: 'claude', model: 'M', from: { question: 1 }, results: [] }, 'x'); all.link(grant, study.folder, 'report'); all.settle(); assert.equal(grant.step('report').runs, true); assert.deepEqual(Object.keys(grant.made('report', 1)), ['results.json', 'change.png']); assert.ok(existsSync(join(grant.folder, 'results', 'Report', 'change.png')));
  all.link(third, grant.folder, 'report'); all.settle(); const id = third.project.steps.at(-1)!.id; assert.equal(third.state(id), 'accepted'); assert.equal(third.step(id).name, 'Report (Ask for money)'); assert.equal(third.step(id).link!.by, 'claude');
  writeFileSync(study.versionPath(study.step('report'), 1), 'tampered'); all.link(all.add(make(join(dir, 'b', 'Four'), [], { name: 'Z' })), study.folder, 'report'); all.settle(); assert.equal(all.at(join(dir, 'b', 'Four'))!.state('report'), 'waiting', 'a damaged copy is never brought in');
});

test('one record for one project, wherever it is, and a missing project leaves its copies alone', async () => {
  const { all, study, grant, finish } = two('c'); await finish(study, 'report'); all.link(grant, study.folder, 'report'); all.settle();
  assert.equal(all.load(study.folder), study); symlinkSync(study.folder, join(dir, 'c', 'link')); assert.equal(all.load(join(dir, 'c', 'link')), study);
  const moved = join(dir, 'c', 'Moved'); renameSync(study.folder, moved); all.settle(); assert.equal(grant.state('report'), 'accepted'); const now = all.load(moved); assert.equal(all.stores.length, 2); await finish(now, 'report'); all.settle(); assert.deepEqual(grant.offers, { report: 2 }, 'found again by its id');
  cpSync(moved, study.folder, { recursive: true }); assert.notEqual(all.load(study.folder), now, 'a copy is a project of its own'); all.settle(); assert.deepEqual(grant.offers, { report: 2 });
  const file = join(moved, '.trellis/project.json'), before = readFileSync(file); Store.open(moved); assert.deepEqual(readFileSync(file), before); const p = JSON.parse(readFileSync(join(grant.folder, '.trellis/project.json'), 'utf8')); p.steps.at(-1).link.step = '../x'; writeFileSync(join(grant.folder, '.trellis/project.json'), JSON.stringify(p)); assert.throws(() => Store.open(grant.folder), /damaged/);
});

test('projects work side by side, and none waits for another', async () => {
  const { runner, study, grant } = two('d'); let go = () => {}; hold = new Promise((r) => { go = r; });
  study.change([1, 2].map((i) => ({ do: 'add' as const, id: `x${i}`, set: step({ name: `X${i}` }) }))); runner.go(study); grant.change([{ do: 'add', id: 'late', set: step({ name: 'Late' }) }]); runner.go(grant); assert.equal(study.queue.size + grant.queue.size, 0); assert.ok(runner.busyIn(study) && runner.busyIn(grant)); assert.deepEqual([grant.state('aims'), grant.state('late')], ['working', 'working'], 'also while three steps of the other project run');
  go(); hold = undefined; for (let i = 0; i < 200 && grant.state('late') !== 'needs-you'; i++) await tick(); assert.deepEqual([grant.state('aims'), grant.state('late')], ['needs-you', 'needs-you']);
});

test('bringing in a result leaves a proposed plan as it was, and it can still be approved', async () => {
  const { all, study, grant, finish } = two('e'), propose = () => grant.tell({ who: 'app', text: 'The plan.', plan: { state: 'open', changes: [{ do: 'add', id: 'a', set: step({ name: 'Report' }) }, { do: 'add', id: 'b', set: step({ name: 'Paper', needs: ['a'] }) }] } }); await finish(study, 'report');
  const plan = propose(); all.link(grant, study.folder, 'report'); all.settle(); const came = grant.project.steps.at(-1)!; assert.equal(came.name, 'Report (Did attendance change?)', 'the name that the plan uses stays free');
  assert.equal(plan.plan!.state, 'open'); grant.change([{ do: 'remove', id: came.id }]); assert.equal(plan.plan!.state, 'open', 'also when it goes again'); grant.returnStep(came.id);
  grant.link(study, 'report', ['aims']); assert.deepEqual([plan.plan!.state, grant.step('aims').needs.includes(came.id)], ['open', true]);
  grant.decide(plan.id, true); assert.deepEqual(grant.project.steps.map((s) => s.name).sort(), ['Aims', 'Paper', 'Question', 'Report', 'Report (Did attendance change?)']);
  const other = propose(); grant.change([{ do: 'change', id: 'aims', set: { goal: 'Something else.' } }]); assert.equal(other.plan!.state, 'old', 'any other change still ends a proposal');
});

test('project rename moves the live store and links, retaining approvals and version folder edits', async () => {
  const { all, study, grant, finish } = two('rename'), old = study.folder;
  await finish(study, 'report');
  all.link(grant, old, 'report'); all.settle();
  const report = study.read('report');
  writeFileSync(join(study.versionFolder('report', 1), study.step('report').file), 'local edit');
  all.rename(study, 'New study', () => {});
  assert.equal(all.at(old), undefined);
  assert.equal(all.load(study.folder), study);
  assert.equal(study.read('report'), report);
  assert.deepEqual(study.view().folderEdits?.report, [1]);
  const link = Store.open(grant.folder).step('report').link!;
  assert.equal(link.folder, study.folder);
  assert.equal(link.name, 'New study');
  assert.equal(all.source(link), study);
  await finish(study, 'report'); all.settle();
  assert.deepEqual(grant.offers, { report: 2 });
});

test('rename fixes an older mismatched title and supports changes of case', () => {
  const base = join(dir, 'case'), all = new Projects(), study = all.add(make(join(base, 'Old'), [], {}, 'Study'));
  all.rename(study, 'Study', () => {});
  assert.equal(study.folder, join(base, 'Study'));
  all.rename(study, 'STUDY', () => {});
  assert.deepEqual(readdirSync(base), ['STUDY']);
  assert.equal(Store.open(study.folder).project.name, 'STUDY');
});

test('unsafe names, existing destinations and failed settings writes leave the project in place', () => {
  const { all, study } = two('safety'), original = study.folder, base = join(dir, 'safety'), name = study.project.name;
  mkdirSync(join(base, 'Empty'));
  symlinkSync(join(base, 'Missing'), join(base, 'Dangling'));
  for (const bad of ['..', '../Escape', 'a/b', 'a:b', '.hidden', 'A'.repeat(61), '', 'Grant', 'Empty', 'Dangling']) {
    assert.throws(() => all.rename(study, bad, () => {}), /characters|taken/);
  }
  assert.throws(() => all.rename(study, 'Failed', () => { throw Error('settings'); }), /settings/);
  assert.equal(study.folder, original);
  assert.equal(all.at(original), study);
  assert.equal(Store.open(original).project.name, name);
  assert.ok(!existsSync(join(base, 'Failed')));
  study.save();
});
