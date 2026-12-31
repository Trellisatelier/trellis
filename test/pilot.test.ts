import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Agents } from '../src/agents/agent.ts';
import { evidence } from '../src/engine/evidence.ts';
import { Pilot } from '../src/engine/pilot.ts';
import { Store } from '../src/engine/project.ts';
import { Runner } from '../src/engine/run.ts';
import { readChoice } from '../src/shared/choice.ts';
import { forYou, leftToYou, need, notices } from '../src/shared/plan.ts';
import { claude, codex, make, PYTHON, step } from './make.ts';

process.env.TRELLIS_PYTHON ??= PYTHON;

const WHY = 'It answers the question, and the file supports it in its first line.';
type Asked = { who: string; prompt: string };
/** decide: what the deciding model answers each time. ms: how long it takes. */
function setup(decide: (j: Asked, n: number) => object | Promise<object>, more = {}, write = 'It rose by a lot.') {
  const s = make(join(mkdtempSync(join(tmpdir(), 'trellis-pilot-')), 'P'), [], { checker: null, ...more }), asked: Asked[] = [], told: string[] = [];
  const agent = (who: string) => ({ info: async () => { throw new Error('unused'); }, limits: async () => true,
    ask: async (j: { schema: object; prompt: string; signal: AbortSignal }) => { const k = JSON.stringify(j.schema); if (k.includes('"packages"')) return { runs: 'own_hardware', packages: 'torch==2.9', says: 'It trains.', hands_over: ['a'], conflicts: [], program: "from trellis import value\nvalue('a', 1.5, 'one')" }; if (k.includes('"recommend"')) return { question: 'Which way?', finding: 'Both are open.', options: ['Out', 'In'].map((name) => ({ name, what: 'w', good: 'g', risk: 'r' })), recommend: 'A', why: 'It is fair.' }; asked.push({ who, prompt: j.prompt }); const a = await decide(asked.at(-1)!, asked.length); j.signal.throwIfAborted(); return { judged: [...j.prompt.matchAll(/^(check-\d+): /gm)].map((m) => ({ id: m[1], pass: true, reason: 'It holds.', quote: '' })), option: '', keep: [], change: '', assumed: '', why: WHY, ...a }; },
    async work(j: { folder: string; prompt: string }) { told.push(j.prompt); writeFileSync(join(j.folder, /to the file "([^"]+)"/.exec(j.prompt)![1]!), write); } });
  const runner = new Runner({ claude: agent('claude'), codex: agent('codex') } as unknown as Agents), replans: string[] = [], pilot = new Pilot({ claude: agent('claude'), codex: agent('codex') } as unknown as Agents, runner, async (_s, words, by) => { replans.push(`${by.name}: ${words}`); });
  const idle = async () => { for (let calm = 0; calm < 3; ) { await new Promise((r) => setTimeout(r, 5)); calm = runner.busy || pilot.busy ? 0 : calm + 1; } };
  return { s, asked, told, runner, pilot, replans, idle };
}

test('an AI of another company decides every step, and its reason is kept as its claim', async () => {
  const t = setup(() => ({ decision: 'approve' })), { s } = t; s.change([{ do: 'add', id: 'n', set: step({ name: 'Next', needs: ['report'], worker: codex, checker: null }) }]);
  t.runner.go(s); await t.idle(); assert.deepEqual([s.state('report'), t.asked.length], ['needs-you', 0], 'without the option nobody decides but the person');
  s.setPilot([claude, codex]); t.runner.go(s, ['next']); await t.idle();
  assert.deepEqual([s.state('report'), s.state('next')], ['accepted', 'accepted']); assert.deepEqual(t.asked.map((x) => x.who), ['codex', 'claude'], 'never the company that wrote it');
  const v = s.current('report')!; assert.deepEqual([v.decided, v.override, v.auto], [{ name: codex.name, provider: 'codex', why: WHY }, undefined, undefined]); assert.ok(v.results.some((r) => r.by === 'codex' && r.model === codex.name && r.check === 'No claim goes further than the data'), 'what nobody had judged, it judged');
  assert.deepEqual(s.project.decisions!.map((d) => [d.do, d.name, d.by, d.n, d.why]), [['approved', 'Report', codex.name, 1, WHY], ['approved', 'Next', claude.name, 1, WHY]]);
  assert.ok(s.project.events.some((e) => e.who === 'codex' && e.what === `${codex.name} approved Report`) && !s.project.events.some((e) => e.what === 'You approved Report')); assert.deepEqual(Store.open(s.folder).project.decisions, s.project.decisions);
  s.setPilot(null); assert.equal(s.project.pilot, undefined); t.runner.go(s, ['report']); await t.idle(); assert.equal(s.state('report'), 'needs-you'); assert.equal(s.project.decisions!.length, 2, 'what was decided stays');
});

test('it can ask for a change, but not for ever, and a failed check stays a failed check', async () => {
  const t = setup((_j, n) => (n < 3 ? { decision: 'change', change: `Shorter, ${n}.` } : n === 3 ? { decision: 'change', change: 'Once more.' } : { decision: 'approve', judged: [{ id: 'check-1', pass: false, reason: 'It says more than the data.', quote: '' }] })), { s } = t; s.setPilot([codex]);
  t.runner.go(s); await t.idle(); assert.equal(s.state('report'), 'accepted'); assert.match(t.told[1]!, /Shorter, 1\./); assert.equal(t.told.length, 3); assert.doesNotMatch(t.asked[2]!.prompt, /- change:/); assert.match(t.asked[3]!.prompt, /could not be used: The decision has to be one of these: approve, leave/);
  assert.deepEqual(s.project.decisions!.map((d) => d.do), ['change', 'change', 'exception']); const [x] = notices(s.project); assert.deepEqual([x!.kind, x!.why, x!.by], ['exception', WHY, codex.name], 'it is listed with what stays open');
});

test('it cannot approve what it says misleads, nor what a program found to be wrong', async () => {
  const t = setup(() => ({ decision: 'approve', misleads: true })), { s } = t; s.setPilot([codex]); t.runner.go(s); await t.idle(); assert.equal(s.state('report'), 'needs-you'); assert.match(s.project.decisions![0]!.why, /You say that it misleads/); assert.match(t.asked[1]!.prompt, /You say that it misleads/);
  const q = setup(() => ({ decision: 'approve' }), {}, 'The question says: "words that are not there" [Question.md].'); q.s.setPilot([codex]); q.runner.go(q.s); await q.idle(); assert.equal(q.s.state('report'), 'needs-you'); assert.doesNotMatch(q.asked[0]!.prompt, /- approve:/); assert.match(q.asked[0]!.prompt, /did not pass: Every quote matches its source/); assert.equal(q.s.project.decisions!.at(-1)!.do, 'left');
  q.s.approve('report', q.s.project.attempts.report!.sha!, 'I know these words.'); assert.equal(q.s.current('report')!.override, 'I know these words.', 'the person still can');
});

test('what it cannot decide is left to the person, once, and an answer without a reason counts for nothing', async () => {
  const t = setup(() => ({ decision: 'approve', why: '' })), { s } = t; s.setPilot([codex]); t.runner.go(s); await t.idle();
  const a = s.project.attempts.report!; assert.equal(s.state('report'), 'needs-you'); assert.equal(t.asked.length, 2); assert.match(leftToYou(s.project, a.id)!.why, /It gave no reason/); assert.ok(forYou(s.view(), 'report')); assert.equal(need(s.view()), 'Your approval');
  t.runner.advance(s); await t.idle(); assert.equal(t.asked.length, 2, 'it is not asked again by itself'); s.approve('report', a.sha!); assert.equal(s.current('report')!.decided, undefined);
});

test('it chooses, and the document says who chose', async () => {
  const t = setup((_j, n) => (n === 1 ? { decision: 'approve', option: 'D' } : { decision: 'approve', option: 'B' }), { format: 'pick' }), { s } = t; s.setPilot([codex]); t.runner.go(s); await t.idle();
  assert.equal(s.state('report'), 'accepted', JSON.stringify(s.project.decisions)); assert.match(readFileSync(s.at(s.step('report')), 'utf8'), new RegExp(`\\*\\*${codex.name} chose B\\. In\\*\\*`)); const c = readChoice(s.read('report'))!; assert.deepEqual([c.chosen, c.chooser, s.project.decisions![0]!.what], ['B', codex.name, 'B. In']);
});

test('it may state an assumption where the person was to be asked, and never calls it a source', async () => {
  const t = setup((j) => (j.prompt.includes('They were asked:') ? (j.prompt.includes('Hardware') ? { decision: 'assume', assumed: 'Only this Mac, for 41.5 hours.' } : { decision: 'leave', why: 'Only the person can have these measurements.' }) : { decision: 'approve' }), {}, 'It ran for 41.5 hours.'), { s } = t;
  s.change([{ do: 'add', id: 'h', set: step({ name: 'Hardware', format: 'you', goal: 'What can it run on?', needs: ['question'], checks: [] }) }, { do: 'add', id: 'm', set: step({ name: 'Measurements', format: 'you', goal: 'Your own measurements.', needs: ['question'], checks: [] }) }, { do: 'change', id: 'report', set: { needs: ['question', 'h'] } }]); s.setPilot([codex]);
  t.runner.go(s, ['report']); await t.idle(); assert.equal(s.state('hardware'), 'accepted', JSON.stringify(s.project.decisions)); assert.match(s.read('hardware'), /^> Codex Test 1 assumed this, because the person was not asked\. Nobody has confirmed it\.\n\nOnly this Mac/); assert.equal(s.current('hardware')!.by, 'codex');
  assert.equal(s.state('report'), 'accepted'); const mark = evidence(s, 'report', 1)!.blocks.flatMap((b) => b.marks).find((m) => m.words.includes('41.5'))!; assert.deepEqual([mark.kind, mark.says], ['unverified', `${codex.name} assumed this. You did not provide it`]);
  assert.equal(s.state('measurements'), 'your-turn'); assert.ok(forYou(s.view(), 'measurements')); assert.match(leftToYou(s.project, 'measurements')!.why, /measurements/);
});

test('a program for other hardware is never approved by an AI: it goes back, or it waits for the person', async () => {
  const t = setup((_j, n) => (n === 1 ? { decision: 'approve' } : n === 2 ? { decision: 'change', change: 'Make a smaller one that runs here.' } : n > 4 ? { decision: 'approve' } : { decision: 'leave', why: 'It needs a graphics card, which nobody can reach now.' }), { format: 'code' }), { s } = t; s.setPilot([codex]); t.runner.go(s); await t.idle();
  assert.equal(s.state('report'), 'needs-you', s.project.attempts.report!.note); assert.doesNotMatch(t.asked[0]!.prompt, /- approve:/); assert.match(t.asked[0]!.prompt, /ask for that/); assert.match(t.asked[1]!.prompt, /these: change, leave/); assert.deepEqual(s.project.decisions!.map((d) => d.do), ['change', 'left']); assert.equal(s.current('report'), undefined); assert.ok(forYou(s.view(), 'report'));
});

test('Stop ends the decision and makes no other, and a person who is faster decides', async () => {
  let go = () => {}; const t = setup(() => new Promise((r) => { go = () => r({ decision: 'approve' }); })), { s } = t; s.setPilot([codex]); t.runner.go(s); while (!s.deciding) await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual([s.deciding, forYou(s.view(), 'report'), need(s.view())], [{ step: 'report', name: codex.name }, false, '']); while (!t.asked.length) await new Promise((r) => setTimeout(r, 5)); t.runner.stop(s, null); go(); await t.idle(); t.runner.advance(s); await t.idle();
  assert.deepEqual([s.state('report'), t.asked.length, s.project.decisions], ['needs-you', 1, undefined]); assert.ok(forYou(s.view(), 'report'), 'after Stop it is yours');
  s.setPilot([codex]); s.flying = true; t.pilot.allow(s); while (t.asked.length < 2) await new Promise((r) => setTimeout(r, 5)); s.approve('report', s.project.attempts.report!.sha!); go(); await t.idle(); assert.equal(s.current('report')!.decided, undefined); assert.equal(s.project.decisions, undefined);
});

test('it reads a proposed plan, sends it back with what should be different, and then starts the work', async () => {
  const t = setup((j, n) => (j.prompt.includes('The coordinator proposes this plan') && n === 1 ? { decision: 'change', change: 'Add a step for the limits.' } : { decision: 'approve' })), { s } = t; s.setPilot([claude, codex]);
  s.tell({ who: 'coordinator', text: 'Here is a plan.', model: claude.name, plan: { state: 'open', changes: [{ do: 'add', id: 'x', set: step({ name: 'Limits', needs: ['report'], checker: null }) }] } });
  t.runner.advance(s); await t.idle(); assert.equal(t.asked.length, 0, 'nothing goes on by itself after the app was closed'); t.pilot.allow(s); await t.idle();
  assert.deepEqual(t.replans, [`${codex.name}: Add a step for the limits.`]); assert.equal(s.project.chat.at(-1)!.plan!.state, 'approved'); assert.equal(s.project.chat.at(-1)!.plan!.by, codex.name);
  assert.deepEqual([s.state('report'), s.state('limits')], ['accepted', 'accepted']); assert.deepEqual(s.project.decisions!.map((d) => d.do), ['change', 'plan', 'approved', 'approved']);
});

test('a step that failed is started again, twice and not more', async () => {
  const t = setup(() => ({ decision: 'approve' })), { s } = t; let n = 0; (t.runner as unknown as { agents: { claude: { work: () => Promise<void> } } }).agents.claude.work = async () => { n++; }; // it writes nothing
  s.setPilot([codex]); t.runner.go(s); await t.idle(); assert.deepEqual([s.state('report'), n, s.project.decisions!.map((d) => [d.do, d.by])], ['failed', 6, [['again', 'Trellis'], ['again', 'Trellis']]]);
});

test('an AI cannot override an explicit arithmetic contradiction in a text-only draft', async () => {
  const t = setup(() => ({ decision: 'approve' }), { tries: 1 }, 'Budget: 3 × 100 = 350.');
  t.s.setPilot([codex]); t.runner.go(t.s); await t.idle();
  assert.equal(t.s.state('report'), 'needs-you');
  assert.equal(t.s.versions('report').length, 0);
  assert.match(t.asked[0]!.prompt, /Displayed arithmetic/);
  assert.doesNotMatch(t.asked[0]!.prompt, /- approve:/);
});
