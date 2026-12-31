// Places the steps and draws one strand for every real connection. Nothing here is drawn by hand.
import type { Places, Step } from '../shared/types.ts';

type Spot = { col: number; lane: number };
export type Strand = { from: string; to: string; threads: string[]; casing: string; length: number };
export type Node = { id: string; left: number; top: number; stretch: number; delay: number; /** Room for its name, in percent, where the person put it. */ room?: number };
export type Weave = { width: number; height: number; /** Room for one column, in percent. */ gap: number; strands: Strand[]; nodes: Node[] };

const WIDTH = 1400, ROW = 125, PORT = 17, BEND = 190, THREAD_GAP = 3.1;
const columnWidth = (cols: number) => cols ? Math.min(1220 / cols, 560) : WIDTH;
/** Leave room for a bend even when the workflow has many narrow columns. */
function bend(a: number, b: number): [number, number] {
  const inset = (b - a) * 0.3;
  return [Math.max(a + Math.min(50, inset), b - 52 - BEND), b - Math.min(52, inset)];
}

function bundle(thread: (offset: number) => string) {
  const threads = [-2, -1, 0, 1, 2].map((j) => thread(j * THREAD_GAP));
  return { threads, casing: threads[2]! };
}

type Point = { x: number; y: number };
/** The two ends of each half-turn move equally in opposite directions, so
 * every thread shares the same center. Compensate for the SVG's x/y stretch. */
function returnThread(a: Point, b: Point, lane: number, offset: number, dir = 1, scale = 1, labelX = (a.x + b.x) / 2) {
  const r = a.x + dir * Math.max(24, (labelX - a.x) * dir);
  const l = b.x - dir * Math.max(24, (b.x - labelX) * dir);
  const halfWidth = 2 * THREAD_GAP;
  // Keep the inside thread from reversing in very tight lanes.
  const gap = offset * Math.min(1, Math.abs(a.y - lane) / (2 * halfWidth + 1), Math.abs(b.y - lane) / (2 * halfWidth + 1));
  const start = a.y + gap, mid = lane - gap, end = b.y + gap;
  const turn = (x: number, side: number, from: number, to: number, y: number) => {
    const radius = Math.abs(y - lane) / 2;
    const ry = Math.abs(to - from) / 2;
    // At the canvas edge, fit the entire family of concentric ellipses in the available space.
    const room = Math.max(0, side > 0 ? WIDTH - x : x);
    const rx = ry * Math.min(scale, room / (radius + halfWidth));
    const sweep = side * (to - from) > 0 ? 1 : 0;
    return `A${rx} ${ry} 0 0 ${sweep} ${x} ${to}`;
  };
  return `M${a.x} ${start}H${r}${turn(r, dir, start, mid, a.y)}H${l}${turn(l, -dir, mid, end, b.y)}H${b.x}`;
}

/** Columns that several projects share, so that their items line up. */
export type Grid = { col: (id: string) => number; cols: number };

/** A step stands one column to the right of the last thing it uses. */
export function spots(steps: Step[], grid?: Grid): Record<string, Spot> {
  const col: Record<string, number> = {}, groups: string[][] = [];
  for (const s of steps) { const c = grid ? grid.col(s.id) : Math.max(-1, ...s.needs.map((n) => col[n]!)) + 1; col[s.id] = c; (groups[c] ??= []).push(s.id); }
  // Keep the longest dependency chain on a single horizontal line. Spread
  // siblings in the remaining lanes without shifting later columns.
  const branch = (c: number) => !grid && c > 0 && c < groups.length - 1;
  const center = Math.max(0.5, ...groups.map((g, c) => branch(c) ? Math.floor(g.length / 2) : (g.length - 1) / 2).filter(Number.isFinite));
  const out: Record<string, Spot> = {}, byId = new Map(steps.map((s) => [s.id, s]));
  const path = new Set<string>();
  let current = groups.at(-1)?.[0];
  while (current && !path.has(current)) {
    path.add(current);
    current = byId.get(current)?.needs.toSorted((a, b) => col[b]! - col[a]!)[0];
  }
  groups.forEach((g, c) => {
    if (!branch(c)) {
      g.forEach((id, i) => { out[id] = { col: c, lane: g.length === 1 ? center : i * 2 * center / (g.length - 1) }; });
      return;
    }
    const ordered = g.toSorted((a, b) => Number(path.has(b)) - Number(path.has(a)));
    ordered.forEach((id, i) => {
      const offset = Math.ceil(i / 2) * (i % 2 ? -1 : 1);
      out[id] = { col: c, lane: center + offset };
    });
  });
  return out;
}

/** Connections that another path already shows, such as A to C when A leads to B and B to C. As "from>to". */
export function implied(steps: Step[]): Set<string> {
  const above = new Map<string, Set<string>>(), out = new Set<string>(); // steps stand after what they use
  for (const s of steps) {
    above.set(s.id, new Set(s.needs.flatMap((n) => [n, ...(above.get(n) ?? [])])));
    for (const n of s.needs) if (s.needs.some((m) => m !== n && above.get(m)?.has(n))) out.add(`${n}>${s.id}`);
  }
  return out;
}

/** Both plans in one picture: what a change adds, and what it takes away. */
export function both(before: Step[], after: Step[]): Step[] {
  let left = [...after.map((s) => ({ ...s, needs: [...new Set([...s.needs, ...(before.find((b) => b.id === s.id)?.needs ?? [])])] })), ...before.filter((b) => !after.some((s) => s.id === b.id))];
  const out: Step[] = [], placed = new Set<string>();
  while (left.length) {
    const next = left.find((s) => s.needs.every((n) => placed.has(n)));
    if (!next) return after; // turned around completely, so the two cannot share one picture
    out.push(next); placed.add(next.id); left = left.filter((s) => s !== next);
  }
  return out;
}

/** Strands pass a step on the side where there is room: above it, or below it in the narrow band, where names stand above. */
export function weave(steps: Step[], below = false, grid?: Grid): Weave {
  const at = spots(steps, grid), all = Object.values(at), cols = grid?.cols ?? Math.max(0, ...all.map((p) => p.col)), rows = Math.max(1, ...all.map((p) => p.lane));
  const gapX = columnWidth(cols), X = (c: number) => WIDTH / 2 + (c - cols / 2) * gapX;
  const gap = (c: number) => bend(X(c - 1), X(c));
  const strands: Strand[] = [], nodes: Node[] = [], passing: { col: number; lane: number; from: string }[] = [];
  /** A step that opens many files is taller, and its words stand further from its middle. */
  const tall = steps.map((s) => ({ ...at[s.id]!, half: (Math.max(0, s.needs.length - 1) * PORT) / ROW / 2 }));
  /** The nearest lane where this strand meets no step, and no strand from somewhere else. */
  const free = (c: number, lane: number, from: string) => {
    const ok = (l: number, far: number) => !tall.some((p) => p.col === c && Math.abs(p.lane - l) < far + p.half) && !passing.some((p) => p.col === c && p.from !== from && Math.abs(p.lane - l) < 0.2);
    if (ok(lane, 0.4)) return lane;
    const tries = Array.from({ length: 8 * rows + 8 }, (_, i) => lane + (Math.floor(i / 2) + 1) * 0.25 * ((i % 2 === 0) === below ? 1 : -1));
    return tries.find((l) => l >= 0 && l <= rows && ok(l, 0.45)) ?? tries.find((l) => ok(l, 0.45))!;
  };
  const routes = steps.map((s) => {
    const me = at[s.id]!;
    return { s, me, ways: s.needs.map((from) => {
      const a = at[from]!, turns: [number, number][] = []; let lane = a.lane;
      for (let c = a.col + 1; c < me.col; c++) { const l = free(c, lane, from); if (l !== lane) turns.push([c, (lane = l)]); passing.push({ col: c, lane, from }); }
      return { from, a, lane, turns };
    }).sort((m, n) => m.lane - n.lane || m.a.col - n.a.col) };
  });
  // a strand that had to go around the outside gets its room inside the picture
  const low = Math.min(0, ...passing.map((p) => p.lane)), high = Math.max(rows, ...passing.map((p) => p.lane)), height = (high - low) * ROW, Y = (l: number) => (l - low) * ROW;
  for (const { s, me, ways } of routes) {
    ways.forEach((w, i) => {
      const port = (i - (ways.length - 1) / 2) * PORT, bends: [number, number][] = [...w.turns.map(([c, l]): [number, number] => [c, Y(l)]), [me.col, Y(me.lane) + port]], x0 = X(w.a.col), y0 = Y(w.a.lane);
      // five threads that change places in every bend, like a twist of yarn
      const thread = (o: number) => {
        let y = y0, t = o, d = `M${x0.toFixed(0)} ${(y + t).toFixed(1)}`;
        for (const [c, to] of bends) { const [p, q] = gap(c), m = ((p + q) / 2).toFixed(0), n = to === y ? t : -t; d += `H${p.toFixed(0)}C${m} ${(y + t).toFixed(1)} ${m} ${(to + n).toFixed(1)} ${q.toFixed(0)} ${(to + n).toFixed(1)}`; y = to; t = n; }
        return `${d}H${X(me.col).toFixed(0)}`;
      };
      strands.push({ from: w.from, to: s.id, ...bundle(thread), length: Math.round((X(me.col) - x0 + Math.abs(Y(me.lane) - y0) + w.turns.length * ROW) * 1.9) });
    });
    nodes.push({ id: s.id, left: (X(me.col) / WIDTH) * 100, top: (Y(me.lane) / height) * 100, stretch: (Math.max(0, ways.length - 1) * PORT / height) * 100, delay: me.col * 0.16 });
  }
  return { width: WIDTH, height, gap: (gapX / WIDTH) * 100, strands, nodes };
}

/** The same picture with every step where the person put it. Strands leave to the right and arrive from the left, and go around the steps between. In the narrow band (below) the steps fill its height, and if they would cover each other there, Trellis places them. */
export function scatter(steps: Step[], places: Places, below = false, aspect?: number): Weave {
  type Dot = { x: number; y: number; half: number };
  const at: Record<string, Dot> = {}, half = (s: Step) => (Math.max(0, s.needs.length - 1) * PORT) / 2, near = (a: Dot, b: Dot, dx: number, dy: number) => Math.abs(a.x - b.x) < dx && Math.abs(a.y - b.y) < dy; let height = places.h;
  for (const s of steps) { const p = places.at[s.id]; if (p) at[s.id] = { x: p.x * WIDTH, y: p.y * height, half: half(s) }; }
  // a step that came later stands to the right of what it uses, where nothing is yet
  for (const s of steps) if (!at[s.id]) {
    const from = s.needs.map((n) => at[n]!), y = from.length ? from.reduce((n, p) => n + p.y, 0) / from.length : height / 2, me: Dot = { x: from.length ? Math.max(...from.map((p) => p.x)) + 200 : 90, y, half: half(s) }, free = (l: number) => l >= 0 && l <= height && !Object.values(at).some((p) => near(p, { ...me, y: l }, 110, 90));
    me.y = Array.from({ length: 80 }, (_, i) => y + Math.ceil(i / 2) * (i % 2 ? 15 : -15)).find(free) ?? y; at[s.id] = me;
  }
  const dots = Object.values(at), right = Math.max(...dots.map((p) => p.x)), edge = WIDTH * 0.97; if (right > edge) for (const p of dots) p.x = 42 + ((p.x - 42) * (edge - 42)) / (right - 42);
  if (below) {
    const top = Math.min(...dots.map((p) => p.y)), tall = Math.max(...dots.map((p) => p.y)) - top; height = Math.min(500, Math.max(ROW, tall)); for (const p of dots) p.y = tall < 1 ? height / 2 : ((p.y - top) / tall) * height;
    if (dots.some((a, i) => dots.slice(i + 1).some((b) => near(a, b, 70, (height * 34) / 122)))) return weave(steps, true);
  }
  const strands: Strand[] = [], nodes: Node[] = [], passing: { a: number; b: number; y: number; from: string }[] = [], out = below ? 15 : 40;
  /** The nearest height at which a strand can run from a to b, clear of these steps and of strands from elsewhere. */
  const lane = (a: number, b: number, y: number, from: string, all: Dot[], room = 50) => {
    const ok = (l: number, far: number) => !all.some((p) => Math.abs(p.y - l) < far + p.half) && !passing.some((p) => p.from !== from && p.a < b && p.b > a && Math.abs(p.y - l) < 25);
    const tries = ok(y, room) ? [] : Array.from({ length: 80 }, (_, i) => y + (Math.floor(i / 2) + 1) * 31.25 * ((i % 2 === 0) === below ? 1 : -1));
    const l = tries.find((n) => n >= 0 && n <= height && ok(n, room + 6)) ?? tries.find((n) => n > -out && n < height + out && ok(n, room + 6)) ?? y;
    passing.push({ a, b, y: l, from }); return l;
  };
  const gapX = columnWidth(Math.max(0, ...Object.values(spots(steps)).map((p) => p.col)));
  const clearance = Math.min(50, gapX * 0.4);
  const routes = steps.map((s) => ({ s, me: at[s.id]!, ways: s.needs.map((from) => {
    const a = at[from]!, me = at[s.id]!, bends: { after: number; x: number; y: number }[] = [], ahead = me.x - a.x > Math.min(60, gapX * 0.8); let y = a.y, after = a.x;
    if (ahead) {
      const groups: Dot[][] = []; for (const p of dots.filter((p) => p.x > a.x + Math.min(30, clearance) && p.x < me.x - Math.min(30, clearance)).sort((m, n) => m.x - n.x)) { const last = groups.at(-1); if (last && p.x - last.at(-1)!.x < Math.min(70, gapX * 0.9)) last.push(p); else groups.push([p]); }
      for (const g of groups) {
        const x = g[0]!.x, end = g.at(-1)!.x, l = lane(x - clearance, end + clearance, y, from, g); if (l !== y) bends.push({ after, x, y: (y = l) }); after = end;
      }
    }
    return { from, a, y, after, bends, ahead, back: ahead ? 0 : lane(me.x - 60, a.x + 60, (a.y + me.y) / 2, from, dots.filter((p) => p.x > me.x - 60 && p.x < a.x + 60), 34) };
  }).sort((m, n) => m.y - n.y || m.a.x - n.a.x) }));
  for (const { s, me, ways } of routes) {
    ways.forEach((w, i) => {
      const to = me.y + (i - (ways.length - 1) / 2) * PORT, n = (v: number) => v.toFixed(1);
      const thread = (o: number) => {
        if (!w.ahead) return returnThread(w.a, { x: me.x, y: to }, w.back, o, 1, aspect ? aspect * WIDTH / height : 1);
        let y = w.a.y, t = o, d = `M${n(w.a.x)} ${n(y + t)}`;
        for (const b of [...w.bends, { after: w.after, x: me.x, y: to }]) { const [p, q] = bend(b.after, b.x), m = (p + q) / 2, u = Math.abs(b.y - y) < 0.05 ? t : -t; d += `H${n(p)}C${n(m)} ${n(y + t)} ${n(m)} ${n(b.y + u)} ${n(q)} ${n(b.y + u)}`; y = b.y; t = u; }
        return `${d}H${n(me.x)}`;
      };
      strands.push({ from: w.from, to: s.id, ...bundle(thread), length: Math.round((Math.abs(me.x - w.a.x) + Math.abs(to - w.a.y) + 300 + (w.ahead ? 0 : 2 * Math.abs(w.back - w.a.y)) + w.bends.length * 2 * ROW) * 2.4) });
    });
    const left = (me.x / WIDTH) * 100, beside = dots.filter((p) => p !== me && Math.abs(p.y - me.y) < height * (below ? 0.25 : 0.09)).map((p) => (Math.abs(p.x - me.x) / WIDTH) * 100);
    nodes.push({ id: s.id, left, top: (me.y / height) * 100, stretch: ((2 * me.half) / height) * 100, delay: left / 60, room: Math.max(7, Math.min(40, 2 * Math.min(left, 100 - left) + 4, ...beside)) });
  }
  return { width: WIDTH, height, gap: (gapX / WIDTH) * 100, strands, nodes };
}

/** Keep overlapping feedback paths in separate lanes, with their labels on the straight section. */
export function feedbackRoutes(steps: Step[], { nodes, gap, height }: Weave, aspect = height / WIDTH) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const used: { left: number; right: number; x: number; y: number }[] = [];
  const width = Math.min(32, gap * 0.8);
  const point = (p: Node) => ({ x: p.left * WIDTH / 100, y: p.top * height / 100 });
  const scale = aspect * WIDTH / height;
  return steps.flatMap((step) => Object.entries(step.feedback ?? {}).map(([from, n]) => {
    const a = byId.get(from)!, b = byId.get(step.id)!;
    const mid = Math.max(width / 2, Math.min(100 - width / 2, (a.left + b.left) / 2));
    const left = Math.min(a.left, b.left, mid - width / 2), right = Math.max(a.left, b.left, mid + width / 2);
    const nearby = nodes.filter((p) => p.left >= left && p.left <= right);
    const rows = [5, 95, 18, 82, 31, 69, 44, 56].map((y) => a.top + b.top >= 100 ? y : 100 - y);
    const clearance = (y: number) => Math.min(...nearby.map((p) => Math.abs(y - p.top) - p.stretch / 2));
    const free = (y: number) => used.every((p) => y !== p.y || left >= p.right || right <= p.left);
    const lane = rows.find((y) => free(y) && clearance(y) >= 18);
    // On crowded maps share a lane only after trying separate rows.
    const choices = [mid];
    for (let i = 1; i * width < 100; i++) choices.push(mid + i * width, mid - i * width);
    const slots = choices.filter((x) => x >= left + width / 2 && x <= right - width / 2);
    const label = lane !== undefined ? { x: mid, y: lane } : rows.sort((a, b) => clearance(b) - clearance(a))
      .flatMap((y) => slots.map((x) => ({ x, y })))
      .find(({ x, y }) => used.every((p) => y !== p.y || Math.abs(x - p.x) >= width - 0.01))
      ?? { x: mid, y: 5 + 90 * (used.length / (used.length + 1)) };
    used.push({ left, right, ...label });
    const dir = a.left >= b.left ? 1 : -1;
    const start = point(a), end = point(b);
    const paths = bundle((o) => returnThread(start, end, label.y * height / 100, o, dir, scale, label.x * WIDTH / 100));
    return { from, to: step.id, n, dir, ...paths, ...label };
  }));
}
