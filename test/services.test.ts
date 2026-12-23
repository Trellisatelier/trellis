import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import type { Agents } from '../src/agents/agent.ts';
import { addressOf, misfit, Services } from '../src/agents/services.ts';
import { apply, usualOf } from '../src/shared/plan.ts';
import type { AgentInfo, Choice, Provider } from '../src/shared/types.ts';
import { maker } from '../src/shared/who.ts';
import { step } from './make.ts';

// a stand-in service on this computer, with a stand-in key
const KEY = 'stand-in-key', seen: { url: string; key: string; body: any }[] = [];
let reply: (body: any) => { status?: number; text?: string; parts?: string[] } = () => ({});
const MODELS = [{ id: 'anthropic/claude-x', name: 'Claude X', description: 'Writes well. And more.', reasoning: { supported_efforts: ['high', 'low'], default_effort: 'high' }, supported_parameters: ['structured_outputs'], architecture: { output_modalities: ['text'] } }, { id: 'google/gemini-y', name: 'Gemini Y' }, { id: '~google/latest' }, { id: 'openrouter/auto' }, { id: 'text-embedding-3' }, { id: 'old/model', supported_parameters: ['tools'] }];
const read = async (q: IncomingMessage) => { let s = ''; for await (const x of q) s += x; return s ? JSON.parse(s) : undefined; };
const server = createServer(async (q, r) => {
  const body = await read(q), key = (q.headers.authorization ?? '').replace('Bearer ', ''), json = (status: number, x: unknown) => r.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(x)); seen.push({ url: q.url!, key, body });
  if (q.url === '/v1/auth/keys') return json(200, { key: body.code === 'good' && body.code_verifier ? KEY : '' });
  if (key !== KEY) return json(401, { error: { message: `No such key: ${key}` } });
  if (q.url === '/v1/models/user' || q.url === '/v1/models') return json(200, { data: MODELS });
  if (q.url === '/v1/key') return json(200, { data: { limit: 20, limit_remaining: 5 } });
  if (q.url === '/v1/usages') return json(200, { usages: { limit_5h: { used_ratio: 0.25, reset_time: '2026-12-22T13:00:00Z' }, limit_7d: { used_ratio: 0.5, reset_time: 'x' } } });
  if (q.url !== '/v1/chat/completions') return json(404, {});
  const a = reply(body); if (a.status) return json(a.status, { error: { message: a.text } });
  r.writeHead(200, { 'content-type': 'text/event-stream' }); for (const p of a.parts ?? [a.text ?? '{"ready":true}']) r.write(`data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n\n`); r.end('data: [DONE]\n\n');
});
await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok)); after(() => { server.close(); server.closeAllConnections(); });
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`, at = { openrouter: base, grok: base, kimi: base, opencode: base };
const setup = (file = join(mkdtempSync(join(tmpdir(), 'trellis-svc-')), 'sign-ins', 'services.json')) => { const agents: Agents = {}, opened: string[] = [], told: unknown[] = []; return { agents, opened, told, file, s: new Services(agents, file, { tell: (x) => { told.push(x); }, open: (u) => { opened.push(u); } }, at) }; };
const FORM = { type: 'object', additionalProperties: false, required: ['word'], properties: { word: { type: 'string' } } }, ask = (agents: Agents, provider: Provider, more = {}) => agents[provider]!.ask({ choice: { provider, model: 'anthropic/claude-x', name: 'Claude X', effort: 'high' }, prompt: 'Say hi', schema: FORM, signal: new AbortController().signal, note() {}, ...more });

test('a service is connected with a key, its models are tried, and it answers in the form that was asked for', async () => {
  const t = setup(); reply = () => ({}); await assert.rejects(t.s.connect({ kind: 'openrouter', key: 'wrong' }), (e: Error) => /did not accept the key/.test(e.message) && !e.message.includes('wrong')); assert.deepEqual([t.s.list(), existsSync(t.file)], [[], false]);
  assert.equal(await t.s.connect({ kind: 'openrouter', key: ` ${KEY} ` }), 'openrouter'); assert.equal(statSync(t.file).mode & 0o777, 0o600); assert.equal((await t.agents.openrouter!.info()).ok, false, 'no model was chosen yet');
  assert.deepEqual((await t.s.offered('openrouter')).map((m) => [m.id, m.about, m.efforts, m.effort]), [['anthropic/claude-x', 'Writes well.', ['low', 'high'], 'high'], ['google/gemini-y', undefined, [], '']]);
  reply = (b) => (b.model === 'google/gemini-y' ? { status: 402, text: 'Add credit.' } : {}); assert.deepEqual(await t.s.choose('openrouter', ['anthropic/claude-x', 'google/gemini-y']), ['Gemini Y: OpenRouter has no credit left. It said: Add credit.']);
  const i = await t.agents.openrouter!.info(); assert.deepEqual([i.ok, i.name, i.models.map((m) => m.id)], [true, 'OpenRouter', ['anthropic/claude-x']]); assert.ok(!JSON.stringify(i).includes(KEY), 'the key is never given to the window');
  reply = () => ({ parts: ['{"wo', 'rd":"h', 'i é"}'] }); assert.deepEqual(await ask(t.agents, 'openrouter'), { word: 'hi é' });
  const b = seen.at(-1)!.body; assert.deepEqual([b.model, b.reasoning_effort, b.response_format.json_schema.strict, b.provider.data_collection], ['anthropic/claude-x', 'high', true, 'deny']);
  assert.deepEqual(await t.agents.openrouter!.allowance!(), [{ of: 'Limit of this key, $20', minutes: 0, left: 25, until: '' }]);
  const again = setup(t.file); assert.equal((await again.agents.openrouter!.info()).ok, true, 'also after a restart'); again.s.disconnect('openrouter'); assert.ok(!again.agents.openrouter && !readFileSync(t.file, 'utf8').includes(KEY));
  await t.s.connect({ kind: 'kimi', key: KEY }); assert.deepEqual(await t.agents.kimi!.allowance!(), [{ minutes: 300, left: 75, until: '2026-12-22T13:00:00.000Z' }, { minutes: 10080, left: 50, until: '' }]);
});

test('a wrong form is asked for again, and problems are said in plain words without the key', async () => {
  const t = setup(), p = await t.s.connect({ kind: 'custom', name: 'Lab', address: `${base}/chat/completions`, key: KEY }); let n = 0;
  reply = (b) => { n++; return b.response_format ? { status: 400, text: 'unknown field' } : n === 2 ? { text: '{"other":1}' } : { text: '```json\n{"word":"ok"}\n```' }; }; assert.deepEqual(await ask(t.agents, p), { word: 'ok' }); assert.equal(n, 3); assert.match(seen.at(-1)!.body.messages[0].content, /has no "word"/);
  reply = () => ({ text: 'Hello' }); await assert.rejects(ask(t.agents, p), /did not answer in the form/);
  reply = () => ({ status: 429, text: `Slow down, ${KEY}` }); await assert.rejects(ask(t.agents, p), (e: Error) => /reached a limit/.test(e.message) && !e.message.includes(KEY));
  await assert.rejects(ask(t.agents, p, { web: true }), /cannot search the web/); await assert.rejects(ask(t.agents, p, { signal: AbortSignal.abort(new Error('stopped')) }), /stopped/);
  reply = () => ({ parts: ['{"word":'] }); await assert.rejects(ask(t.agents, p), /did not answer in the form/);
  for (const [text, says] of [['http://example.org/v1', /not encrypted/], ['ftp://x', /only the address/], ['https://a:b@example.org', /only the address/], ['example', /whole address/]] as const) assert.throws(() => addressOf(text), says);
  assert.deepEqual(['http://localhost:1234/v1/', 'http://100.101.2.3/v1', 'https://example.org/v1/models'].map(addressOf), ['http://localhost:1234/v1', 'http://100.101.2.3/v1', 'https://example.org/v1']);
  assert.equal(misfit({ type: 'object', required: ['a'], properties: { a: { type: 'array', items: { type: ['string', 'null'], enum: ['x', null] } } } }, { a: ['x', 'y'] }), 'the answer.a[1] must be one of x, ');
});

test('signing in to OpenRouter gives a key, and canceling leaves nothing', async () => {
  const t = setup(), until = async () => { while (!t.opened.length) await new Promise((r) => setTimeout(r, 5)); return new URL(t.opened[0]!); }; let end = t.s.signIn(), u = await until(), back = u.searchParams.get('callback_url')!;
  assert.equal((await fetch(new URL('/?code=evil', back))).status, 404, 'only the secret page counts'); assert.equal((await fetch(`${back}?code=good`)).status, 200); await end; assert.deepEqual(t.s.list(), ['openrouter']); assert.equal(t.told.at(-1), null);
  const c = setup(); end = c.s.signIn(); while (!c.opened.length) await new Promise((r) => setTimeout(r, 5)); c.s.cancel(); await end; assert.deepEqual(c.s.list(), []);
});

test('the checker is from another company, whichever service offers it', () => {
  const c = (provider: Provider, model: string): Choice => ({ provider, model, name: model, effort: '' });
  assert.deepEqual([c('claude', 'x'), c('openrouter', 'anthropic/claude-x'), c('opencode', 'gpt-6-luna'), c('bedrock', 'openai.gpt-oss-120b'), c('kimi', 'k3'), c('openrouter', 'cohere/command'), c('custom-1', 'my-model')].map(maker), ['Anthropic', 'Anthropic', 'OpenAI', 'OpenAI', 'Moonshot', 'cohere', 'custom-1']);
  const add = (worker: Choice, checker: Choice) => apply([{ id: 'q', name: 'Q', file: 'q.md', kind: 'you', needs: [] }], [{ do: 'add', id: 'a', set: { ...step({ needs: ['q'] }), worker, checker } }]);
  assert.throws(() => add(c('claude', 'x'), c('openrouter', 'anthropic/claude-x')), /Both are from Anthropic/); assert.equal(add(c('openrouter', 'google/gemini-y'), c('openrouter', 'anthropic/claude-x')).length, 2);
  const m = (id: string) => ({ id, name: id, efforts: [], effort: '' }), only: AgentInfo[] = [{ provider: 'claude', ok: false, note: '', models: [] }, { provider: 'openrouter', ok: true, note: '', models: [m('anthropic/claude-x'), m('google/gemini-y')] }], u = usualOf(only, {})!; assert.deepEqual([u.worker.model, u.checker.model], ['anthropic/claude-x', 'google/gemini-y']);
});
