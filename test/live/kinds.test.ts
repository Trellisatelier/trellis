// Uses a little of the real Claude and Codex allowance: claims without a source, a choice, a change you ask for, and what the coordinator plans.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { claude } from '../../src/agents/claude.ts';
import { codex } from '../../src/agents/codex.ts';
import { JUDGE, judgePrompt, readUnsupported } from '../../src/engine/checks.ts';
import { Coordinator } from '../../src/engine/coordinator.ts';
import { evidence } from '../../src/engine/evidence.ts';
import { Runner } from '../../src/engine/run.ts';
import { readChoice } from '../../src/shared/choice.ts';
import { make, step } from '../make.ts';

const agents = { claude, codex }, both = [['Claude', claude, /Opus 5.6/, /Haiku 5/], ['Codex', codex, /Terra/, /Luna/]] as const;
const pick = async (a: typeof claude | typeof codex, want: RegExp) => { const i = await a.info(); assert.ok(i.ok, i.note); const m = i.models.find((x) => want.test(x.name)) ?? i.models[0]!; return { provider: i.provider, model: m.id, name: m.name, effort: 'low' }; };
const NOTES = 'Notes from the district office, June.\nTen schools moved to a later start in September. Fourteen schools kept their times.\nIn the ten schools attendance rose from 90.1 to 92.4 percent within a year. In the fourteen it rose from 90.3 to 90.8 percent.\nTwo of the ten schools, 4 and 11, also got new bus routes in September.\n';
const notes = () => { const p = join(mkdtempSync(join(tmpdir(), 'trellis-live-')), 'Notes.md'); writeFileSync(p, NOTES); return p; }, folder = () => join(mkdtempSync(join(tmpdir(), 'trellis-live-')), 'P');

test('real agents, new kinds of steps', { skip: !process.env.TRELLIS_LIVE, concurrency: true }, async (t) => {
  await Promise.all([
    ...both.map(([name, agent, , small]) => t.test(`${name} names the sentence without a source, and leaves plans and limits alone`, async () => {
      const text = 'Ten schools moved to a later start, and their attendance rose from 90.1 to 92.4 percent.\n\nParents in all ten schools welcomed the change.\n\nWe propose to follow the schools for one more year.\n\nThese notes cannot show why attendance rose.', choice = await pick(agent, small);
      const a = await agent.ask({ choice, schema: JUDGE, prompt: judgePrompt('Sum up the notes and say what to do next.', ['It is short'], { file: 'Report.md', text }, [{ file: 'Notes.md', text: NOTES }]), signal: AbortSignal.timeout(100_000), note() {} }) as { unsupported: unknown };
      console.log(name, a); assert.deepEqual(readUnsupported(a.unsupported, text), ['Parents in all ten schools welcomed the change.']);
    })),
    t.test('a choice between real options, with a view from each company', async () => {
      const s = make(folder(), [notes()], { name: 'Schools', format: 'pick', goal: 'Which schools should be compared, given the new bus routes?', checks: ['Each option could really be done'], worker: await pick(claude, /Haiku 5/), checker: await pick(codex, /Luna/), minutes: 4 }, 'Did later starts raise attendance?');
      await new Runner(agents).start(s, 'schools'); const a = s.project.attempts.schools!; assert.equal(a.state, 'ready', a.note); const c = readChoice(s.draft('schools'))!; console.log(s.draft('schools'), a.results, a.unsupported); assert.ok(c.options.length >= 2); assert.equal(c.views.length, 2);
      s.approve('schools', a.sha!, 'ok', ['B']); assert.equal(readChoice(s.read('schools'))!.chosen, 'B');
    }),
    t.test('a brainstorm with ideas from three models', async () => {
      const s = make(folder(), [notes()], { name: 'Ideas', format: 'ideas', goal: 'Propose ideas for a study that would answer the question and add something to the literature.', checks: [], worker: await pick(claude, /Opus 5.6/), checker: await pick(codex, /Terra/), third: await pick(claude, /Sonnet 5.6/), minutes: 6 }, 'Did later starts raise attendance?');
      await new Runner(agents).start(s, 'ideas'); const a = s.project.attempts.ideas!; assert.equal(a.state, 'ready', a.note); const c = readChoice(s.draft('ideas'))!; console.log(s.draft('ideas'), a.results, a.unsupported); assert.deepEqual([c.options.length, c.views.length, new Set(c.options.map((o) => o.by)).size], [9, 3, 3]);
    }),
    t.test('the coordinator plans a program for hardware that Trellis cannot use', async () => {
      const s = make(folder(), [], {}, 'Does a small language model learn arithmetic better from worked examples?'), known = await Promise.all([claude.info(), codex.info()]); s.change([{ do: 'remove', id: 'report' }]); s.setCoordinator(await pick(claude, /Sonnet 5.6/));
      await new Coordinator(agents, new Runner(agents)).talk(s, 'Plan the experiment. It has to train on a graphics card, and I have a server for that which I will describe. I want to read the program before anything runs. Then report what came out.', null, known);
      const m = s.project.chat.at(-1)!; console.log(m.text, JSON.stringify(m.plan?.changes, null, 1)); assert.ok(m.plan, m.text); s.decide(m.id, true); const code = s.project.steps.find((x) => x.codes), run = s.project.steps.find((x) => x.runs); assert.ok(code && run?.needs.includes(code.id)); assert.ok(code.needs.some((n) => s.step(n).kind === 'you' && n !== 'question'), 'the hardware is asked for first');
    }),
    t.test('a change you ask for is made, checked, and leaves the rest alone', async () => {
      const s = make(folder(), [notes()], { goal: 'Sum up the notes in three to five sentences for the school board.', checks: ['Every number agrees with the notes'], worker: await pick(claude, /Haiku 5/), checker: await pick(codex, /Luna/), minutes: 4, limit: { of: 'words', most: 120 } }, 'What happened to attendance?'), r = new Runner(agents);
      await r.start(s, 'report'); assert.equal(s.project.attempts.report!.state, 'ready', s.project.attempts.report!.note); const before = s.draft('report');
      r.revise(s, 'report', 'End with one sentence that says these notes cannot prove what caused the change.'); while (r.busy) await new Promise((x) => setTimeout(x, 200));
      const a = s.project.attempts.report!; console.log(before, '\n---\n', s.draft('report'), a.results, a.unsupported, JSON.stringify(evidence(s, 'report', 'draft'), null, 1)); assert.equal(a.state, 'ready', a.note);
      assert.ok(a.results.find((x) => x.check.startsWith('What was asked for was done'))!.pass); assert.match(s.draft('report'), /cause|prove/i); assert.ok(a.results.find((x) => x.check === 'At most 120 words')!.pass); assert.notEqual(before, s.draft('report'));
    }),
    ...both.map(([name, agent, big]) => t.test(`${name} plans what you provide, a choice, and a length`, async () => {
      const s = make(folder(), [], {}, 'Why do families like the later school start?'), known = await Promise.all([claude.info(), codex.info()]); s.change([{ do: 'add', id: 'x', set: step({ name: 'Plan', goal: 'Plan six interviews with parents.' }) }, { do: 'remove', id: 'report' }]); s.setCoordinator(await pick(agent, big));
      await new Coordinator(agents, new Runner(agents)).talk(s, 'I will hold the interviews myself after the plan and bring my notes. Then I want to choose myself which of two or three storylines the article follows, and then have the article, at most two pages as a PDF.', null, known);
      const m = s.project.chat.at(-1)!; console.log(name, m.text, JSON.stringify(m.plan?.changes, null, 1)); assert.ok(m.plan, m.text); const sets = m.plan.changes.flatMap((c) => (c.do === 'add' ? [c.set] : []));
      assert.ok(sets.some((x) => x.format === 'you')); assert.ok(sets.some((x) => x.format === 'pick')); const art = sets.find((x) => x.format === 'tex')!; assert.deepEqual(art.limit, { of: 'pages', most: 2 });
    })),
  ]);
});
