// Places the steps and draws one strand for every real connection. Nothing here is drawn by hand.
import type { Step } from '../shared/types.ts';

type Spot = { col: number; lane: number };
export type Strand = { from: string; to: string; threads: string[]; casing: string; length: number };
export type Node = { id: string; left: number; top: number; stretch: number; delay: number };
export type Weave = { width: number; height: number; /** Room for one column, in percent. */ gap: number; strands: Strand[]; nodes: Node[] };

const WIDTH = 1400, ROW = 125, PORT = 17, BEND = 190;

/** Columns that several projects share, so that their items line up. */
export type Grid = { col: (id: string) => number; cols: number };

/** A step stands one column to the right of the last thing it uses. */
export function spots(steps: Step[], grid?: Grid): Record<string, Spot> {
  const col: Record<string, number> = {}, groups: string[][] = [];
  for (const s of steps) { const c = grid ? grid.col(s.id) : Math.max(-1, ...s.needs.map((n) => col[n]!)) + 1; col[s.id] = c; (groups[c] ??= []).push(s.id); }
  const rows = Math.max(1, ...groups.filter(Boolean).map((g) => g.length - 1)), out: Record<string, Spot> = {};
  groups.forEach((g, c) => g.forEach((id, i) => { out[id] = { col: c, lane: g.length === 1 ? rows / 2 : (i * rows) / (g.length - 1) }; }));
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
  const at = spots(steps, grid), all = Object.values(at), cols = grid?.cols ?? Math.max(...all.map((p) => p.col)), rows = Math.max(1, ...all.map((p) => p.lane));
  const gapX = cols ? Math.min(1220 / cols, 560) : 0, X = (c: number) => WIDTH / 2 + (c - cols / 2) * gapX;
  const gap = (c: number): [number, number] => [Math.max(X(c - 1) + 50, X(c) - 52 - BEND), X(c) - 52];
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
      strands.push({ from: w.from, to: s.id, threads: [-2, -1, 0, 1, 2].map((j) => thread(j * 3.1)), casing: thread(0), length: Math.round((X(me.col) - x0 + Math.abs(Y(me.lane) - y0) + w.turns.length * ROW) * 1.9) });
    });
    nodes.push({ id: s.id, left: (X(me.col) / WIDTH) * 100, top: (Y(me.lane) / height) * 100, stretch: (Math.max(0, ways.length - 1) * PORT / height) * 100, delay: me.col * 0.16 });
  }
  return { width: WIDTH, height, gap: ((gapX || WIDTH) / WIDTH) * 100, strands, nodes };
}
