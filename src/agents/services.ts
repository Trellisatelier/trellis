// Agents that are reached with the person's own key, in the chat format of OpenAI that all of these services speak.
// They get text and give an answer in a fixed form. They have no tools and cannot open files or search the web.
// Like the programs' own sign-ins, a key is kept in a file that only this user account can read.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { isIPv4 } from 'node:net';
import { dirname } from 'node:path';
import { Plain } from '../engine/project.ts';
import type { AgentInfo, Allowance, Model, NewConnection, Provider, Signing } from '../shared/types.ts';
import { SERVICES, type Kind } from '../shared/who.ts';
import { left, type Agent, type Agents, type Job } from './agent.ts';

type Kept = { key: string; name: string; address: string; models: Model[] };
type Service = Exclude<Provider, 'claude' | 'codex'>;
type Look = { tell: (s: Signing | null) => void; open: (url: string) => void };
const ADDRESS: Record<Exclude<Kind, 'custom' | 'bedrock'>, string> = { openrouter: 'https://openrouter.ai/api/v1', grok: 'https://api.x.ai/v1', kimi: 'https://api.kimi.com/coding/v1', opencode: 'https://opencode.ai/inference/go/openai/v1' };
const EFFORTS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'], TRY = { type: 'object', additionalProperties: false, required: ['ready'], properties: { ready: { type: 'boolean' } } };

/** Not encrypted is allowed only where the words do not cross the internet. */
const nearby = (host: string) => host === 'localhost' || host === '[::1]' || host.endsWith('.local') || (isIPv4(host) && /^(127|10|192\.168|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\./.test(host));
export function addressOf(text: string): string {
  let u: URL; try { u = new URL(text.trim()); } catch { throw new Plain('Write the whole address, such as https://example.org/v1.'); }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.search || u.hash) throw new Plain('Write only the address, such as https://example.org/v1, and put the key in its own box.');
  if (u.protocol === 'http:' && !nearby(u.hostname)) throw new Plain('This address is not encrypted, so others could read your key and your files. Use one that starts with https.');
  return u.href.replace(/\/+$/, '').replace(/\/(chat\/completions|models)$/, '');
}

/** What is wrong with an answer, measured against the form it should have, or nothing. */
export function misfit(schema: any, value: unknown, at = 'the answer'): string {
  const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value, types = [schema.type ?? type].flat();
  if (!types.includes(type) && !(types.includes('integer') && Number.isInteger(value))) return `${at} must be ${types.join(' or ')}`;
  if (schema.enum && !schema.enum.includes(value)) return `${at} must be one of ${schema.enum.join(', ')}`;
  if (type === 'array') for (const [i, x] of (value as unknown[]).entries()) { const p = misfit(schema.items ?? {}, x, `${at}[${i}]`); if (p) return p; }
  if (type === 'object') { const o = value as Record<string, unknown>; for (const k of schema.required ?? []) if (!Object.hasOwn(o, k)) return `${at} has no "${k}"`; for (const [k, s] of Object.entries(schema.properties ?? {})) if (Object.hasOwn(o, k)) { const p = misfit(s, o[k], `${at}.${k}`); if (p) return p; } }
  return '';
}

/** Reads the parts of a reply as they come. A long answer sends something all the time, so the connection stays open. */
async function answerOf(r: Response, usage?: Job['usage']): Promise<string> {
  let text = '', end = ''; const take = (c: any) => { if (c?.usage) usage?.(c.usage); if (c?.error) throw new Refused(200, String(c.error.message ?? '')); const x = c?.choices?.[0]; text += x?.delta?.content ?? x?.message?.content ?? ''; end = x?.finish_reason ?? end; if (text.length > 5_000_000) throw new Plain('The answer is too long.'); };
  if (/json/.test(r.headers.get('content-type') ?? '')) take(await r.json());
  else {
    let rest = ''; const read = (line: string) => { const d = /^data: ?(.*)$/.exec(line.trim())?.[1]; if (d && d !== '[DONE]') take(JSON.parse(d)); }, words = new TextDecoder();
    for await (const bytes of r.body!) { rest += words.decode(bytes, { stream: true }); const lines = rest.split('\n'); rest = lines.pop()!; lines.forEach(read); }
    read(rest);
  }
  if (end === 'length') throw new Plain('The answer was cut off, because it was longer than this model can write. Ask for something shorter, or choose another model.');
  return text;
}

class Refused extends Error { readonly status: number; constructor(status: number, why: string) { super(why); this.status = status; } }

export class Services {
  private readonly agents: Agents; private readonly file: string; private readonly look: Look; private readonly at: typeof ADDRESS;
  private kept: Partial<Record<Service, Kept>> = {}; private now: { stop: AbortController; url: string } | undefined;
  private readonly found = new Map<Service, Model[]>();

  /** Puts an agent for every connection among the others, and takes it out again when it is disconnected. */
  constructor(agents: Agents, file: string, look: Look, at = ADDRESS) {
    this.agents = agents; this.file = file; this.look = look; this.at = at;
    if (existsSync(file)) try { this.kept = JSON.parse(readFileSync(file, 'utf8')); } catch { this.kept = {}; }
    for (const p of this.list()) agents[p] = this.agent(p);
  }
  list() { return Object.keys(this.kept) as Service[]; }

  /** Nothing is connected until the service has accepted the key. The models are chosen after that. */
  async connect(x: NewConnection): Promise<Service> {
    const custom = x.kind === 'custom', key = x.key.trim(), p: Service = custom ? `custom-${randomUUID().slice(0, 8)}` : x.kind as Service;
    if (!custom && !key) throw new Plain('Paste the key first.');
    if (key && !/^[\x21-\x7e]{1,8000}$/.test(key)) throw new Plain('This does not look like a key. Copy it again, without spaces.');
    if (custom && !x.name?.trim()) throw new Plain('Give the connection a name.');
    const region = x.address?.trim() || 'us-east-1'; if (x.kind === 'bedrock' && !/^[a-z]{2}(-[a-z]+)+-\d$/.test(region)) throw new Plain('Write the region the way AWS does, such as us-east-1.');
    return this.add(p, { key, name: custom ? x.name!.trim().slice(0, 40) : SERVICES[x.kind].name, address: x.kind === 'custom' ? addressOf(x.address ?? '') : x.kind === 'bedrock' ? `https://bedrock-mantle.${region}.api.aws/v1` : this.at[x.kind], models: [] });
  }
  private async add(p: Service, c: Kept) {
    const all = await this.ask(c, p); this.found.set(p, all); // a wrong key or address ends here
    this.kept[p] = { ...c, models: (this.kept[p]?.models ?? []).filter((m) => all.some((x) => x.id === m.id)) }; this.agents[p] = this.agent(p); this.save(); return p;
  }

  /** Signs in on OpenRouter's own page, which gives Trellis a key that the person can take back there. */
  async signIn() {
    if (this.now) throw new Plain('Another sign-in is still open. Finish or cancel it first.');
    const stop = new AbortController(), secret = randomBytes(32).toString('base64url'), path = `/${randomUUID()}`, late = setTimeout(() => stop.abort(new Plain('Nobody signed in within five minutes, so the sign-in was stopped.')), 5 * 60_000), base = this.at.openrouter;
    const mine = this.now = { stop, url: '' }; this.look.tell({ provider: 'openrouter', page: false, code: false });
    const server = createServer(); try {
      const code = new Promise<string>((done, fail) => {
        stop.signal.addEventListener('abort', () => fail(stop.signal.reason));
        server.on('request', (q, r) => { const u = new URL(q.url ?? '/', 'http://x'), c = u.searchParams.get('code'); if (u.pathname !== path || !c) return void r.writeHead(404).end(); r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', connection: 'close' }).end('<!doctype html><title>Trellis</title><p style="font:18px system-ui;margin:20vh auto;text-align:center">You are signed in. You can close this page and go back to Trellis.'); done(c); });
      }); code.catch(() => {});
      await new Promise<void>((ok, no) => { server.on('error', no); server.listen(0, '127.0.0.1', ok); }); stop.signal.throwIfAborted();
      mine.url = `${new URL(base).origin}/auth?${new URLSearchParams({ callback_url: `http://127.0.0.1:${(server.address() as { port: number }).port}${path}`, code_challenge: createHash('sha256').update(secret).digest('base64url'), code_challenge_method: 'S256' })}`;
      this.look.open(mine.url); this.look.tell({ provider: 'openrouter', page: true, code: false });
      const r = await fetch(`${base}/auth/keys`, { method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: await code, code_verifier: secret, code_challenge_method: 'S256' }), signal: AbortSignal.any([stop.signal, AbortSignal.timeout(30_000)]) }), key = r.ok && (await r.json() as { key?: unknown }).key;
      if (typeof key !== 'string' || !key) throw new Plain('OpenRouter did not finish the sign-in. Try again.');
      await this.add('openrouter', { key, name: SERVICES.openrouter.name, address: base, models: [] });
    } catch (e) { if (stop.signal.aborted && !(stop.signal.reason instanceof Plain)) return; throw stop.signal.aborted ? stop.signal.reason : e instanceof Plain ? e : new Plain('OpenRouter could not be reached. Check your internet connection and try again.'); }
    finally { clearTimeout(late); server.close(); server.closeAllConnections(); this.now = undefined; this.look.tell(null); }
  }
  cancel() { this.now?.stop.abort(); }
  page() { if (this.now?.url) this.look.open(this.now.url); }

  /** Every model this connection offers now. */
  async offered(p: Provider): Promise<Model[]> { const c = this.of(p); if (!this.found.has(p as Service)) this.found.set(p as Service, await this.ask(c, p)); return this.found.get(p as Service)!; }

  /** The models that can be chosen in Trellis. Each new one first has to answer a tiny question in a fixed form, so what is offered really works. */
  async choose(p: Provider, ids: string[]): Promise<string[]> {
    const c = this.of(p), all = await this.offered(p), failed: string[] = [], chosen = [...new Set(ids.map((x) => x.trim()).filter(Boolean))].slice(0, 30).map((id): Model => all.find((m) => m.id === id) ?? { id, name: id, efforts: [], effort: '' });
    const good = await Promise.all(chosen.map(async (m) => {
      if (c.models.some((x) => x.id === m.id)) return m;
      try { await this.agent(p as Service).ask({ choice: { provider: p, model: m.id, name: m.name, effort: '' }, prompt: 'This only tests the connection. Set ready to true.', schema: TRY, signal: AbortSignal.timeout(90_000), note: () => {} }); return m; }
      catch (e) { failed.push(`${m.name}: ${e instanceof Plain ? e.message : 'It did not answer.'}`); return undefined; }
    }));
    c.models = good.filter((m) => m !== undefined); this.save(); return failed;
  }

  disconnect(p: Provider) { this.of(p); delete this.kept[p as Service]; delete this.agents[p]; this.found.delete(p as Service); this.save(); }

  private of(p: Provider): Kept { const c = Object.hasOwn(this.kept, p) ? this.kept[p as Service] : undefined; if (!c) throw new Plain('This connection is no longer there.'); return c; }
  private save() { mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 }); const next = `${this.file}.new`; writeFileSync(next, JSON.stringify(this.kept), { mode: 0o600 }); chmodSync(next, 0o600); renameSync(next, this.file); }

  /** One request, only to the connection's own address. Never says the key, also not when the service repeats it. */
  private async call(c: Kept, url: string, signal: AbortSignal, body?: object): Promise<Response> {
    let r: Response; try { r = await fetch(url, { method: body ? 'POST' : 'GET', redirect: 'error', signal, headers: { ...(c.key ? { authorization: `Bearer ${c.key}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}), 'user-agent': 'Trellis' }, ...(body ? { body: JSON.stringify(body) } : {}) }); }
    catch (e) { signal.throwIfAborted(); console.error(`${c.name}: ${(e as Error).message}`); throw new Plain(`${c.name} could not be reached. Check the address and your internet connection.`); }
    if (r.ok) return r;
    let why = (await r.text().catch(() => '')).slice(0, 4000); try { const j = JSON.parse(why); why = String(j.error?.metadata?.raw ?? j.error?.message ?? j.message ?? j.error ?? ''); } catch { /* it is plain text */ }
    throw new Refused(r.status, /<html|<!doctype/i.test(why) ? '' : why);
  }
  private say(c: Kept, e: unknown): never {
    if (!(e instanceof Refused)) throw e;
    const why = (c.key ? e.message.replaceAll(c.key, '…') : e.message).replace(/\s+/g, ' ').trim().slice(0, 300), said = why ? ` It said: ${why}` : '';
    throw new Plain(e.status === 401 || e.status === 403 ? `${c.name} did not accept the key for this.${said}` : e.status === 402 ? `${c.name} has no credit left.${said}` : e.status === 429 ? `${c.name} has reached a limit. Wait a little and try again.${said}` : e.status === 404 ? `${c.name} did not find what was asked for.${said || ' Many addresses end in /v1.'}` : `${c.name} could not answer.${said}`);
  }

  private async ask(c: Kept, p: Provider): Promise<Model[]> {
    const late = AbortSignal.timeout(20_000), list = p === 'openrouter' ? '/models/user' : '/models', from = p === 'opencode' && c.address === ADDRESS.opencode ? 'https://opencode.ai/inference/go/v1' : c.address;
    const got = await this.call(c, from + list, late).then((r) => r.json()).catch((e) => { if (p.startsWith('custom-') && e instanceof Refused && [404, 405, 501].includes(e.status)) return {}; if (e?.name === 'TimeoutError' || e instanceof SyntaxError) throw new Plain(`${c.name} did not give a list of models. Check the address.`); return this.say(c, e); }) as { data?: unknown };
    return (Array.isArray(got.data) ? got.data : []).filter((m) => typeof m?.id === 'string' && !/^~|^openrouter\/|embed|rerank|whisper|tts|image|video|moderation/i.test(m.id) // names that change what they mean, and models that do not write
      && (!m.type || !['decision', 'embedding', 'image', 'video', 'classifier'].includes(m.type)) && (!m.api || m.api['chat-completions']) && (!m.architecture?.output_modalities || m.architecture.output_modalities.includes('text')) && (!m.supported_parameters || m.supported_parameters.includes('structured_outputs')))
      .map((m): Model => { const e = m.reasoning?.supported_efforts ?? m.capabilities?.reasoning?.effort, efforts = EFFORTS.filter((x) => Array.isArray(e) && e.includes(x)); return { id: m.id, name: String(m.name ?? m.id).slice(0, 80), ...(m.description ? { about: String(m.description).split(/(?<=[.!?])\s/)[0]!.slice(0, 200) } : {}), efforts, effort: efforts.includes(m.reasoning?.default_effort) ? m.reasoning.default_effort : efforts.includes('medium') ? 'medium' : efforts[0] ?? '' }; })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  private agent(p: Service): Agent {
    const c = () => this.of(p);
    return {
      web: false, limits: async () => true, // it has no tools at all
      info: async (): Promise<AgentInfo> => ({ provider: p, name: c().name, ok: c().models.length > 0, note: c().models.length ? '' : `Choose the models of ${c().name} under Settings, Agents and models.`, models: c().models, at: 'own', ...(kindIs(p, 'custom', 'bedrock') ? { who: new URL(c().address).host } : {}) }),
      allowance: () => this.allowance(p),
      ask: async ({ choice, prompt, schema, signal, web, usage }: Job & { schema: object; web?: boolean }) => {
        if (web) throw new Plain(`${c().name} cannot search the web here.`);
        let formed = true, wrong = '';
        for (let tryNo = 1; ; tryNo++) {
          const text = await this.call(c(), `${c().address}/chat/completions`, signal, {
            model: choice.model, stream: true, messages: [{ role: 'user', content: `${prompt}\n\nAnswer with one JSON object and nothing else. It must follow this JSON Schema exactly:\n${JSON.stringify(schema)}${wrong && `\n\nYour last answer did not follow it: ${wrong}.`}` }],
            ...(choice.effort ? { reasoning_effort: choice.effort } : {}), ...(formed ? { response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema } } } : {}),
            ...(p === 'openrouter' ? { provider: { data_collection: 'deny', require_parameters: true } } : {}), // only companies that do not keep or train on what they are sent
          }).then((response) => answerOf(response, usage)).catch((e) => { if (e instanceof Refused && e.status === 400 && formed && p !== 'openrouter') return null; signal.throwIfAborted(); if (e instanceof SyntaxError || e instanceof TypeError) throw new Plain(`The answer of ${c().name} broke off. Try again.`); return this.say(c(), e); });
          if (text === null) { formed = false; continue; } // some do not know this setting; the form is checked below in any case
          try { const value = JSON.parse(text.replace(/^[\s\S]*?<\/think>/, '').trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/, '$1')); wrong = misfit(schema, value); if (!wrong) return value; } catch { wrong = 'it was not JSON'; }
          if (tryNo >= 3) throw new Plain(`${choice.name} did not answer in the form Trellis needs. Choose another model for this.`);
        }
      },
    };
  }

  private async allowance(p: Service): Promise<Allowance> {
    const c = this.of(p), get = (path: string) => this.call(c, c.address + path, AbortSignal.timeout(20_000)).then((r) => r.json()) as Promise<any>;
    if (p === 'openrouter') { const { limit, limit_remaining: rest } = (await get('/key')).data ?? {}; return limit > 0 && typeof rest === 'number' ? [{ of: `Limit of this key, $${limit}`, minutes: 0, left: left(100 - (100 * rest) / limit), until: '' }] : []; }
    if (p === 'kimi') { const u = (await get('/usages')).usages ?? {}; return ([['limit_5h', 300], ['limit_7d', 10080], ['limit_month_total', 0]] as const).filter(([k]) => typeof u[k]?.used_ratio === 'number').map(([k, minutes]) => ({ ...(minutes ? {} : { of: 'This month' }), minutes, left: left(100 * u[k].used_ratio), until: Date.parse(u[k].reset_time) ? new Date(u[k].reset_time).toISOString() : '' })); }
    return [];
  }
}
const kindIs = (p: string, ...k: Kind[]) => k.some((x) => p === x || p.startsWith(`${x}-`));
