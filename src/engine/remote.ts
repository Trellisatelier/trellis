// Runs an approved program on a computer the person reaches with ssh, directly or through Slurm, and only when they press the button.
// It uses their own ssh and its settings; Trellis never sees a password or a key. The run gets its id, and is saved in the
// project, before anything is sent. So whatever breaks in between, the same run is found again, and never started twice.
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RESULTS } from '../shared/code.ts';
import type { Job, There } from '../shared/types.ts';
import { Plain, type Store } from './project.ts';
import { kit, type Runner } from './run.ts';

const HOST = /^[A-Za-z0-9_][\w.-]{0,100}(@[A-Za-z0-9_][\w.-]{0,200})?$/, FOLDER = /^(~\/)?[\w.\/-]{1,200}$/;
const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`, dirOf = (j: Job) => { const f = `${j.folder.replace(/\/+$/, '')}/${j.id}`; return f.startsWith('~/') ? `"$HOME"/${quote(f.slice(2))}` : quote(f); };
/** No connection now. It can be there again in a minute. */
class Unreachable extends Plain {}
/** The computer answered and said no. Trying again by itself would not help, and could get the person locked out. */
class Refused extends Plain {}

/** One call. The last word is a command for the shell over there; a script comes in through the input, so nothing has to be quoted twice. */
function ssh(host: string, command: string, input: string | Buffer, late = 90_000): Promise<{ code: number; out: string; err: string }> {
  return new Promise((done, fail) => {
    const p = spawn(process.env.TRELLIS_SSH ?? '/usr/bin/ssh', ['-T', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=3', '--', host, command], { stdio: ['pipe', 'pipe', 'pipe'], timeout: late }), out: Buffer[] = []; let err = '';
    p.stdout.on('data', (d) => out.push(d)); p.stderr.on('data', (d) => { err = (err + d).slice(-3000); }); p.stdin.on('error', () => {}); p.on('error', fail);
    p.on('close', (code) => {
      if (code === 255 || code === null) fail(/permission denied|authentication|host key/i.test(err) ? new Refused(`${host} did not let Trellis in. Connect to it once in the Terminal with: ssh ${host}. It has to work there without a password, for example with a key.`) : new Unreachable(`${host} cannot be reached now${err.trim() ? ` (${err.trim().split('\n').at(-1)!.slice(0, 200)})` : ''}.`));
      else done({ code, out: Buffer.concat(out).toString('utf8'), err });
    });
    p.stdin.end(input);
  });
}
/** Lines that begin with @@ are ours. A computer may print greetings before them. */
const told = (out: string) => Object.fromEntries([...out.matchAll(/^@@(\w+) ?(.*)$/gm)].map((m) => [m[1]!, m[2]!.trim()])) as Record<string, string | undefined>, text = (b64 = '') => Buffer.from(b64, 'base64').toString('utf8');

const jobFile = (j: Job) => `#!/bin/sh
${j.slurm ? `#SBATCH --job-name=trellis-${j.id}\n#SBATCH --output=job.txt\n#SBATCH --no-requeue\n${j.options.split('\n').filter(Boolean).map((o) => `#SBATCH ${o}\n`).join('')}` : ''}export TRELLIS_ID=${j.id}
trap 'echo 143 > ended; exit 143' TERM
${j.setup}
"$(command -v python || command -v python3)" run.py &
run=$!
trap 'kill -TERM $run 2>/dev/null' TERM
wait $run; code=$?
while kill -0 $run 2>/dev/null; do wait $run; code=$?; done
echo $code > ended
`;
/** Starting twice gives the same job. If the connection broke after Slurm took the job, it is found by its name. */
const startFile = (j: Job) => `cd ${dirOf(j)} || { echo "@@problem The folder is not there."; exit; }
if [ ! -s job ]; then
  if mkdir started 2>/dev/null; then
${j.slurm ? `    if sbatch --parsable job.sh > job.part 2> said.txt; then cut -d';' -f1 job.part > job; else rmdir started; echo "@@problem $(tail -n 3 said.txt | tr '\\n' ' ')"; exit; fi` : '    nohup sh job.sh > job.txt 2>&1 < /dev/null &\n    echo $! > job'}
  else
${j.slurm ? `    found=$(squeue -h -u "$(id -un)" -o '%i %j' 2>/dev/null | awk '$2 == "trellis-${j.id}" { print $1; exit }')\n    [ -n "$found" ] || found=$(sacct -n -X -P --name=trellis-${j.id} -o JobID 2>/dev/null | head -n 1)\n    [ -n "$found" ] && echo "$found" > job` : '    sleep 1'}
  fi
fi
[ -s job ] && echo "@@job $(cat job)" || echo "@@unsure"
`;
const lookFile = (j: Job) => `cd ${dirOf(j)} 2>/dev/null || { echo @@gone; exit; }
[ -s job ] && echo "@@job $(cat job)"
[ -d started ] && echo "@@started"
job=$(cat job 2>/dev/null)
${j.slurm ? `if all=$(squeue -h -u "$(id -un)" -o '%i %T' 2>/dev/null); then echo "@@queue $(echo "$all" | awk -v j="$job" '$1 == j { print $2; f = 1; exit } END { if (!f) print "none" }')"; else echo "@@queue unknown"; fi` : 'if [ -n "$job" ] && ps -o args= -p "$job" 2>/dev/null | grep -q job.sh; then echo "@@queue RUNNING"; else echo "@@queue none"; fi'}
[ -f ended ] && echo "@@ended $(cat ended)"
[ -f runs/${j.id}/run.json ] && echo "@@run $(base64 < runs/${j.id}/run.json | tr -d '\\n')"
[ -f job.txt ] && echo "@@said $(tail -c 3000 job.txt | base64 | tr -d '\\n')"
exit 0
`;
const stopFile = (j: Job) => `cd ${dirOf(j)} || exit 0
job=$(cat job 2>/dev/null); [ -n "$job" ] || exit 0
${j.slurm ? 'scancel --full --signal=TERM "$job" 2>/dev/null; sleep 2; scancel "$job" 2>/dev/null' : 'ps -o args= -p "$job" 2>/dev/null | grep -q job.sh || exit 0\nkill -TERM "$job"; for i in 1 2 3 4 5 6 7 8 9 10 11 12; do kill -0 "$job" 2>/dev/null || exit 0; sleep 1; done\npkill -KILL -P "$job"; kill -KILL "$job" 2>/dev/null'}
exit 0
`;
const pack = async (files: Record<string, Buffer | string>): Promise<Buffer> => {
  const dir = mkdtempSync(join(tmpdir(), 'trellis-send-'));
  try { for (const [f, d] of Object.entries(files)) writeFileSync(join(dir, f), d); return await new Promise((done, fail) => execFile('/usr/bin/tar', ['-cf', '-', '-C', dir, '.'], { env: { COPYFILE_DISABLE: '1', LC_ALL: 'en_US.UTF-8' }, encoding: 'buffer', maxBuffer: 2 ** 30 }, (e, out) => (e ? fail(e) : done(out)))); } finally { rmSync(dir, { recursive: true, force: true }); }
};

/** How often a run is looked at: soon at first, every two minutes later. */
const pause = (j: Job) => Math.min(120_000, 10_000 + (Date.now() - Date.parse(j.at)) / 20);
export class Remote {
  private readonly runner: Runner;
  /** Runs that were started from this computer. A project that came from someone else never makes it connect anywhere by itself. */
  private readonly own: { has(id: string): boolean; add(id: string): void };
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly looking = new Map<string, Promise<void>>();
  /** Where nobody is let in, nothing is tried until the person says so. */
  private readonly held = new Set<string>();
  constructor(runner: Runner, own: { has(id: string): boolean; add(id: string): void }) { this.runner = runner; this.own = own; }

  /** Sends the approved program with its files, and starts it there. */
  async send(store: Store, id: string, there: There) {
    const now = store.job(id); if (now && now.state !== 'ended') throw new Plain(`${store.step(id).name} is on ${now.host} already. Stop it there first.`);
    const host = there.host.trim(), folder = there.folder.trim() || '~/trellis-runs', options = there.options.split('\n').map((x) => x.trim().replace(/^#SBATCH\s+/, '')).filter(Boolean);
    if (!HOST.test(host)) throw new Plain('Write the name you use with ssh, for example me@cluster.example.edu, or a name from your ssh settings.');
    if (!FOLDER.test(folder) || folder.split('/').includes('..')) throw new Plain('The folder can have letters, numbers, dots, hyphens and slashes. It can begin with ~/ for your own folder there.');
    if (there.slurm && options.some((o) => !/^-/.test(o))) throw new Plain('Write each setting for Slurm on a line of its own, for example --gres=gpu:1');
    const files = kit(store, id), order = (JSON.parse(files['trellis-run.json']!.toString()) as { id: string }).id;
    const job: Job = { id: `${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}-${randomUUID().slice(0, 8)}`, order, host, folder, slurm: there.slurm, options: there.slurm ? options.join('\n') : '', setup: there.setup.trim().slice(0, 4000), at: new Date().toISOString(), state: 'sending', note: `Sending the program to ${host}` };
    this.own.add(job.id); store.keepJob(id, job, `You sent ${store.step(id).name} to ${host}`);
    await this.once(job.id, () => this.submit(store, id, job));
  }
  private async submit(store: Store, id: string, job: Job) {
    try {
      const all = kit(store, id); if ((JSON.parse(all['trellis-run.json']!.toString()) as { id: string }).id !== job.order) throw new Plain('The program or its files changed before it was sent.');
      const put = await ssh(job.host, `mkdir -p ${dirOf(job)} && tar -xf - -C ${dirOf(job)}`, await pack({ ...all, 'job.sh': jobFile(job) }), 1_800_000); if (put.code) throw new Plain(`The files could not be saved on ${job.host}: ${put.err.trim().split('\n').at(-1)?.slice(0, 200) || 'no reason was given'}`);
      await this.begin(store, id, job);
    } catch (e) { this.broke(store, id, job, e); }
  }
  private async begin(store: Store, id: string, job: Job) {
    const r = told((await ssh(job.host, 'sh -l -s', startFile(job))).out); if (r.problem !== undefined) throw new Plain(`${job.host} did not start it: ${r.problem.slice(0, 400)}`);
    store.keepJob(id, r.job ? { ...job, job: r.job, state: job.slurm ? 'waiting' : 'running', note: job.slurm ? `Job ${r.job} is in line on ${job.host}` : `It runs on ${job.host}` } : { ...job, note: `${job.host} did not say whether it took the job. Trellis looks again` });
    this.later(store, id);
  }
  /** Without a connection nothing is known, so nothing is decided. Any other problem ends this run. */
  private broke(store: Store, id: string, job: Job, e: unknown) {
    if (!(e instanceof Plain)) console.error(e);
    if (e instanceof Unreachable && store.job(id)?.id === job.id) { store.keepJob(id, { ...store.job(id)!, note: `${e.message} Trellis tries again. ${job.job ? 'The program goes on there meanwhile.' : 'Nothing is started twice.'}` }); this.later(store, id); }
    else if (e instanceof Refused && store.job(id)?.job) { this.held.add(job.id); store.keepJob(id, { ...store.job(id)!, note: `${e.message} The program goes on there meanwhile. Then press “Look now”.` }); }
    else store.keepJob(id, { ...(store.job(id) ?? job), state: 'ended', failed: true, note: e instanceof Plain ? e.message : 'Something unexpected went wrong.' });
  }

  /** Looks once how the run is doing. Whatever is finished comes in, and goes through the same checks as a file the person brings. */
  async look(store: Store, id: string) { const j = store.job(id); if (!j) throw new Plain('Nothing was sent to another computer.'); this.own.add(j.id); this.held.delete(j.id); await this.once(j.id, () => this.see(store, id)); }
  private async see(store: Store, id: string) {
    const j = store.job(id); if (!j) return;
    try {
      const r = told((await ssh(j.host, 'sh -l -s', lookFile(j))).out), run = r.run ? JSON.parse(text(r.run)) as { state?: string } : undefined, said = text(r.said).trim().slice(-3000), now = { ...j, ...(r.job ? { job: r.job } : {}), seen: new Date().toISOString(), ...(said ? { said } : {}) }, name = store.step(id).name;
      if ('gone' in r) { if (j.state === 'sending') return await this.submit(store, id, j); return store.keepJob(id, { ...now, state: 'ended', failed: true, note: `The folder of this run is no longer on ${j.host}.` }); }
      if (!r.job && !run && j.state !== 'ended') return 'started' in r ? await this.begin(store, id, now) : await this.submit(store, id, now); // the connection broke while it was sent
      if (run?.state === 'complete') {
        const got = told((await ssh(j.host, 'sh -s', `cd ${dirOf(j)} && printf '@@data ' && { base64 < ${quote(`runs/${j.id}/${RESULTS}`)} 2>/dev/null || base64 < ${quote(`runs/${j.id}/results for Trellis.json`)}; } | tr -d '\\n' && echo\n`, 1_800_000)).out).data; if (!got) throw new Plain(`The results could not be read on ${j.host}.`);
        this.runner.bring(store, id, Buffer.from(got, 'base64')); return store.keepJob(id, { ...now, state: 'ended', failed: undefined, missed: undefined, note: `It finished on ${j.host}, and its results are here.` });
      }
      if (j.state === 'ended') return store.keepJob(id, now); // what went wrong is known already
      if (run?.state === 'failed' || run?.state === 'interrupted') { this.runner.bring(store, id, Buffer.from(text(r.run))); return store.keepJob(id, { ...now, state: 'ended', failed: true, note: run.state === 'failed' ? `The program stopped with an error on ${j.host}.` : `It was stopped on ${j.host} before it was finished.` }); }
      if (r.queue === 'unknown') { store.keepJob(id, { ...now, note: `${j.host} does not say now how job ${r.job} is doing. Trellis looks again` }); return this.later(store, id); }
      if (r.queue && r.queue !== 'none') { const waits = /^(PENDING|CONFIGURING|REQUEUED|SUSPENDED)/.test(r.queue); store.keepJob(id, { ...now, missed: undefined, state: waits ? 'waiting' : 'running', note: waits ? `Job ${r.job} is in line on ${j.host}` : `It runs on ${j.host}${j.slurm ? ` as job ${r.job}` : ''}` }); return this.later(store, id); }
      if (!j.missed) { store.keepJob(id, { ...now, missed: 1 }); return this.later(store, id, 5000); } // it may have ended this very moment
      this.runner.broke(store, id, j.id, said || `It ended on ${j.host} without a word.${j.slurm ? ' Slurm may have stopped it, for example because of a limit on time or memory.' : ''}`);
      store.keepJob(id, { ...now, state: 'ended', failed: true, note: `${name} is no longer running on ${j.host}, and it left no results.` });
    } catch (e) { this.broke(store, id, store.job(id) ?? j, e); }
  }
  /** Stops it there. How it ended is then read like after any other run. */
  async cancel(store: Store, id: string) {
    const j = store.job(id); if (!j || j.state === 'ended') throw new Plain('It is not running.');
    await this.looking.get(j.id); await ssh(j.host, 'sh -l -s', stopFile(j)); store.log('you', `You stopped ${store.step(id).name} on ${j.host}`);
    if (!j.job) return store.keepJob(id, { ...store.job(id)!, state: 'ended', failed: true, note: 'You stopped it before it had begun.' });
    await this.look(store, id);
  }
  /** After the app was closed, or the computer slept: the runs that were started here are found again by their ids. */
  resume(store: Store) { for (const s of store.project.steps) { const j = store.job(s.id); if (j && j.state !== 'ended' && this.own.has(j.id) && !this.held.has(j.id) && !this.timers.has(j.id) && !this.looking.has(j.id)) this.later(store, s.id, 100); } }
  close() { for (const t of this.timers.values()) clearTimeout(t); this.timers.clear(); }

  private later(store: Store, id: string, ms?: number) { const j = store.job(id); if (!j) return; clearTimeout(this.timers.get(j.id)); this.timers.set(j.id, setTimeout(() => { this.timers.delete(j.id); if (store.job(id)?.id === j.id && store.project.steps.some((s) => s.id === id)) void this.once(j.id, () => this.see(store, id)); }, ms ?? pause(j)).unref()); }
  /** Two looks at the same run never overlap. */
  private once(id: string, f: () => Promise<void>): Promise<void> { const now = this.looking.get(id) ?? f().catch((e) => console.error(e)).finally(() => this.looking.delete(id)); this.looking.set(id, now); return now; }
}
