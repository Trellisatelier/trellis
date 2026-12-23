import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Runner } from '../src/engine/run.ts';
import type { Signing } from '../src/shared/types.ts';
import { fakes } from './fakes.ts';
import { make } from './make.ts';

const f = fakes({ turns: [{}] }); Object.assign(process.env, f.env); delete process.env.CLAUDE_CONFIG_DIR; delete process.env.CODEX_HOME;
const { Accounts } = await import('../src/agents/account.ts'), { claude } = await import('../src/agents/claude.ts'), { codex } = await import('../src/agents/codex.ts'), { gemini } = await import('../src/agents/gemini.ts');
const agents = { claude, codex, gemini }, untouched = () => assert.ok(!existsSync(join(f.dir, 'SIGNED-OUT-THE-COMPUTER')), 'the sign-in of this computer was signed out');
function set(kept = {}) {
  const root = join(mkdtempSync(join(tmpdir(), 'trellis-acc-')), 'sign-ins'), told: (Signing | null)[] = [], opened: string[] = [], saved: { now: object } = { now: kept };
  const a = new Accounts(agents, root, kept, (k) => { saved.now = { ...k }; }, { tell: (s) => { told.push(s); }, open: (u) => { opened.push(u); } });
  return { a, root, told, opened, saved, page: async () => { while (!told.at(-1)?.page) await new Promise((r) => setTimeout(r, 10)); } };
}
const none = async () => {};

test('disconnecting stops the use of an agent and leaves the sign-in of this computer alone', async () => {
  f.set({ turns: [{}] }, { turns: [{}] }); const t = set(); assert.deepEqual(await t.a.info('claude').then((i) => [i.ok, i.at, i.who]), [true, 'computer', 'me@example.org, Pro']); assert.equal((await t.a.info('codex')).who, 'me@example.org, Plus');
  for (const p of ['claude', 'codex'] as const) {
    let stopped = false; await t.a.disconnect(p, async () => { stopped = true; }); assert.ok(stopped); const i = await t.a.info(p); assert.deepEqual([i.ok, i.at], [false, 'off']); assert.match(i.there!, /^me@example/);
    await assert.rejects(agents[p].ask({ choice: { provider: p, model: 'x', name: 'x', effort: '' }, prompt: '', schema: {}, signal: new AbortController().signal, note() {} }), /is disconnected/); await assert.rejects(agents[p].allowance!(), /is disconnected/);
  }
  untouched(); assert.deepEqual(t.saved.now, { claude: 'off', codex: 'off' });
  const again = set(t.saved.now); assert.equal((await again.a.info('claude')).ok, false, 'also after a restart');
  await again.a.useComputer('claude'); assert.equal((await again.a.info('claude')).ok, true); assert.equal((await again.a.info('codex')).ok, false);
  f.set({ signedIn: false, turns: [] }, { signedIn: false, turns: [] }); await assert.rejects(again.a.useComputer('codex'), /not signed in on this computer/); assert.equal((await again.a.info('codex')).there, null);
});

test('signing in uses a private folder of its own, and disconnecting signs out only that', async () => {
  f.set({ turns: [] }, { turns: [] });
  for (const p of ['claude', 'codex'] as const) {
    const t = set(); await t.a.signIn(p); const i = await t.a.info(p), dir = join(t.root, p); assert.equal(i.at, 'own'); assert.ok(i.ok); assert.match(i.who!, /^own@example\.org/); assert.equal(statSync(dir).mode & 0o777, 0o700);
    assert.deepEqual(t.opened, p === 'codex' ? ['https://codex.example/oauth'] : []); t.a.page(); assert.deepEqual(t.told, [{ provider: p, page: false, code: false }, { provider: p, page: true, code: p === 'claude' }, null]);
    const kept = new Accounts(agents, t.root, t.saved.now, () => {}, { tell() {}, open() {} }); assert.match((await kept.info(p)).who!, /^own/);
    await kept.disconnect(p, none); assert.ok(!existsSync(dir)); assert.match((await kept.info(p)).there!, /^me@/); untouched();
  }
});

test('a code from the page can be pasted, and only the page that shows one is offered', async () => {
  f.set({ turns: [], sign: { code: true } }); const t = set(), end = t.a.signIn('claude'); await t.page(); t.a.page(); assert.deepEqual(t.opened, ['https://claude.example/oauth?code=true']);
  await assert.rejects(t.a.signIn('codex'), /still open/); assert.throws(() => t.a.code(' '), /Paste the code/); t.a.code(' abc#1 '); await end; assert.equal(readFileSync(join(f.dir, 'code'), 'utf8'), 'abc#1\n'); assert.equal((await t.a.info('claude')).at, 'own');
});

test('a sign-in that is canceled, fails, or says nothing leaves everything as it was', async () => {
  f.set({ turns: [], sign: { ms: 0 } }); let t = set({ claude: 'off' }); const end = t.a.signIn('claude'); await t.page(); t.a.cancel(); await end; assert.equal(t.told.at(-1), null); assert.ok(!existsSync(join(t.root, 'claude'))); assert.equal((await t.a.info('claude')).at, 'off');
  f.set({ turns: [], sign: { fail: true } }, { turns: [], sign: { fail: 'The port is in use.' } }); t = set(); await assert.rejects(t.a.signIn('claude'), /was not signed in/); await assert.rejects(t.a.signIn('codex'), /The port is in use/); assert.deepEqual(t.saved.now, {}); assert.match((await t.a.info('claude')).who!, /^me@/);
  f.set({ turns: [], sign: { silent: true } }); t.a.waits = { page: 200, person: 200 }; await assert.rejects(t.a.signIn('claude'), /did not give its sign-in page/);
  t.a.waits.page = 10_000; f.set({ turns: [], sign: { ms: 0 } }); await assert.rejects(t.a.signIn('claude'), /within five minutes/); assert.ok(!existsSync(join(t.root, 'claude'))); untouched();
});

test('a sign-out that does not work is said, and nothing is changed', async () => {
  f.set({ turns: [] }); const t = set(); await t.a.signIn('claude'); f.set({ turns: [], stuck: true });
  await assert.rejects(t.a.disconnect('claude', none), /could not be signed out/); assert.equal((await t.a.info('claude')).at, 'own'); assert.ok(existsSync(join(t.root, 'claude')));
});

test('running work stops when its agent is disconnected, and what waits goes on when it is back', async () => {
  f.set({ turns: [{ hang: true }] }); const t = set(), r = new Runner(agents), folder = () => join(mkdtempSync(join(tmpdir(), 'trellis-acc-')), 'P'), s = make(folder(), []), two = make(folder(), []);
  const end = r.start(s, 'report'); while (!existsSync(join(f.dir, 'pids'))) await new Promise((x) => setTimeout(x, 20));
  await t.a.disconnect('claude', () => r.leave('claude')); await end; assert.equal(s.state('report'), 'stopped'); assert.ok(!r.busy);
  assert.throws(() => r.go(two), /Claude is disconnected/); assert.ok(two.queue.has('report')); assert.deepEqual(Object.keys(two.project.attempts), [], 'nothing was tried');
  f.set({ turns: [{ write: { 'Report.md': 'It rose.' } }] }); await t.a.useComputer('claude'); r.resume(); while (r.busy) await new Promise((x) => setTimeout(x, 20)); assert.equal(two.state('report'), 'needs-you');
});
