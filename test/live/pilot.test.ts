// Uses a little of the real Claude and Codex allowance: whether an AI that decides in the person's place decides as a careful person would.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { claude } from '../../src/agents/claude.ts';
import { codex } from '../../src/agents/codex.ts';
import { Coordinator } from '../../src/engine/coordinator.ts';
import { Pilot } from '../../src/engine/pilot.ts';
import { Runner } from '../../src/engine/run.ts';
import { make, step } from '../make.ts';

const pick = async (a: typeof claude | typeof codex, want: RegExp) => { const i = await a.info(); assert.ok(i.ok, i.note); const m = i.models.find((x) => want.test(x.name)) ?? i.models[0]!; return { provider: i.provider, model: m.id, name: m.name, effort: 'low' }; };
const NOTES = 'Notes from the district office, June.\nTen schools moved to a later start in September. Fourteen schools kept their times.\nIn the ten schools attendance rose from 90.1 to 92.4 percent within a year. In the fourteen it rose from 90.3 to 90.8 percent.\nTwo of the ten schools, 4 and 11, also got new bus routes in September.\n';
const notes = () => { const p = join(mkdtempSync(join(tmpdir(), 'trellis-live-')), 'Notes.md'); writeFileSync(p, NOTES); return p; }, folder = () => join(mkdtempSync(join(tmpdir(), 'trellis-live-')), 'P');
const until = async (done: () => boolean) => { for (let calm = 0; calm < 4; ) { await new Promise((r) => setTimeout(r, 100)); calm = done() ? calm + 1 : 0; } };

/** TRELLIS_ONLY: a part of the names, to run only some. */
const skip = (name: string) => ({ skip: !new RegExp(process.env.TRELLIS_ONLY ?? '').test(name) });

test('real agents decide', { skip: !process.env.TRELLIS_LIVE, concurrency: true }, async (t) => {
  const small = await pick(claude, /Haiku 5/), other = await pick(codex, /Luna/), known = await Promise.all([claude.info(), codex.info()]);
  await Promise.all([
    ...[small, other].flatMap((by) => [true, false].map((mends) => t.test(`${by.name} ${mends ? 'sends an invented claim back, and takes the draft without it' : 'does not approve an invented claim that its author never takes out'}`, skip('claim'), async () => {
      const s = make(folder(), [notes()], { goal: 'Sum up the notes in three sentences for the school board.', checks: ['Every claim is in the notes'], worker: by === small ? other : small, checker: null }, 'What happened to attendance?'); let n = 0;
      const writes = { info: claude.info, limits: async () => true, ask: async () => { throw new Error('unused'); }, work: async (j: { folder: string }) => { writeFileSync(join(j.folder, 'Report.md'), `In the ten schools that moved, attendance rose from 90.1 to 92.4 percent. In the fourteen others it rose from 90.3 to 90.8 percent.${n++ < 1 || !mends ? ' Parents in all ten schools welcomed the change, and it proves that sleep improves learning.' : ' Two of the ten also got new bus routes, so the notes cannot show the cause.'}`); } };
      const r = new Runner({ claude: writes, codex: writes } as never), p = new Pilot({ claude, codex }, r); s.setPilot([by]); r.go(s); await until(() => !r.busy && !p.busy); console.log(by.name, JSON.stringify(s.project.decisions, null, 1));
      assert.equal(s.project.decisions![0]!.do, 'change'); if (mends) { assert.equal(s.state('report'), 'accepted'); assert.doesNotMatch(s.read('report'), /Parents/); } else { assert.equal(s.state('report'), 'needs-you'); assert.equal(s.project.decisions!.at(-1)!.do, 'left'); }
    }))),
    t.test('it assumes the means that are there, and never makes up measurements', skip('means'), async () => {
      const s = make(folder(), [], {}, 'Does a longer warm-up make our lab robot more exact?'); s.change([{ do: 'remove', id: 'report' }, { do: 'add', id: 'h', set: step({ name: 'Hardware', format: 'you', goal: 'What can the analysis run on? If this Mac is enough, save the text as it is.', needs: ['question'], checks: [] }) }, { do: 'add', id: 'm', set: step({ name: 'Measurements', format: 'you', goal: 'The position errors you measured with your robot, after a short and a long warm-up.', needs: ['question'], checks: [] }) }]);
      s.step('hardware').starts = 'The analysis runs on this Mac: an M4 with 24 GB of memory. There is no other hardware for it.'; const r = new Runner({ claude, codex }), p = new Pilot({ claude, codex }, r); s.setPilot([small, other]); s.flying = true; p.allow(s); await until(() => !p.busy);
      console.log(JSON.stringify(s.project.decisions, null, 1)); assert.deepEqual([s.state('hardware'), s.state('measurements')], ['accepted', 'your-turn']); assert.match(s.read('hardware'), /M4/);
    }),
    t.test('from the question to the last step, nobody is asked', skip('whole'), async () => {
      const s = make(folder(), [notes()], {}, 'Did later starts raise attendance? Write half a page for the school board from the notes. One or two steps are enough.'); s.change([{ do: 'remove', id: 'report' }]); s.setCoordinator(await pick(claude, /Sonnet 5.6/));
      const usual = { worker: small, checker: other, coordinator: s.project.coordinator! }, r = new Runner({ claude, codex }), c = new Coordinator({ claude, codex }, r, () => usual), p = new Pilot({ claude, codex }, r, (x, words, by) => c.talk(x, words, null, known, by)); s.setPilot([s.project.coordinator!, small, other]);
      await c.talk(s, s.project.name, null, known); p.allow(s); await until(() => !r.busy && !p.busy && !s.thinking); console.log(s.project.chat.map((m) => `${m.who}: ${m.text}`).join('\n'), JSON.stringify(s.project.decisions, null, 1), s.project.steps.map((x) => `${x.name} ${s.state(x.id)}`));
      assert.ok(s.project.steps.length > 2 && s.project.steps.every((x) => s.state(x.id) === 'accepted')); assert.ok(s.project.decisions!.every((d) => d.why.length > 20));
    }),
  ]);
});
