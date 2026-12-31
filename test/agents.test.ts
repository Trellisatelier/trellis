import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { JUDGE } from '../src/engine/checks.ts';
import { fakes } from './fakes.ts';
import type { Choice } from '../src/shared/types.ts';

const f = fakes({ turns: [{}] });
Object.assign(process.env, f.env, { ANTHROPIC_API_KEY: 'k', OPENAI_API_KEY: 'k', CLAUDE_CODE_X: '1' });
const { claude } = await import('../src/agents/claude.ts'), { codex } = await import('../src/agents/codex.ts');

const c: Choice = { provider: 'claude', model: 'claude-test-1', name: 'Claude Test 1', effort: 'high' }, x: Choice = { provider: 'codex', model: 'gpt-test-1', name: 'Codex Test 1', effort: 'low' };
const folder = () => mkdtempSync(join(tmpdir(), 'trellis-work-')), never = new AbortController().signal, note = () => {};
const reset = (a: object, b: object = { turns: [{}] }) => { f.set(a, b); for (const k of ['n', 'c']) writeFileSync(join(f.dir, k), '0'); };
const saw = (n: string) => JSON.parse(readFileSync(join(f.dir, n), 'utf8'));
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

test('readiness names the exact models, or says how to fix a sign-in', async () => {
  reset({ turns: [] });
  assert.deepEqual((await claude.info()).models, [{ id: 'claude-test-1', name: 'Claude Test 1', about: '', efforts: ['low', 'high'], effort: 'high' }, { id: 'claude-quick-1', name: 'Claude Quick 1', about: 'Fastest for quick answers', efforts: ['low', 'medium', 'high'], effort: 'high' }]);
  assert.deepEqual((await codex.info()).models[0]?.id, 'gpt-test-1');
  reset({ signedIn: false, turns: [] }, { signedIn: false, turns: [] });
  assert.match((await claude.info()).note, /signed out/); assert.match((await codex.info()).note, /signed out/);
});

test('Claude works in its folder with file tools only, and without stray API keys', async () => {
  reset({ turns: [{ write: { 'Report.md': 'hi' } }] }); const dir = folder(), notes: string[] = [];
  await claude.work!({ choice: c, prompt: 'Do it', folder: dir, signal: never, note: (n) => notes.push(n) });
  const s = saw('claude-saw-0.json');
  assert.equal(readFileSync(join(dir, 'Report.md'), 'utf8'), 'hi'); assert.equal(s.input, 'Do it'); assert.deepEqual(notes, ['Writing Report.md']);
  assert.ok(s.args.includes('--restricted')); assert.equal(s.args[s.args.indexOf('--tools') + 1], 'Read,Write,Edit,Glob,Grep'); assert.equal(s.args[s.args.indexOf('--effort') + 1], 'high');
  for (const k of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'CLAUDE_CODE_X']) assert.ok(!s.env.includes(k), k);
});

test('a different model than the one chosen stops the work', async () => {
  reset({ turns: [{ model: 'claude-other' }] });
  await assert.rejects(claude.work!({ choice: c, prompt: '', folder: folder(), signal: never, note }), /claude-other instead/);
});

test('an error from Claude is passed on in its words', async () => {
  reset({ turns: [{ error: 'You have reached your limit until 3 pm.' }] });
  await assert.rejects(claude.work!({ choice: c, prompt: '', folder: folder(), signal: never, note }), /limit until 3 pm/);
});

test('stopping ends the agent and everything it started', async () => {
  reset({ turns: [{ hang: true }] }); const stop = new AbortController(), work = claude.work!({ choice: c, prompt: '', folder: folder(), signal: stop.signal, note });
  let pids: number[] = [];
  for (let i = 0; i < 100 && pids.length < 2; i++) { await new Promise((r) => setTimeout(r, 30)); try { pids = readFileSync(join(f.dir, 'pids'), 'utf8').split(' ').map(Number); } catch { /* not yet */ } }
  assert.ok(pids.every(alive)); stop.abort(new Error('stopped')); await assert.rejects(work, /stopped/);
  for (let i = 0; i < 100 && pids.some(alive); i++) await new Promise((r) => setTimeout(r, 30)); assert.deepEqual(pids.map(alive), [false, false]);
});

test('Codex answers with its tools off, and is stopped if it acts anyway', async () => {
  reset({}, { turns: [{ pass: [false], reason: 'Too strong', quote: 'q' }, { tool: 'command_execution', ms: 3000 }, { error: 'Model not available' }] });
  assert.deepEqual(await codex.ask({ choice: x, prompt: 'check-1: Is it so?', schema: JUDGE, signal: never, note }), { unsupported: [], checks: [{ id: 'check-1', pass: false, reason: 'Too strong', quote: 'q' }] });
  const a: string[] = saw('codex-saw-0.json').args; assert.deepEqual(a.filter((_, i) => a[i - 1] === '--disable'), ['shell_tool', 'unified_exec']); assert.equal(a[a.indexOf('-s') + 1], 'read-only');
  await assert.rejects(codex.ask({ choice: x, prompt: 'check-1: a', schema: JUDGE, signal: never, note }), /may not do/);
  await assert.rejects(codex.ask({ choice: x, prompt: 'check-1: a', schema: JUDGE, signal: never, note }), /Model not available/);
});

test('Codex may use its script runner, but nothing else through it', async () => {
  const script = { type: 'tool_call', tool: 'exec' }, ask = (web = false) => codex.ask({ choice: x, prompt: 'check-1: a', schema: JUDGE, signal: never, note, web });
  reset({}, { turns: [{ tool: [script, { type: 'tool_call', tool: 'wait' }] }, { tool: [script, 'web_search'] }, { tool: [script, 'web_search'], ms: 3000 }, { tool: [script, 'file_change'], ms: 3000 }, { tool: { type: 'tool_call', tool: 'spawn_agent' }, ms: 3000 }] });
  await ask(); assert.ok(saw('codex-saw-0.json').args.includes('agents.enabled=false')); await ask(true);
  await assert.rejects(ask(), /\(web_search\)/); await assert.rejects(ask(true), /\(file_change\)/); await assert.rejects(ask(), /\(spawn_agent\)/);
});

test('Claude can answer in a fixed form with no tools at all', async () => {
  reset({ turns: [], talk: [{ say: 'Hi.' }] });
  assert.equal(((await claude.ask({ choice: c, prompt: 'Q', schema: { say: 1 }, signal: never, note })) as { say: string }).say, 'Hi.');
  const { args, input } = JSON.parse(readFileSync(join(f.dir, 'asked.jsonl'), 'utf8').trim()); assert.equal(args[args.indexOf('--tools') + 1], ''); assert.ok(args.includes('--restricted')); assert.equal(input, 'Q');
});

test('the checker is shown pictures: Claude in its message, Codex as files', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'), ask = { prompt: 'check-1: Is it so?', schema: JUDGE, signal: never, note, pictures: [png, png] };
  reset({ turns: [] }, { turns: [{}] }); await claude.ask({ ...ask, choice: c }); const s = JSON.parse(readFileSync(join(f.dir, 'asked.jsonl'), 'utf8').trim().split('\n').at(-1)!); assert.equal(s.input, 'check-1: Is it so?'); assert.deepEqual(s.pictures, ['image/png iVBORw0K', 'image/png iVBORw0K']); assert.equal(s.args[s.args.indexOf('--input-format') + 1], 'stream-json');
  await codex.ask({ ...ask, choice: x }); assert.deepEqual(saw('codex-saw-0.json').pictures, ['PNG', 'PNG']); assert.equal(saw('codex-saw-0.json').args.at(-1), '-', 'the question still comes last');
});

test('a program that cannot get through says why, in place of silence', async () => {
  reset({ turns: [{ write: { 'Report.md': 'hi' } }], busy: 'overloaded' }, { turns: [{}], busy: 'Selected model is at capacity. Please try a different model.' }); const said: string[] = [], trouble = (why: string) => { said.push(why); };
  await claude.work!({ choice: c, prompt: '', folder: folder(), signal: never, note, trouble }); assert.deepEqual(said.splice(0), ['overloaded (529)', '']);
  await codex.ask({ choice: x, prompt: 'check-1: a', schema: JUDGE, signal: never, note, trouble }); assert.deepEqual(said, ['Selected model is at capacity. Please try a different model.']);
});
