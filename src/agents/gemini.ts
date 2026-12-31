// Gemini, through Google's own Antigravity program (agy) as the person installed it. Learned from Infinitary's client.
// Google lets another app hand whole tasks to the unchanged program, but not use it as a bare model behind another agent.
// So it does and checks steps, and never coordinates. It works from the text it is given: its rules refuse files, commands
// and pages, and anything else that acts stops it. Every run has an empty home of its own, so the person's Antigravity
// settings, skills and tool servers play no part, and nothing is left in their conversations.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { Plain } from '../engine/project.ts';
import type { Allowance, Model } from '../shared/types.ts';
import { left, type Agent, type SignIn } from './agent.ts';
import { find, run, using, type Account } from './process.ts';

const QUIET = { AGY_CLI_DISABLE_AUTO_UPDATE: 'true' }, FILE = { ...QUIET, AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1' };
const SIGNED = '.gemini/antigravity-cli/antigravity-oauth-token', SHARED = '.gemini/antigravity-unified-session', KEYS = 'Library/Keychains';
const RULES = JSON.stringify({ allowNonWorkspaceAccess: false, permissions: { allow: [], ask: [], deny: ['command(*)', 'read_file(*)', 'write_file(*)', 'read_url(*)', 'execute_url(*)', 'download_url(*)', 'mcp(*)'] } });
/** Steps in which nothing is done, and tools that the rules refuse. One of those may try, but not succeed. */
const TALK = new Set(['user_input', 'agent_response', 'finish', 'checkpoint', 'system_message', 'error_message']), REFUSED = /^(run_command|read_file|write_file|read_url|execute_url|download_url)$/;
const LEVELS = ['none', 'low', 'medium', 'high', 'xhigh', 'max'];

/** It says that an attempt failed, but the reason stands only in its log. */
export const failure = (log: string) => [...log.matchAll(/attempt \d+ failed \((.*)\), retrying in /g)].at(-1)?.[1]?.replace(/^(?:[\w ]+: )?(?:Post|Get) "[^"]*": /, '').replace(/^(?:unexpected )?EOF$/, 'The connection was lost.') ?? '';

/** Runs it in a home made for this run. The sign-in is only linked there. Trellis never reads it. */
async function agy(args: string[], { onLine, ...o }: Omit<NonNullable<Parameters<typeof run>[2]>, 'account' | 'cwd' | 'onLine'> & { /** why: what it wrote down about its last attempt that failed. */ onLine?: (line: string, stop: () => void, why: () => string) => void }, account: Account = using.gemini ?? {}) {
  if (account.off) throw new Plain(account.off);
  const home = mkdtempSync(join(tmpdir(), 'trellis-gemini-')), own = account.env?.HOME, from = own ?? homedir(), links = [SIGNED, ...(own ? [] : [KEYS])].filter((f) => existsSync(join(from, f)));
  try {
    for (const d of ['.gemini/antigravity-cli', 'Library', 'work']) mkdirSync(join(home, d), { recursive: true });
    if (!own && existsSync(join(from, SHARED))) writeFileSync(join(home, SHARED), ''); // an empty mark, without which it does not look for the sign-in
    for (const f of links) symlinkSync(join(from, f), join(home, f));
    const why = () => { try { return failure(readFileSync(join(home, '.gemini/antigravity-cli/cli.log'), 'utf8')); } catch { return ''; } };
    return await run('gemini', args, { ...o, ...(onLine ? { onLine: (line, stop) => onLine(line, stop, why) } : {}), cwd: join(home, 'work'), account: { env: { HOME: home, ...(own ? FILE : QUIET) } } });
  } finally { for (const f of links) try { unlinkSync(join(home, f)); } catch { /* it put its own file there */ } rmSync(home, { recursive: true, force: true }); }
}

/** The program cuts a longer message in the middle, at about 190 KB, and answers all the same. */
const LONGEST = 150_000;
/** The whole text in messages that are not cut, each up to the end of a line where there is one. */
export function messages(text: string, most = LONGEST): string[] {
  const all = Buffer.from(text), out: string[] = [];
  for (let at = 0; at < all.length || !out.length;) {
    let end = Math.min(at + most, all.length);
    if (end < all.length) { const line = all.lastIndexOf(10, end - 1) + 1; if (line > at + most / 2) end = line; else while ((all[end]! & 0xc0) === 0x80) end--; } // never inside a letter
    out.push(all.toString('utf8', at, end)); at = end;
  }
  return out.map((part, i) => (out.length === 1 ? part : `${i ? `Part ${i + 1} of ${out.length}. It goes on exactly where the last message ended.\n` : ''}${part}${i < out.length - 1 ? `\n(This was part ${i + 1} of ${out.length}. Do not do the task yet. Wait for the last part.)` : '\n(This was the last part. Now do the task that part 1 describes, from all parts together.)'}`));
}

/** It lists each model once for every level of thinking. */
export function readModels(out: string): Model[] {
  const found = new Map<string, Model>();
  for (const line of out.split('\n')) {
    const [, full, title] = /^([\w.-]+)\t(.+)$/.exec(line.trim()) ?? []; if (!full || !title || /orchestrator/i.test(line)) continue; // two models in one, of which nobody can say which did the work
    const level = LEVELS.find((l) => full.endsWith(`-${l}`)), id = level ? full.slice(0, -level.length - 1) : full, name = title.replace(/\s*\([^)]*\)$/, '');
    const m = found.get(id) ?? { id, name: /^gemini/i.test(name) ? name : `${name} (Antigravity)`, about: '', efforts: [], effort: '' }; found.set(id, m);
    if (level) { m.efforts = LEVELS.filter((l) => l === level || m.efforts.includes(l)); m.effort = m.efforts.includes('high') ? 'high' : m.efforts.at(-1)!; }
  }
  return [...found.values()].sort((a, b) => Number(/^gemini/i.test(b.name)) - Number(/^gemini/i.test(a.name)));
}

/** Its own report, which spends nothing. The models of other companies have limits of their own, shown once they are used. */
export function readUsage(out: string): Allowance {
  const groups: any[] = JSON.parse(out).command?.data?.groups ?? [];
  return groups.flatMap((g) => (g.buckets ?? []).filter((b: any) => typeof b.remaining_fraction === 'number' && /^(5h|weekly)$/.test(b.window)).map((b: any) => ({
    ...(/gemini/i.test(g.name) ? {} : { of: `${g.name}, ${b.window === '5h' ? 'this session' : 'this week'}` }), minutes: b.window === '5h' ? 300 : 10080, left: left(100 - b.remaining_fraction * 100), until: b.reset_time ?? '',
  })).filter((x: Allowance[number]) => !x.of || x.left < 100)).sort((a, b) => Number(!!a.of) - Number(!!b.of) || a.minutes - b.minutes);
}

/** It says itself who is signed in. */
async function who(account?: Account): Promise<string | null> {
  const { code, out, err } = await agy(['login', '--status'], { signal: AbortSignal.timeout(20_000) }, account), said = `${out}\n${err}`;
  if (code === 0) return /Signed in as (\S+?)\.?(?:\s|$)/.exec(said)?.[1] ?? '';
  if (/not signed in|sign in/i.test(said)) return null; throw new Error('no answer');
}

export const gemini: Agent & SignIn = {
  who, off: () => using.gemini?.off,
  async allowance() { return readUsage((await agy(['usage', '--json'], { signal: AbortSignal.timeout(20_000) })).out); },
  async signIn(account, signal, page) {
    // It prints the address of Google's page, and waits for the code that the page shows at the end.
    const { code } = await run('gemini', ['login', '--no-browser'], { account: { env: { ...account.env, ...FILE } }, cwd: tmpdir(), signal, talk: true, onLine(line, _stop, send) {
      const url = /https:\/\/accounts\.google\.com\/[^\s"'<>]+/.exec(line)?.[0]; if (url) page(url, false, (text) => send(`${text}\n`, true));
    } });
    if (code !== 0) throw new Plain('Google did not accept the code. Sign in again, and paste the whole code.');
  },
  async signOut(account) { await run('gemini', ['logout'], { account: { env: { ...account.env, ...FILE } }, cwd: tmpdir(), signal: AbortSignal.timeout(20_000) }); },
  async limits() { const { out, err } = await agy(['--help'], { signal: AbortSignal.timeout(15_000) }); return ['--settings', '--json-schema', '--input-format', '--no-server'].every((x) => `${out}${err}`.includes(x)); },

  async info() {
    const no = (note: string, more = {}) => ({ provider: 'gemini' as const, ok: false, note, models: [], ...more });
    if (!await find('gemini')) return no('Gemini works through Google’s Antigravity CLI, which is not installed. Get it at antigravity.google.', { missing: true });
    if (using.gemini?.off) return no(using.gemini.off);
    try {
      const me = await who(); if (me === null) return no('Gemini is signed out. You can sign in under Settings, Agents and models.', { signedOut: true });
      if (!await gemini.limits()) return no('This version of Antigravity cannot be held to its limits. Update it with “agy update”.', { who: me });
      const list = readModels((await agy(['models'], { signal: AbortSignal.timeout(30_000) })).out);
      return list.length ? { provider: 'gemini', ok: true, note: 'Ready', models: list, who: me } : no('Antigravity did not list any models. Updating it may help.', { who: me });
    } catch { return no('Antigravity did not answer. Check your internet connection and try again.'); }
  },

  async ask({ choice, prompt, signal, schema, web, note, traffic, trouble }) {
    const only = web ? 'Search the web for this task. Do not use any other tool, and do not start helpers.' : 'Everything you need is in this message. Do not use tools, and do not start helpers.';
    let end: { status?: string; error?: string; structured_output?: unknown } | undefined, wrong = '', acted = '', answers = 0; const parts = messages(`${only}\n\n${prompt}`);
    const { err } = await agy(['--input-format=stream-json', '--output-format=stream-json', `--json-schema=${JSON.stringify(schema)}`, `--settings=${RULES}`, '--disable-slash-commands', '--no-server', `--model=${choice.model}`, ...(choice.effort ? [`--effort=${choice.effort}`] : [])], {
      input: parts.map((content) => `${JSON.stringify({ event: 'user', message: { content } })}\n`).join(''), signal, traffic,
      onLine(line, stop, why) {
        const m = JSON.parse(line), s = m.step_update;
        if (s?.step_type === 'error_message') trouble?.(why() || 'It gave no reason.'); else if (s?.step_type === 'agent_response') note('Gemini is responding');
        if (m.event === 'init' && m.init.model !== choice.model) { wrong = m.init.model || 'another model'; stop(); } // never a silent substitution
        const tool = s?.tool_name ?? s?.step_type;
        if (s && !TALK.has(s.step_type) && s.state !== 'ERROR' && !(web && tool === 'search_web') && !(REFUSED.test(tool) && s.state !== 'DONE')) { acted ||= tool; stop(); }
        if (m.event === 'result') { answers++; end = m.result; if (end?.status !== 'SUCCESS') stop(); }
      },
    });
    if (wrong) throw new Plain(`You chose ${choice.name}, but Antigravity started ${wrong} instead, so it was stopped.`);
    if (acted) throw new Plain(`Gemini tried to use a tool (${acted}), which it may not do here, so it was stopped.`);
    if (!end) throw new Plain(`Gemini stopped before finishing. ${err.trim().split('\n').at(-1) ?? ''}`.trim());
    if (end.status !== 'SUCCESS') throw new Plain(`Gemini could not finish. ${end.error ?? 'It gave no reason.'}`);
    if (answers < parts.length) throw new Plain('Gemini stopped before it had read all of the files.');
    if (end.structured_output === undefined) throw new Plain('Gemini did not give a complete answer. Try again.');
    return end.structured_output;
  },
};
