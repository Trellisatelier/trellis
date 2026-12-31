// Codex, through the Codex the person installed, signed in as they left it. It only ever answers from text:
// its file access cannot be held to one folder, so it gets no tools at all,
// except its own web search when a step looks for sources.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Plain } from '../engine/project.ts';
import type { Allowance } from '../shared/types.ts';
import { left, type Agent, type SignIn } from './agent.ts';
import { find, run, using, type Account } from './process.ts';

/** Always turned off. Anything not on this list that acts is caught while it runs. */
const TOOLS = /shell_tool|unified_exec$|^apps$|plugin|multi_agent$|browser|image_generation|view_image|tool_suggest|skill|sleep_tool|^hooks$|memories|goals/;
const TALK = new Set(['agent_message', 'reasoning', 'error', 'todo_list']);
/** Newer models reach every tool, web search too, through a script that has no files or network of its own.
 *  Commands, file changes, connected tools and searches inside it are still told one by one, and caught.
 *  ponytail: a small tool without its own event, such as the clock, goes unseen in there. */
const SCRIPT = new Set(['exec', 'wait']);

const toolsOn = async (signal: AbortSignal) => (await run('codex', ['features', 'list'], { signal })).out.split('\n').map((l) => l.trim().split(/\s+/)).filter((f) => f.at(-1) === 'true' && TOOLS.test(f[0]!)).map((f) => f[0]!);

/** Asks Codex the way its own app does, and hears what it says until it is stopped. */
async function server(method: string, params: object | undefined, signal: AbortSignal, account: Account | undefined, hear: (m: any, stop: () => void) => void) {
  const say = (x: object) => `${JSON.stringify(x)}\n`;
  await run('codex', ['app-server'], {
    input: say({ id: 1, method: 'initialize', params: { clientInfo: { name: 'trellis', version: '1' } } }), talk: true, cwd: tmpdir(), signal, ...(account ? { account } : {}),
    onLine(line, stop, send) { const m = JSON.parse(line); if (m.id === 1) { send(say({ method: 'initialized' })); send(say({ id: 2, method, params })); } else hear(m, stop); },
  });
}

async function allowance(): Promise<Allowance> {
  let found: Allowance = [];
  await server('account/rateLimits/read', undefined, AbortSignal.timeout(20_000), undefined, (m, stop) => {
    if (m.id !== 2) return;
    const r = m.result?.rateLimits ?? {};
    found = [r.primary, r.secondary].filter((x) => typeof x?.usedPercent === 'number' && x.windowDurationMins).sort((a, b) => a.windowDurationMins - b.windowDurationMins).map((x) => ({ minutes: x.windowDurationMins, left: left(x.usedPercent), until: x.resetsAt ? new Date(x.resetsAt * 1000).toISOString() : '' }));
    stop();
  });
  return found;
}

/** Codex says who is signed in. The sign-in itself is never read. */
async function who(account?: Account): Promise<string | null> {
  let r: { account?: { email?: string | null; planType?: string } | null } | undefined;
  await server('account/read', {}, AbortSignal.timeout(20_000), account, (m, stop) => { if (m.id === 2) { r = m.result; stop(); } });
  if (!r) throw new Error('no answer'); const a = r.account, plan = a?.planType && a.planType !== 'unknown' ? a.planType[0]!.toUpperCase() + a.planType.slice(1) : '';
  return a ? [a.email, plan].filter(Boolean).join(', ') : null;
}

export const codex: Agent & SignIn = {
  allowance, who, sees: true, off: () => using.codex?.off,
  async signIn(account, signal, page) {
    let wrong = '';
    await server('account/login/start', { type: 'chatgpt' }, signal, account, (m, stop) => {
      if (m.id === 2) { if (m.result?.authUrl) page(m.result.authUrl, false); else { wrong = m.error?.message ?? 'It gave no reason.'; stop(); } }
      if (m.method === 'account/login/completed') { if (!m.params?.success) wrong = m.params?.error ?? 'It gave no reason.'; stop(); }
    });
    if (wrong) throw new Plain(`Codex could not sign in. ${wrong}`);
  },
  async signOut(account) { await run('codex', ['logout'], { account, signal: AbortSignal.timeout(20_000) }); },
  limits: async () => (await toolsOn(AbortSignal.timeout(15_000))).includes('shell_tool'),

  async info() {
    const no = (note: string, more = {}) => ({ provider: 'codex' as const, ok: false, note, models: [], ...more });
    if (!await find('codex')) return no('Codex is not installed. Get it at openai.com/codex.', { missing: true });
    if (using.codex?.off) return no(using.codex.off);
    try {
      const signal = AbortSignal.timeout(20_000);
      const me = await who(); if (me === null) return no('Codex is signed out. You can sign in under Settings, Agents and models.', { signedOut: true });
      const list = JSON.parse((await run('codex', ['debug', 'models'], { signal })).out).models
        .filter((m: any) => m.visibility === 'list').sort((a: any, b: any) => a.priority - b.priority)
        .map((m: any) => ({ id: m.slug, name: `Codex ${m.display_name}`, about: m.description ?? '', efforts: (m.supported_reasoning_levels ?? []).map((l: any) => l.effort), effort: m.default_reasoning_level ?? '' }));
      return list.length ? { provider: 'codex', ok: true, note: 'Ready', models: list, who: me } : no('Codex did not list any models. Updating Codex may help.', { who: me });
    } catch { return no('Codex did not answer. Check your internet connection and try again.'); }
  },

  async ask({ choice, prompt, signal, schema, web, note, usage, traffic, trouble, pictures = [] }) {
    const dir = mkdtempSync(join(tmpdir(), 'trellis-ask-')); // empty, apart from the shape of the answer
    try {
      writeFileSync(join(dir, 'answer.json'), JSON.stringify(schema));
      const shown = pictures.map((p, i) => { const f = join(dir, `picture-${i + 1}.png`); writeFileSync(f, p); return f; }), on = await toolsOn(signal);
      if (!on.includes('shell_tool')) throw new Plain('This version of Codex cannot be held to its limits. Update Codex, or Trellis.');
      let last = '', failed = '', acted = '';
      const { err } = await run('codex', ['exec', ...shown.flatMap((f) => ['-i', f]), '--json', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check', '-s', 'read-only', '-c', `web_search="${web ? 'live' : 'disabled'}"`, '-c', 'project_doc_max_bytes=0', '-c', 'agents.enabled=false',
        ...(choice.effort ? ['-c', `model_reasoning_effort=${JSON.stringify(choice.effort)}`] : []), ...on.flatMap((t) => ['--disable', t]), '--output-schema', join(dir, 'answer.json'), '-m', choice.model, '-'], {
        cwd: dir, input: prompt, signal, traffic,
        onLine(line, stop) {
          const m = JSON.parse(line);
          // Do not surface model reasoning, queries or partial response text.
          if (m.type === 'thread.started' || m.type === 'turn.started') note('Codex started the request');
          else if (m.type === 'item.started' || m.type === 'item.completed') note(m.item?.type === 'web_search' ? 'Checking public sources' : 'Codex is responding');
          if (m.item && !TALK.has(m.item.type) && !(web && m.item.type === 'web_search') && !(m.item.type === 'tool_call' && SCRIPT.has(m.item.tool))) { acted = m.item.type === 'tool_call' && m.item.tool || m.item.type; stop(); }
          if (m.type === 'item.completed' && m.item.type === 'agent_message') last = m.item.text;
          if (m.type === 'error' && /^Reconnecting/.test(m.message)) trouble?.(/\((.+)\)\s*$/s.exec(m.message)?.[1] ?? 'The connection was lost.');
          if (m.type === 'turn.completed') usage?.(m.usage);
          if (m.type === 'turn.failed') failed = m.error?.message ?? 'It gave no reason.';
        },
      });
      if (acted) throw new Plain(`Codex tried to use a tool (${acted}), which it may not do here, so it was stopped.`);
      if (failed) { let why = failed; try { why = JSON.parse(failed).error.message; } catch { /* already plain */ } throw new Plain(`Codex could not finish. ${why}`); }
      try { return JSON.parse(last); } catch { throw new Plain(`Codex stopped before finishing. ${err.trim().split('\n').at(-1) ?? ''}`.trim()); }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  },
};
