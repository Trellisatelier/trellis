import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { lead, usual } from '../src/engine/coordinator.ts';
import { preset, usualOf } from '../src/shared/plan.ts';
import type { AgentInfo } from '../src/shared/types.ts';
import { maker } from '../src/shared/who.ts';
import { fakes } from './fakes.ts';

// a home of this test, with a keychain folder that must survive every run
const home = mkdtempSync(join(tmpdir(), 'trellis-home-')); mkdirSync(join(home, 'Library/Keychains'), { recursive: true }); writeFileSync(join(home, 'Library/Keychains/keep'), 'x'); mkdirSync(join(home, '.gemini')); writeFileSync(join(home, '.gemini/antigravity-unified-session'), 'private');
const f = fakes({ turns: [{}] }); Object.assign(process.env, f.env, { HOME: home, GEMINI_API_KEY: 'k', GOOGLE_API_KEY: 'k' });
const { failure, gemini } = await import('../src/agents/gemini.ts'), { Accounts } = await import('../src/agents/account.ts'), { claude } = await import('../src/agents/claude.ts'), { codex } = await import('../src/agents/codex.ts');
const g = (x: object) => f.set({ turns: [{}] }, { turns: [{}] }, { signedIn: true, ...x }), accounts = (kept = {}, tell: (s: { page: boolean } | null) => void = () => {}, opened: string[] = []) => new Accounts({ claude, codex, gemini }, join(mkdtempSync(join(tmpdir(), 'trellis-acc-')), 'sign-ins'), kept, () => {}, { tell, open: (u) => { opened.push(u); } });
const ask = (web = false) => gemini.ask({ choice: { provider: 'gemini', model: 'gemini-t-1', name: 'Gemini T1', effort: 'low' }, prompt: 'Write it.', schema: { properties: { document: {} } }, signal: AbortSignal.timeout(10_000), note() {}, web }), asked = () => JSON.parse(readFileSync(join(f.dir, 'agy-asked.jsonl'), 'utf8').trim().split('\n').at(-1)!);

test('Gemini waits until you connect it, and then offers its models and what is left', async () => {
  g({}); const a = accounts(); const i = await a.info('gemini'); assert.deepEqual([i.ok, i.at, i.there], [false, 'off', 'me@example.org']); await assert.rejects(ask(), /is disconnected/);
  await a.useComputer('gemini'); const on = await a.info('gemini'); assert.deepEqual([on.ok, on.who], [true, 'me@example.org']);
  assert.deepEqual(on.models.map((m) => [m.id, m.name, m.efforts, m.effort]), [['gemini-t-1', 'Gemini T1', ['low', 'high'], 'high'], ['claude-t-9', 'Claude T 9 (Antigravity)', ['medium'], 'medium']]);
  assert.deepEqual((await gemini.allowance!()).map((x) => [x.of, x.minutes, x.left]), [[undefined, 300, 40], [undefined, 10080, 98], ['Claude and GPT models, this week', 10080, 70]]);
  g({ old: true }); assert.match((await a.info('gemini')).note, /cannot be held to its limits/); g({ signedIn: false }); assert.equal((await a.info('gemini')).signedOut, true);
});

test('every run is held to the text it is given, in an empty home that is gone afterwards', async () => {
  g({}); await accounts().useComputer('gemini'); assert.deepEqual(await ask(), { document: 'Written from text.' });
  const x = asked(), rules = JSON.parse(x.args.find((k: string) => k.startsWith('--settings=')).slice(11)).permissions; assert.deepEqual([rules.allow, rules.deny.length, rules.deny.includes('read_file(*)'), rules.deny.includes('command(*)'), rules.deny.includes('write_file(*)')], [[], 7, true, true, true]);
  assert.ok(x.args.includes('--model=gemini-t-1') && x.args.includes('--effort=low') && !x.args.some((k: string) => k.includes('Write it.')), 'the text goes in without showing in the list of programs');
  assert.notEqual(x.home, home); assert.ok(!existsSync(x.home)); assert.deepEqual([x.links, x.cwd], [['Keychains'], []]); assert.ok(!x.env.some((k: string) => /^(GEMINI|GOOGLE)_/.test(k)), 'no key that is billed separately');
  assert.deepEqual([readdirSync(join(home, 'Library/Keychains')), readFileSync(join(home, '.gemini/antigravity-unified-session'), 'utf8')], [['keep'], 'private']);
});

test('anything that acts stops it, and what its rules refuse does not', async () => {
  await accounts().useComputer('gemini').catch(() => {}); const run = async (turn: object, web = false) => { g({ turn }); await accounts().useComputer('gemini'); return ask(web); };
  assert.ok(await run({ steps: [['tool', 'ACTIVE', 'read_file'], ['tool', 'ERROR', 'read_file'], ['agent_response', 'DONE']] })); assert.ok(await run({ steps: [['tool', 'ACTIVE', 'search_web'], ['tool', 'DONE', 'search_web']] }, true));
  for (const steps of [[['tool', 'DONE', 'read_file']], [['tool', 'ACTIVE', 'search_web']], [['tool', 'ACTIVE', 'define_subagent']], [['subagent', 'ACTIVE', 'invoke_subagent']], [['something_new', 'ACTIVE']]]) await assert.rejects(run({ steps, hang: true }), /tried to use a tool/);
  await assert.rejects(run({ model: 'gemini-other', hang: true }), /started gemini-other instead/); await assert.rejects(run({ error: 'No quota left.' }), /could not finish\. No quota left/);
});

test('an attempt that failed does not stop it, and its reason is told until it answers', async () => {
  const said: string[] = [], go = async (turn: object) => { said.length = 0; g({ turn }); await accounts().useComputer('gemini'); return gemini.ask({ choice: { provider: 'gemini', model: 'gemini-t-1', name: 'Gemini T1', effort: 'low' }, prompt: 'Write it.', schema: { properties: { document: {} } }, signal: AbortSignal.timeout(10_000), note: (n) => said.push(n), trouble: (w) => said.push(`Trouble: ${w}`) }); };
  const steps = [['error_message', 'DONE'], ['agent_response', 'ACTIVE']];
  assert.deepEqual(await go({ steps, why: 'request failed: Post "https://x.example/v1:stream?alt=sse": Service Unavailable (try later)' }), { document: 'Written from text.' }); assert.deepEqual(said, ['Trouble: Service Unavailable (try later)', 'Gemini is responding']);
  assert.ok(await go({ steps })); assert.equal(said[0], 'Trouble: It gave no reason.');
});

test('signing in to another account opens Google’s page, takes the code, and never touches the computer’s sign-in', async () => {
  g({}); const opened: string[] = [], sign = async (code: string) => { const a: InstanceType<typeof Accounts> = accounts({}, (s) => { if (s?.page) setTimeout(() => a.code(code), 5); }, opened); await a.signIn('gemini'); return a; };
  await assert.rejects(sign('bad'), /did not accept the code/); const a = await sign('good'), i = await a.info('gemini'); assert.deepEqual([i.at, i.who, i.ok, opened[0]], ['own', 'own@example.org', true, 'https://accounts.google.com/o/oauth2/auth?x=1']);
  assert.ok(await ask()); assert.deepEqual(asked().links, [], 'its own sign-in does not need the keychain'); await a.disconnect('gemini', async () => {}); assert.equal((await a.info('gemini')).there, 'me@example.org'); assert.ok(!existsSync(join(f.dir, 'SIGNED-OUT-THE-COMPUTER')));
});

test('Gemini works and checks, but never coordinates, and is judged by who made the model', () => {
  const m = (id: string, name: string) => ({ id, name, about: '', efforts: ['low', 'medium', 'high'], effort: 'high' }), on = (provider: AgentInfo['provider'], ...models: ReturnType<typeof m>[]): AgentInfo => ({ provider, ok: true, note: '', models });
  const google = on('gemini', m('gemini-t-1', 'Gemini T1'), m('claude-t-9', 'Claude T 9 (Antigravity)')), cl = on('claude', m('claude-t-1', 'Claude T1')), kept = { coordinator: { provider: 'gemini' as const, model: 'gemini-t-1', name: 'Gemini T1', effort: 'high' } };
  const u = usualOf([google, cl], kept)!; assert.deepEqual([u.coordinator.provider, u.worker.model, maker(u.checker)], ['claude', 'gemini-t-1', 'Anthropic']); assert.throws(() => lead([google], {}), /coordinator/);
  assert.equal(maker({ provider: 'gemini', model: 'claude-t-9' }), 'Anthropic'); assert.equal(usual([cl, google], { provider: 'claude', model: 'claude-t-1', name: '', effort: '' }).model, 'gemini-t-1');
  assert.deepEqual(preset([google], { provider: 'gemini', model: 'claude-t-9', name: '', effort: 'high' }, 'saving'), { provider: 'gemini', model: 'claude-t-9', name: 'Claude T 9 (Antigravity)', effort: 'low' }, 'setting all models keeps the company');
});

test('the last failed attempt counts, in plain words', () => {
  const line = (n: number, why: string) => `I1 x.go:599] Run: attempt ${n} failed (${why}), retrying in 4s\n`;
  assert.equal(failure(line(1, 'No capacity (503)') + line(2, 'request failed: Post "https://x/y": EOF')), 'The connection was lost.'); assert.equal(failure('nothing'), '');
});
