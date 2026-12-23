// Uses a little of the real Claude and Codex allowance: each checks a typeset page of the other by its picture, and both propose ideas that are then compared.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { claude } from '../../src/agents/claude.ts';
import { codex } from '../../src/agents/codex.ts';
import { Store } from '../../src/engine/project.ts';
import { Runner } from '../../src/engine/run.ts';
import { readChoice } from '../../src/shared/choice.ts';
import { LOOKS, verdict } from '../../src/shared/plan.ts';
import type { Choice } from '../../src/shared/types.ts';

test('real models look at pages, vote, and find ideas that are much alike', { skip: !process.env.TRELLIS_LIVE, timeout: 300_000 }, async () => {
  const [a, b] = (await Promise.all([claude.info(), codex.info()])).map((i, k): Choice => { const m = i.models.find((x) => (k ? /Luna/ : /Haiku 5/).test(x.name))!; return { provider: i.provider, model: m.id, name: m.name, effort: 'low' }; }) as [Choice, Choice];
  const s = Store.create({ folder: join(mkdtempSync(join(tmpdir(), 'trellis-live-')), 'P'), name: 'Tea', question: 'Does tea cool faster in a wide cup than in a narrow one?', files: [], coordinator: a }), r = new Runner({ claude, codex });
  const base = { needs: ['question'], minutes: 4, tries: 2, auto: false, lock: false, skill: null }, note = 'Write a note of at most one page that proposes how to answer the question at home. Use one small table for the planned measurements.';
  s.change([{ do: 'add', id: 'one', set: { ...base, name: 'One', goal: note, checks: ['It proposes a fair comparison'], format: 'tex', worker: a, checker: b } }, { do: 'add', id: 'two', set: { ...base, name: 'Two', goal: note, checks: ['It proposes a fair comparison'], format: 'tex', worker: b, checker: a } }, { do: 'add', id: 'ideas', set: { ...base, name: 'Ideas', goal: 'Propose ways to answer the question at home.', checks: [], format: 'ideas', worker: a, checker: b } }]);
  await Promise.all(['one', 'two', 'ideas'].map((id) => r.start(s, id)));
  for (const id of ['one', 'two', 'ideas']) { const t = s.project.attempts[id]!; console.log(`\n=== ${id}: ${t.state}. ${t.note}\n${t.results.map((x) => `${verdict(x)} | ${x.check}: ${x.reason}`).join('\n')}\nremarks: ${t.remarks ?? '-'}\ngiven: ${JSON.stringify(t.given)}\nvotes: ${JSON.stringify(t.votes)}`); }
  for (const id of ['one', 'two']) { const t = s.project.attempts[id]!; assert.ok(t.given!.pages > 0, `${t.given!.name} saw the pages`); assert.ok(t.results.some((x) => x.check === LOOKS)); assert.ok(t.results.some((x) => x.check === 'At most 1 page'), 'the limit in the goal is counted'); }
  const c = readChoice(s.draft('ideas'))!; console.log(c.options.map((o) => `${o.name} (${o.by})${o.like ? ` like ${o.like}: ${o.special}` : ''}`).join('\n')); assert.equal(c.options.length, 6); assert.equal(s.project.attempts.ideas!.votes!.length, 2);
});
