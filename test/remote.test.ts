// Runs on another computer, with a stand-in for ssh that runs everything here, and stand-ins for Slurm.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Agents } from '../src/agents/agent.ts';
import { find } from '../src/agents/process.ts';
import { Store } from '../src/engine/project.ts';
import { python } from '../src/engine/python.ts';
import { Remote } from '../src/engine/remote.ts';
import { Runner } from '../src/engine/run.ts';
import type { There } from '../src/shared/types.ts';
import { there } from './far.ts';
import { DATA, make, PYTHON, step } from './make.ts';

process.env.TRELLIS_PYTHON ??= PYTHON;
const skip = !await find('uv') && 'uv is not installed'; if (!skip) await python(() => {}, AbortSignal.timeout(600_000));

const PROGRAM = `import os, time, pandas as pd
from trellis import value
# %% Compare
# The mean change of the schools that moved.
d = pd.read_csv('attendance.csv'); print('it began', flush=True)
while os.path.exists(os.path.expanduser('~/wait')): time.sleep(0.05)
if os.path.exists(os.path.expanduser('~/fail')): raise RuntimeError('CUDA out of memory')
value('moved_change', (d.after - d.before)[d.group == 'moved'].mean(), 'Mean change', condition='moved')
`;
async function project() {
  const csv = join(mkdtempSync(join(tmpdir(), 'trellis-far-data-')), 'attendance.csv'); writeFileSync(csv, DATA); const store = make(join(mkdtempSync(join(tmpdir(), 'trellis-far-p-')), 'P'), [csv]), same = { info: async () => { throw new Error('unused'); }, limits: async () => true };
  const ask = async (j: { prompt: string; schema: object }) => { const k = JSON.stringify(j.schema); return k.includes('"packages"') ? { runs: 'own_hardware', packages: '', says: 'It compares.', hands_over: ['moved_change'], conflicts: [], program: PROGRAM } : k.includes('"report"') ? { report: 'Attendance rose by 2.0 points in the schools that moved.' } : { unsupported: [], checks: [...j.prompt.matchAll(/^(check-\d+): /gm)].map((m) => ({ id: m[1]!, pass: true, reason: 'r', quote: '' })) }; };
  const runner = new Runner({ claude: { ...same, ask }, codex: { ...same, ask } } as unknown as Agents), idle = async () => { while (runner.busy) await new Promise((r) => setTimeout(r, 10)); }; store.change([{ do: 'remove', id: 'report' }, { do: 'add', id: 'code', set: step({ name: 'Code', format: 'code', needs: ['question', 'attendance'] }) }, { do: 'add', id: 'experiment', set: step({ name: 'Experiment', format: 'run', needs: ['code', 'attendance'] }) }]);
  await runner.start(store, 'code'); store.approve('code', store.project.attempts.code!.sha!); const own = new Set<string>(); return { store, runner, idle, own, remote: new Remote(runner, own), job: () => store.job('experiment')! };
}
const on = (more: Partial<There> = {}): There => ({ host: 'me@far', slurm: false, options: '--gres=gpu:1', setup: `PATH="${join(process.env.TRELLIS_PYTHON!, 'bin')}:$PATH"`, folder: '~/trellis-runs', ...more });
/** Looks until it has come this far. */
const until = async (p: Awaited<ReturnType<typeof project>>, f: () => boolean) => { for (let i = 0; i < 150; i++) { if (f()) return; await new Promise((r) => setTimeout(r, 60)); if (p.job().state !== 'ended') await p.remote.look(p.store, 'experiment'); } assert.fail(`still ${JSON.stringify(p.job())}`); };

test('a program runs on another computer with ssh, and its results come in by themselves', { skip }, async () => {
  const far = there(), p = await project(); writeFileSync(join(far.home, 'wait'), ''); await p.remote.send(p.store, 'experiment', on());
  assert.equal(p.job().state, 'running'); assert.equal(p.store.state('experiment'), 'away'); await until(p, () => /it began/.test(p.job().said ?? '')); await assert.rejects(p.remote.send(p.store, 'experiment', on()), /on me@far already/); assert.equal(p.store.project.attempts.experiment, undefined);
  // the connection breaks, and then the app is closed: the same run is found again
  far.flag('down'); await p.remote.look(p.store, 'experiment'); assert.equal(p.job().state, 'running'); assert.match(p.job().note, /cannot be reached now.*The program goes on there/); far.up(); p.remote.close();
  const store = Store.open(p.store.folder), q = { ...p, store, remote: new Remote(p.runner, p.own), job: () => store.job('experiment')! }; assert.equal(q.job().id, p.job().id); rmSync(join(far.home, 'wait')); q.remote.resume(store); await until(q, () => q.job().state === 'ended'); await q.idle();
  assert.match(q.job().note, /finished on me@far/); assert.deepEqual(far.runs(), [q.job().id], 'it was sent once'); assert.equal(store.state('experiment'), 'needs-you'); assert.match(store.project.attempts.experiment!.results[0]!.reason, new RegExp(`run ${q.job().id} ended without an error`)); q.remote.close();
});

test('Slurm: a job is never sent twice, also if the connection breaks right after it was taken', { skip }, async () => {
  const far = there(), p = await project(); far.flag('cut', 'sbatch --parsable'); await p.remote.send(p.store, 'experiment', on({ slurm: true }));
  assert.equal(p.job().state, 'sending'); assert.match(p.job().note, /Nothing is started twice/); await p.remote.look(p.store, 'experiment'); assert.equal(far.jobs(), 1); assert.deepEqual([p.job().state, p.job().job], ['waiting', '101']); assert.match(readFileSync(join(far.home, 'trellis-runs', p.job().id, 'job.sh'), 'utf8'), /^#SBATCH --gres=gpu:1$/m);
  far.flag('free'); await until(p, () => p.job().state === 'ended'); await p.idle(); assert.equal(far.jobs(), 1); assert.equal(p.store.state('experiment'), 'needs-you'); p.remote.close();
});

test('a run can be stopped there, in line or running, and one that fails goes back to its author', { skip }, async () => {
  const far = there(), p = await project(), a = () => p.store.project.attempts.experiment; await p.remote.send(p.store, 'experiment', on({ slurm: true })); await p.remote.look(p.store, 'experiment'); assert.equal(p.job().state, 'waiting'); await p.remote.cancel(p.store, 'experiment'); await until(p, () => p.job().state === 'ended'); assert.match(p.job().note, /left no results/); assert.equal(a()!.state, 'failed');
  far.flag('free'); writeFileSync(join(far.home, 'wait'), ''); await p.remote.send(p.store, 'experiment', on({ slurm: true })); await until(p, () => /it began/.test(p.job().said ?? '')); await p.remote.cancel(p.store, 'experiment'); await until(p, () => p.job().state === 'ended'); assert.match(p.job().note, /stopped on me@far before it was finished/); assert.equal(a()!.state, 'failed');
  await p.remote.send(p.store, 'experiment', on()); await until(p, () => /it began/.test(p.job().said ?? '')); await p.remote.cancel(p.store, 'experiment'); await until(p, () => p.job().state === 'ended'); assert.match(a()!.results[0]!.quote!, /stopped before it was finished/);
  rmSync(join(far.home, 'wait')); writeFileSync(join(far.home, 'fail'), ''); await p.remote.send(p.store, 'experiment', on()); await until(p, () => p.job().state === 'ended'); assert.match(a()!.results[0]!.quote!, /CUDA out of memory/); assert.equal(p.store.current('experiment'), undefined); assert.equal(p.store.project.tries!.experiment!.length, 3, 'every failed run is kept'); p.remote.close();
});

test('nothing dangerous reaches the other computer, and it is not asked again when it says no', { skip }, async () => {
  const far = there(), p = await project(), no = (more: Partial<There>, why: RegExp) => assert.rejects(p.remote.send(p.store, 'experiment', on(more)), why);
  await no({ host: '-oProxyCommand=x' }, /name you use with ssh/); await no({ host: 'a b' }, /name you use/); await no({ host: 'a;rm' }, /name you use/); await no({ folder: '~/x$(rm)' }, /The folder can have/); await no({ folder: '../x' }, /The folder can have/); await no({ slurm: true, options: 'rm -rf x' }, /line of its own/); assert.ok(!existsSync(join(far.dir, 'calls')));
  far.flag('closed'); await p.remote.send(p.store, 'experiment', on()); assert.equal(p.job().state, 'ended'); assert.match(p.job().note, /did not let Trellis in/); const calls = () => readFileSync(join(far.dir, 'calls'), 'utf8').split('\n').length; assert.equal(calls(), 2);
  // a project that somebody else started a run in does not connect by itself
  rmSync(join(far.dir, 'closed')); p.store.keepJob('experiment', { ...p.job(), state: 'running' }); const other = new Remote(p.runner, new Set()); other.resume(p.store); await new Promise((r) => setTimeout(r, 300)); assert.equal(calls(), 2); other.close(); p.remote.close();
});
