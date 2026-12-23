// Uses a little of the real Claude and Codex allowance: npm run test:live
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { claude } from '../../src/agents/claude.ts';
import { codex } from '../../src/agents/codex.ts';
import { draftStep, lead } from '../../src/engine/coordinator.ts';
import { Store } from '../../src/engine/project.ts';
import { Runner } from '../../src/engine/run.ts';
import { apply, usualOf } from '../../src/shared/plan.ts';

const live = { skip: !process.env.TRELLIS_LIVE, timeout: 400_000 }, agents = { claude, codex };
const NOTES = '# Interview notes\n\nMaria, teacher, 12 March 2024: "Mornings are calmer since the change." She worries about sports in the afternoon.\n\nTom, bus driver, 3 April 2024: "The second route is always late." He wants two more drivers.\n\nAna, parent, 20 April 2024: "My son finally eats breakfast." Child care after school costs her more.\n';
const project = async (provider: 'claude' | 'codex') => {
  const known = await Promise.all([claude.info(), codex.info()]), dir = mkdtempSync(join(tmpdir(), 'trellis-draft-')), notes = join(dir, 'Interviews.md'); writeFileSync(notes, NOTES);
  return { known, store: Store.create({ folder: join(dir, 'P'), name: 'Later-Starts', question: 'Did later school starts help our town?', files: [notes], coordinator: lead([known.find((k) => k.provider === provider)!], {}) }) };
};

describe('real models make steps from spoken words', { concurrency: 8 }, () => {
  for (const provider of ['claude', 'codex'] as const) for (const [said, format] of [
    ['um so take the interviews and show me what each person said, what worries them, side by side, and also when we talked to them', 'md'],
    ['make slides for the school board, like ten minutes', 'deck'],
    ['请根据访谈做一个表格，比较每个人的看法和担心', 'md'],
  ] as const) test(`${provider}: ${said}`, live, async () => {
    const { known, store } = await project(provider), t = Date.now(), d = await draftStep(agents, store, known, {}, { words: said, now: null }, AbortSignal.timeout(180_000));
    console.log(provider, `${((Date.now() - t) / 1000).toFixed(1)} s`, JSON.stringify({ name: d.set.name, goal: d.set.goal, checks: d.set.checks, needs: d.set.needs, format: d.set.format, page: d.set.page, skill: d.set.skill?.id, note: d.note }, null, 1));
    assert.equal(d.set.format, format); assert.ok(d.set.needs.includes('interviews')); apply(store.project.steps, [{ do: 'add', id: 'x', set: d.set }]);
    if (format === 'md') assert.ok(d.set.page!.length >= 1);
  });

  test('a step is changed by words, and its page is what was planned', live, async () => {
    const { known, store } = await project('claude'), u = usualOf(known, {})!, ask = (words: string, now: Parameters<typeof draftStep>[4]['now']) => draftStep(agents, store, known, {}, { words, now }, AbortSignal.timeout(180_000));
    const first = await ask('Compare what the three people in the interviews think, and what they worry about.', null), next = await ask('Add a timeline of when each interview was, and keep it under 300 words.', { set: { ...first.set, worker: u.worker, checker: u.checker }, uses: first.uses });
    assert.deepEqual(next.set.limit, { of: 'words', most: 300 }); assert.ok(next.set.page!.some((p) => p.show === 'timeline')); assert.equal(next.set.name, first.set.name);
    store.change([{ do: 'add', id: 'x', set: next.set }]); const s = store.project.steps.at(-1)!; await new Runner(agents).start(store, s.id);
    const a = store.project.attempts[s.id]!; console.log(JSON.stringify(s.page, null, 1), a.results.map((r) => `${r.pass ? 'ok' : 'NO'} ${r.check}: ${r.reason}`), `\n${store.draft(s.id)}`);
    assert.equal(a.state, 'ready'); assert.ok(a.results.find((r) => r.check === 'Every part of its page is there')?.pass);
  });
});
