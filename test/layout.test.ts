import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Step } from '../src/shared/types.ts';
import { both, feedbackRoutes, implied, scatter, spots, weave } from '../src/ui/layout.ts';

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
const level = (d: string) => {
  const flat: [number, number, number][] = [];
  let x = 0, y = 0;
  for (const [, command, args] of d.matchAll(/([MHCA])([^MHCA]+)/g)) {
    const coords = args!.trim().split(/\s+/).map(Number);
    if (command === 'H') { flat.push([x, coords[0]!, y]); x = coords[0]!; }
    else { x = coords.at(-2)!; y = coords.at(-1)!; }
  }
  return flat;
};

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

test('steps stand wherever the person puts them, also before what they use, and strands go around the others', () => {
  const half = { q: { x: 0.1, y: 0.5 }, a: { x: 0.4, y: 0.5 }, b: { x: 0.7, y: 0.5 }, back: { x: 0.05, y: 0.9 } }, steps = [step('q'), step('a', 'q'), step('b', 'q', 'a'), step('back', 'b')], w = scatter(steps, { h: 400, at: half });
  assert.deepEqual(w.nodes.map((n) => [n.id, Math.round(n.left), Math.round(n.top)]), [['q', 10, 50], ['a', 40, 50], ['b', 70, 50], ['back', 5, 90]]); assert.deepEqual(w.strands.map((s) => `${s.from}>${s.to}`).sort(), ['a>b', 'b>back', 'q>a', 'q>b']);
  const over = level(w.strands.find((s) => s.from === 'q' && s.to === 'b')!.casing).find(([a, b]) => a <= 560 && b >= 560)!; assert.ok(Math.abs(over[2] - 200) >= 50, 'it goes around the step between');
  const later = scatter([...steps, step('new', 'b'), step('next', 'new'), step('last', 'next')], { h: 400, at: half }); assert.ok(!/NaN|undefined/.test(JSON.stringify(later))); assert.ok(later.nodes.every((n) => n.left >= 0 && n.left <= 97.01 && n.top >= 0 && n.top <= 100)); const x = (id: string) => later.nodes.find((n) => n.id === id)!.left; assert.ok(x('b') < x('new') && x('new') < x('next') && x('next') < x('last'), 'steps that are added later find a place to the right');
  assert.deepEqual(scatter(steps, { h: 400, at: { ...half, a: { x: 0.11, y: 0.52 } } }, true), weave(steps, true), 'in the narrow band no step covers another');
});

test('deep workflows keep their column spacing and bend forward when moved', () => {
  for (const length of [15, 25]) {
    const steps = Array.from({ length }, (_, i) => i ? step(String(i), String(i - 1)) : step('0'));
    const w = weave(steps), at = Object.fromEntries(w.nodes.map((n) => [n.id, { x: n.left / 100, y: n.top / 100 }]));
    at['2']!.y = 0.8;
    const moved = scatter(steps, { h: w.height, at });
    assert.equal(moved.gap, w.gap);
    for (const { casing } of [...w.strands, ...moved.strands]) {
      const xs = level(casing).flatMap(([a, b]) => [a, b]);
      assert.deepEqual(xs, xs.toSorted((a, b) => a - b), casing);
    }
  }
});

test('feedback follows the five threads around both bends, with the label on the horizontal return', () => {
  const steps = [step('q'), { ...step('a', 'q'), feedback: { b: 0 } }, step('b', 'a')];
  const moved = (x: number) => scatter(steps, { h: 300, at: { q: { x: 0.1, y: 0.3 }, a: { x, y: 0.5 }, b: { x: 0.03, y: 0.8 } } });
  for (const w of [weave(steps), moved(0.97), moved(0.03)]) {
    const route = feedbackRoutes(steps, w)[0]!;
    assert.equal(route.threads.length, w.strands[0]!.threads.length);
    assert.equal(route.casing, route.threads[2]);
    for (const d of route.threads) {
      const runs = level(d);
      assert.equal(runs.length, 3);
      assert.deepEqual(runs.map(([a, b]) => Math.sign(b - a)), [route.dir, -route.dir, route.dir]);
    }
    const [a, b, y] = level(route.casing)[1]!;
    assert.ok(Math.abs(y - route.y * w.height / 100) <= 0.051);
    assert.ok(Math.min(a, b) <= route.x * w.width / 100 && route.x * w.width / 100 <= Math.max(a, b));
  }
});

test('feedback arcs share a center and keep equal radial spacing when the canvas stretches', () => {
  const steps = [step('q'), { ...step('a', 'q'), feedback: { b: 0 } }, step('b', 'a')];
  const w = weave(steps);
  for (const aspect of [0.12, 0.25, 0.65]) {
    const route = feedbackRoutes(steps, w, aspect)[0]!;
    const scale = aspect * w.width / w.height;
    for (const side of [0, 1]) {
      const bends = route.threads.map((d) => {
        const runs = level(d);
        const [, x, y] = runs[side]!, [endX, , endY] = runs[side + 1]!;
        const [rx, ry] = d.split('A')[side + 1]!.split(' ').map(Number);
        assert.equal(x, endX);
        assert.ok(Math.abs(ry! * 2 - Math.abs(y - endY)) < 1e-6);
        assert.ok(rx! > 0 && x - rx! >= 0 && x + rx! <= w.width + 1e-6);
        if (aspect < 0.3 || side === 1) assert.ok(Math.abs(rx! - ry! * scale) < 1e-6, 'circular on screen when there is room');
        return { x, cy: (y + endY) / 2, rx: rx! };
      });
      const delta = bends[1]!.rx - bends[0]!.rx;
      assert.ok(delta > 0);
      bends.forEach(({ x, cy, rx }, i) => {
        assert.equal(x, bends[0]!.x);
        assert.ok(Math.abs(cy - bends[0]!.cy) < 1e-6);
        assert.ok(Math.abs(rx - bends[0]!.rx - i * delta) < 1e-6);
      });
    }
  }
});

test('a connection is spare only if a longer path already shows it', () => {
  const steps = [step('a'), step('b', 'a'), step('c', 'a', 'b'), step('d', 'a', 'c'), step('e', 'a')];
  assert.deepEqual([...implied(steps)], ['a>c', 'a>d']);
});

test('nested return labels with the same midpoint do not cover one another', () => {
  const steps = Array.from({ length: 12 }, (_, i) => step('s' + i, ...(i ? ['s' + (i - 1)] : [])));
  for (let i = 0; i < 6; i++) steps[i]!.feedback = { ['s' + (11 - i)]: 1 };
  const w = weave(steps), { gap } = w;
  const labels = feedbackRoutes(steps, w);
  assert.equal(labels.length, 6);
  assert.equal(new Set(labels.map((p) => p.y)).size, 6);
  for (const a of labels) {
    assert.ok(a.x > 0 && a.x < 100 && a.y > 0 && a.y < 100);
    for (const b of labels) if (a !== b && a.y === b.y) assert.ok(Math.abs(a.x - b.x) >= gap * 0.79);
  }
});
