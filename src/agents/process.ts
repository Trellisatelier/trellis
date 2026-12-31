// Starts the agent programs the person installed, and makes sure they can always be stopped.
import { execFile, spawn } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { delimiter, join } from 'node:path';
import { Plain } from '../engine/project.ts';

/** The folder a program keeps its sign-in in, if not its usual one, or why it may not be used. */
export type Account = { env?: Record<string, string>; off?: string };
/** What each program uses now. Everything that starts one goes through run, so this holds everywhere. */
export const using: Partial<Record<string, Account>> = {};

const running = new Map<number, string>();
const kill = (pid: number, signal: NodeJS.Signals) => { try { process.kill(-pid, signal); } catch { /* already gone */ } };
/** Used when the app quits: nothing keeps working after the window is gone. Or for one program, when it is disconnected. */
export const stopAll = (program?: string) => { for (const [pid, name] of running) if (!program || name === program) kill(pid, 'SIGKILL'); };

let path: Promise<string> | undefined;
/** An app opened from the Dock does not get the person's search path, so ask their shell once. */
const searchPath = () => (path ??= new Promise((done) => {
  const own = process.env.PATH ?? '', home = process.env.HOME ?? '';
  const known = [join(home, '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin'];
  execFile(process.env.SHELL || '/bin/zsh', ['-ilc', 'printf "\\n@@%s@@" "$PATH"'], { timeout: 5000 }, (_e, out) => {
    done([...new Set([...(/@@(.*)@@/.exec(out ?? '')?.[1] ?? '').split(delimiter), ...own.split(delimiter), ...known])].filter((d) => d.startsWith('/')).join(delimiter));
  });
}));

/** The person's sign-in is used. API keys lying around in the environment are not, because they would be billed separately. */
async function environment(): Promise<NodeJS.ProcessEnv> {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(ANTHROPIC_|OPENAI_|GEMINI_|GOOGLE_|ANTIGRAVITY_|AGY_|CLAUDE|CODEX_(?!HOME)|ELECTRON_|NODE_OPTIONS|TRELLIS_)/.test(k)) env[k] = v;
  if (process.env.CLAUDE_CONFIG_DIR) env.CLAUDE_CONFIG_DIR = process.env.CLAUDE_CONFIG_DIR;
  return { ...env, PATH: await searchPath() };
}

export async function find(program: string): Promise<string | undefined> {
  if (program === 'gemini') program = 'agy'; // Google's Antigravity
  for (const dir of (await searchPath()).split(delimiter)) { const p = join(dir, program); try { accessSync(p, constants.X_OK); return p; } catch { /* keep looking */ } }
  return undefined;
}

/** Bytes that a program and everything it started have sent and received. */
export type Traffic = { sent: number; got: number };
/** Reads what macOS counted for each process, for one group of them. Nothing if none of them is listed. */
export function trafficOf(counts: string, groups: string, group: number): Traffic | undefined {
  const mine = new Set(groups.split('\n').map((l) => l.trim().split(/\s+/)).filter((x) => Number(x[1]) === group).map((x) => x[0]));
  const rows = counts.split('\n').map((l) => /\.(\d+),(\d+),(\d+),?$/.exec(l.trim())).filter((m) => !!m && mine.has(m[1]!));
  return rows.length ? { sent: rows.reduce((n, m) => n + Number(m![3]), 0), got: rows.reduce((n, m) => n + Number(m![2]), 0) } : undefined;
}
/** macOS counts only the connections that are open. When one is closed or made anew, what it moved before still counts. */
export function adding() { let last = { sent: 0, got: 0 }; const sum = { sent: 0, got: 0 }; return (t: Traffic): Traffic => { for (const k of ['sent', 'got'] as const) sum[k] += t[k] >= last[k] ? t[k] - last[k] : t[k]; last = t; return { ...sum }; }; }
const said = (file: string, args: string[]) => new Promise<string>((done) => { execFile(file, args, { timeout: 5000 }, (_e, out) => done(out ?? '')); });
// -n: without it, the name of every address is looked up first, which takes five seconds
export const traffic = async (group: number) => trafficOf(...await Promise.all([said('/usr/bin/nettop', ['-P', '-L', '1', '-n', '-x', '-J', 'bytes_in,bytes_out']), said('/bin/ps', ['-axo', 'pid=,pgid='])]), group);

type Options = { /** Told every ten seconds how much went back and forth, where the computer counts it. */ traffic?: ((t: Traffic) => void) | undefined; /** Another account than the one in use. */ account?: Account; /** The whole environment, for a program that must not see the person's. */ only?: Record<string, string>; cwd?: string; input?: string; signal?: AbortSignal; env?: Record<string, string>; /** It can be told more with send, until it is stopped. */ talk?: boolean; onLine?: (line: string, stop: () => void, send: (text: string, last?: boolean) => void) => void };

/** Runs a program to its end. Stopping ends it and everything it started. */
export async function run(program: string, args: string[], o: Options = {}): Promise<{ code: number | null; out: string; err: string }> {
  const account = o.account ?? using[program]; if (account?.off) throw new Plain(account.off);
  const file = program.startsWith('/') ? program : await find(program);
  if (!file) throw new Plain(`${{ claude: 'Claude Code', codex: 'Codex', gemini: 'Antigravity CLI' }[program] ?? program} is not installed on this computer.`);
  const env = o.only ?? { ...await environment(), ...o.env, ...account?.env };
  o.signal?.throwIfAborted();
  return new Promise((done, fail) => {
    const p = spawn(file, args, { cwd: o.cwd, env, detached: true, stdio: ['pipe', 'pipe', 'pipe'] }), pid = p.pid;
    let out = '', err = '', timer: NodeJS.Timeout | undefined;
    if (pid) running.set(pid, program);
    const count = adding(), watch = pid && o.traffic ? setInterval(() => void traffic(pid).then((t) => { if (t && running.has(pid)) o.traffic!(count(t)); }), 10_000) : undefined;
    const stop = () => { if (pid) { kill(pid, 'SIGTERM'); timer ??= setTimeout(() => kill(pid, 'SIGKILL'), 3000); } };
    o.signal?.addEventListener('abort', stop, { once: true });
    p.stdout.setEncoding('utf8').on('data', (d) => {
      out += d;
      if (!o.onLine && out.length > 5_000_000) out = out.slice(0, 5_000_000);
      if (o.onLine) for (let i; (i = out.indexOf('\n')) >= 0;) { const line = out.slice(0, i); out = out.slice(i + 1); if (line.trim()) o.onLine(line, stop, (text, last) => { if (last) p.stdin.end(text); else p.stdin.write(text); }); }
    });
    p.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
    p.stdin.on('error', () => {}); // the program may end before reading everything
    p.on('error', (e) => { clearInterval(watch); if (pid) running.delete(pid); clearTimeout(timer); o.signal?.removeEventListener('abort', stop); fail(e); });
    p.on('close', (code) => {
      clearInterval(watch);
      if (pid) { kill(pid, 'SIGKILL'); running.delete(pid); }
      clearTimeout(timer); o.signal?.removeEventListener('abort', stop);
      if (o.signal?.aborted) fail(o.signal.reason); else done({ code, out, err });
    });
    if (o.talk) p.stdin.write(o.input ?? ''); else p.stdin.end(o.input ?? '');
  });
}
