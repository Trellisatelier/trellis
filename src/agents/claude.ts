// Claude, through the Claude Code the person installed, signed in as they left it.
import { tmpdir } from 'node:os';
import { basename } from 'node:path';
import { Plain } from '../engine/project.ts';
import type { Allowance, Model } from '../shared/types.ts';
import { left, type Agent, type Job, type SignIn } from './agent.ts';
import { find, run, using, type Account } from './process.ts';

const ENV = { CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' };
// --restricted holds the file tools to the working folder and ignores the person's own settings and hooks.
// No command, web or connector tools are given at all.
const LIMITS = ['--restricted', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence', '--permission-mode', 'acceptEdits', '--permission-prompts', 'none'];
const DOING: Record<string, string> = { Read: 'Reading', Write: 'Writing', Edit: 'Revising' };

async function models(): Promise<Model[]> {
  let found: Model[] = [];
  const ask = JSON.stringify({ type: 'control_request', request_id: 'models', request: { subtype: 'initialize' } });
  await run('claude', ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', ...LIMITS], {
    input: `${ask}\n`, env: ENV, signal: AbortSignal.timeout(20_000),
    onLine(line, stop) {
      const m = JSON.parse(line);
      if (m.type !== 'control_response') return;
      found = (m.response.response?.models ?? []).filter((x: any) => x.value !== 'default' && x.resolvedModel)
        .map((x: any) => ({ id: x.resolvedModel, name: `Claude ${x.displayName}`, about: x.description ?? '', efforts: x.supportedEffortLevels ?? [], effort: x.supportsEffort ? 'high' : '' }));
      stop();
    },
  });
  return found;
}

/** Asked the same way as the list of models. The person's sign-in is never read. */
async function allowance(): Promise<Allowance> {
  let found: Allowance = []; const ask = (id: string, subtype: string) => `${JSON.stringify({ type: 'control_request', request_id: id, request: { subtype } })}\n`;
  await run('claude', ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', ...LIMITS], {
    input: ask('begin', 'initialize'), talk: true, cwd: tmpdir(), env: ENV, signal: AbortSignal.timeout(20_000),
    onLine(line, stop, send) {
      const m = JSON.parse(line); if (m.type !== 'control_response') return;
      if (m.response.request_id === 'begin') return send(ask('usage', 'get_usage'));
      const r = m.response.response?.rate_limits ?? {};
      found = ([['five_hour', 300], ['seven_day', 10080]] as const).filter(([k]) => typeof r[k]?.utilization === 'number').map(([k, minutes]) => ({ minutes, left: left(r[k].utilization), until: r[k].resets_at ?? '' }));
      stop();
    },
  });
  return found;
}

/** Claude Code says who is signed in. The sign-in itself is never read. */
async function who(account?: Account): Promise<string | null> {
  const s = JSON.parse((await run('claude', ['auth', 'status'], { ...(account ? { account } : {}), signal: AbortSignal.timeout(15_000) })).out);
  return s.loggedIn ? [s.email, s.subscriptionType && s.subscriptionType[0].toUpperCase() + s.subscriptionType.slice(1)].filter(Boolean).join(', ') : null;
}

export const claude: Agent & SignIn = {
  allowance, who, sees: true, off: () => using.claude?.off,
  async signIn(account, signal, page) {
    // It opens the browser itself and hears from the page. The address it prints is for a page that shows a code instead.
    await run('claude', ['auth', 'login', '--claudeai'], { account, signal, talk: true, onLine(line, _stop, send) {
      const url = line.match(/https:\/\/[^\s"'<>]+/g)?.find((u) => !/redirect_uri=https?(%3A|:)(%2F|\/){2}(localhost|127\.0\.0\.1)/i.test(u)); if (url) page(url, true, (text) => send(`${text}\n`, true));
    } });
  },
  async signOut(account) { await run('claude', ['auth', 'logout'], { account, signal: AbortSignal.timeout(20_000) }); },
  async info() {
    const no = (note: string, more = {}) => ({ provider: 'claude' as const, ok: false, note, models: [], ...more });
    if (!await find('claude')) return no('Claude Code is not installed. Get it at claude.com/claude-code.', { missing: true });
    if (using.claude?.off) return no(using.claude.off);
    try {
      const me = await who(); if (me === null) return no('Claude is signed out. You can sign in under Settings, Agents and models.', { signedOut: true });
      const list = await models();
      return list.length ? { provider: 'claude', ok: true, note: 'Ready', models: list, who: me } : no('Claude did not list any models. Updating Claude Code may help.', { who: me });
    } catch { return no('Claude did not answer. Check your internet connection and try again.'); }
  },

  async limits() { const { out } = await run('claude', ['--help'], { signal: AbortSignal.timeout(15_000) }); return out.includes('--restricted') && out.includes('--json-schema'); },

  async ask({ schema, web, pictures, ...job }) {
    const end = await talk(job, [...(web ? ['--tools', 'WebSearch', '--allowedTools', 'WebSearch'] : ['--tools', '']), '--json-schema', JSON.stringify(schema)], { cwd: tmpdir(), pictures });
    if (end.structured_output === undefined) throw new Plain('Claude did not give a complete answer. Try again.');
    return end.structured_output;
  },

  async work({ folder, ...job }) { await talk(job, ['--tools', 'Read,Write,Edit,Glob,Grep'], { cwd: folder }); },
};

type End = { is_error?: boolean; result?: string; structured_output?: unknown };
async function talk({ choice, prompt, signal, note, usage, traffic, trouble }: Job, tools: string[], { cwd, pictures = [] }: { cwd: string; pictures?: Buffer[] | undefined }): Promise<End> {
  let end: End | undefined, wrong = '';
  const { err } = await run('claude', ['-p', ...(pictures.length ? ['--input-format', 'stream-json'] : []), '--output-format', 'stream-json', '--verbose', ...LIMITS, '--model', choice.model, ...(choice.effort ? ['--effort', choice.effort] : []), ...tools], {
    cwd, env: ENV, signal, traffic,
    input: pictures.length ? `${JSON.stringify({ type: 'user', message: { role: 'user', content: [...pictures.map((p) => ({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: p.toString('base64') } })), { type: 'text', text: prompt }] } })}\n` : prompt,
    onLine(line, stop) {
      const m = JSON.parse(line);
      const model = m.type === 'system' && m.subtype === 'init' ? m.model : m.type === 'assistant' ? m.message?.model : undefined;
      if (model && model !== '<synthetic>' && !String(model).startsWith(choice.model)) { wrong = model; stop(); } // never a silent substitution
      if (m.type === 'system' && m.subtype === 'api_retry') trouble?.(String(m.error ?? 'unknown').replaceAll('_', ' ') + (m.error_status ? ` (${m.error_status})` : ''));
      if (m.type === 'assistant') trouble?.('');
      if (m.type === 'assistant') for (const c of m.message?.content ?? []) if (c.type === 'tool_use' && c.name !== 'StructuredOutput') note(DOING[c.name] && c.input?.file_path ? `${DOING[c.name]} ${basename(c.input.file_path)}` : 'Looking through the files');
      if (m.type === 'result') { end = m; usage?.(m.usage); }
    },
  });
  if (wrong) throw new Plain(`You chose ${choice.name}, but Claude started ${wrong} instead, so it was stopped.`);
  if (!end) throw new Plain(`Claude stopped before finishing. ${err.trim().split('\n').at(-1) ?? ''}`.trim());
  if (end.is_error) throw new Plain(`Claude could not finish. ${end.result ?? ''}`.trim());
  return end;
}
