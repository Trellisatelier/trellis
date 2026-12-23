import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Step } from '../src/shared/types.ts';
import { both, spots, weave } from '../src/ui/layout.ts';

const step = (id: string, ...needs: string[]): Step => ({ id, name: id, file: `${id}.md`, kind: 'you', needs });
const study = [step('question'), step('data'), step('sources', 'question'), step('plan', 'question', 'data', 'sources'), step('code', 'plan'), step('results', 'code', 'data'), step('findings', 'plan', 'results'), step('paper', 'sources', 'plan', 'findings'), step('slides', 'sources', 'plan', 'findings')];

test('there is exactly one strand for each connection', () => {
  const pairs = (s: Step[]) => s.flatMap((x) => x.needs.map((n) => `${n}>${x.id}`)).sort();
  assert.deepEqual(weave(study).strands.map((s) => `${s.from}>${s.to}`).sort(), pairs(study));
});

test('work runs left to right, and no two steps share a place', () => {
  const at = spots(study);
  for (const s of study) for (const n of s.needs) assert.ok(at[n]!.col < at[s.id]!.col);
  assert.equal(new Set(Object.values(at).map((p) => `${p.col},${p.lane}`)).size, study.length);
});

const chain = [step('question'), step('sources', 'question'), step('method', 'question', 'sources'), step('analysis', 'method'), step('findings', 'method', 'analysis'), step('slides', 'sources', 'findings'), step('letter', 'findings'), step('report', 'sources', 'method', 'findings')];
const plans = [study, chain, [step('a'), step('b', 'a'), step('c', 'b'), step('d', 'a', 'c')], [step('a'), step('b', 'a'), step('c', 'a', 'b'), step('d', 'a', 'b', 'c'), step('e', 'a', 'b', 'c', 'd')], [1, 2, 3, 4, 5, 6].map((i) => step(`f${i}`)).concat(step('r', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6')),
  [step('q'), step('call'), step('req', 'q', 'call'), step('way', 'q', 'req'), step('outline', 'q', 'req', 'way'), step('draft', 'q', 'req', 'outline'), step('review', 'req', 'draft'), step('proposal', 'q', 'req', 'draft', 'review'), step('summary', 'req', 'proposal')]];
/** The level stretches of a strand: from x, to x, height. */
const level = (d: string) => { const p = d.match(/-?[\d.]+/g)!.map(Number), flat: [number, number, number][] = []; let [x, y] = [p[0]!, p[1]!]; for (const m of d.matchAll(/H([\d.]+)|C[\d.-]+ [\d.-]+ [\d.-]+ [\d.-]+ ([\d.-]+) ([\d.-]+)/g)) if (m[1]) { flat.push([x, +m[1], y]); x = +m[1]; } else { x = +m[2]!; y = +m[3]!; } return flat; };

test('strands from different items never run on top of each other', () => {
  for (const steps of plans) for (const below of [false, true]) {
    const all = weave(steps, below).strands;
    for (const s of all) for (const o of all) if (s.from < o.from) for (const [a, b, h] of level(s.casing)) for (const [c, d, k] of level(o.casing)) assert.ok(Math.min(b, d) - Math.max(a, c) < 20 || Math.abs(h - k) > 12, `${s.from}>${s.to} hides ${o.from}>${o.to} (${steps.length} items)`);
  }
});

test('a strand never runs through a step that does not use it', () => {
  for (const steps of plans) for (const below of [false, true]) {
    const w = weave(steps, below);
    for (const s of w.strands) for (const n of w.nodes) if (n.id !== s.from && n.id !== s.to) for (const [a, b, h] of level(s.casing)) assert.ok(!(n.left * 14 > a && n.left * 14 < b && Math.abs((n.top / 100) * w.height - h) < 14), `${s.from}>${s.to} crosses ${n.id}`);
    for (const s of w.strands) for (const [, , h] of level(s.casing)) assert.ok(h >= -20 && h <= w.height + 20, `${s.from}>${s.to} leaves the picture`);
    for (const n of w.nodes) assert.ok(n.left > 3 && n.left < 97 && n.top >= 0 && n.top <= 100);
  }
});

test('a change shows what it adds and what it takes away in one picture', () => {
  const after = [step('a'), step('n', 'a'), step('c', 'n')], before = [step('a'), step('b', 'a'), step('c', 'b')];
  assert.deepEqual(both(before, after).map((s) => [s.id, s.needs]), [['a', []], ['n', ['a']], ['b', ['a']], ['c', ['n', 'b']]]);
  assert.deepEqual(both([step('a'), step('b', 'a')], [step('b'), step('a', 'b')]).map((s) => s.id), ['b', 'a']);
});

test('a strand keeps clear of the words of a tall step', () => {
  const w = weave([step('a'), step('b'), step('c', 'a'), step('d', 'a', 'b', 'c'), step('e', 'a', 'b', 'c', 'd'), step('f', 'b', 'e')]);
  const e = w.nodes.find((n) => n.id === 'e')!, ends = ((e.top + e.stretch / 2) / 100) * w.height, starts = ((e.top - e.stretch / 2) / 100) * w.height, [, , y] = level(w.strands.find((x) => x.from === 'b' && x.to === 'f')!.casing).find(([a, b]) => a <= e.left * 14 && b >= e.left * 14)!;
  assert.ok(y > ends + 45 || y < starts - 30, `it passes at ${y}, the step is from ${starts} to ${ends}`);
});
