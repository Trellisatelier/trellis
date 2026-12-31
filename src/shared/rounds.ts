import { changes, diff, MOST } from './diff.ts';
import type { Project, Version } from './types.ts';

export type History = Pick<Project, 'steps' | 'removed' | 'versions' | 'roundNotes'>;
type Snapshot = { step: string; feedback: boolean; numbers: number[] };

/** Trace the saved inputs. Stop at a feedback boundary so earlier rounds stay separate.
 * Branches can legitimately use two different versions of the same input. */
export function snapshot(p: History, id: string, n: number) {
  const rows = new Map<string, Snapshot>(), queue = [{ step: id, version: n, feedback: false }];
  for (const { step, version, feedback } of queue) {
    const key = (feedback ? 'feedback:' : 'live:') + step;
    const row = rows.get(key) ?? { step, feedback, numbers: [] as number[] };
    if (row.numbers.includes(version)) continue;
    row.numbers.push(version);
    rows.set(key, row);
    const v = p.versions[step]?.[version - 1];
    if (feedback || !v) continue;
    for (const [input, used] of Object.entries(v.from)) {
      queue.push({ step: input, version: used, feedback: !!v.feedback?.includes(input) });
    }
  }
  return rows;
}

/** A review may point directly to an earlier review, or carry the version of
 * an intermediate step that it evaluated. Look back through one boundary only. */
export function baseline(p: History, id: string, n: number) {
  if (n <= 1) return 0;
  const prior = new Set<number>();
  for (const row of snapshot(p, id, n).values()) {
    if (!row.feedback) continue;
    for (const v of row.numbers) {
      const earlier = row.step === id ? [v] : snapshot(p, row.step, v).get('live:' + id)?.numbers ?? [];
      for (const m of earlier) if (m > 0 && m < n && p.versions[id]?.[m - 1]?.n === m) prior.add(m);
    }
  }
  return prior.size === 1 ? [...prior][0]! : n - 1;
}

export function roundRows(p: History, id: string, before: number, after: number) {
  const a = snapshot(p, id, before), b = snapshot(p, id, after);
  return [...new Set([...b.keys(), ...a.keys()])].map((key) => {
    const { step, feedback } = (b.get(key) ?? a.get(key))!;
    const active = p.steps.find((s) => s.id === step);
    const name = active?.name ?? p.removed.find((s) => s.id === step)?.name ?? step;
    const left = a.get(key)?.numbers ?? [], right = b.get(key)?.numbers ?? [];
    const get = (numbers: number[]): Version | undefined => numbers.length === 1 ? p.versions[step]?.[numbers[0]! - 1] : undefined;
    return { key, step, feedback, name, left, right, first: get(left), last: get(right), active: !!active };
  });
}

/** Skip common ends before using the existing bounded line diff. Never claim a
 * long document is unchanged just because the first 3,000 lines match. */
export function textChanges(before: string, after: string) {
  const a = before.split('\n'), b = after.split('\n');
  let start = 0, end = 0;
  while (start < a.length && a[start] === b[start]) start++;
  while (start + end < Math.min(a.length, b.length) && a[a.length - end - 1] === b[b.length - end - 1]) end++;
  // Keep one surrounding line for orientation on a long page.
  if (start === a.length && start === b.length) return { lines: [], added: 0, removed: 0, cut: false };
  start = Math.max(0, start - 1); end = Math.max(0, end - 1);
  const left = a.slice(start, a.length - end), right = b.slice(start, b.length - end);
  const cut = Math.max(left.length, right.length) > MOST;
  const lines = diff(left.join('\n'), right.join('\n'));
  const added = lines.filter((l) => l.is === 'new').length, removed = lines.filter((l) => l.is === 'gone').length;
  return { lines: changes(lines), added, removed, cut };
}

/** The review can run alone. Revising also requires a direct route for the report.
 * Only offer saved documents whose changed inputs are all in the selection. */
export function roundOptions(p: History, panel: string, document: string, selected: string[]) {
  const affected = new Set([panel]), downstream = new Set([document]), available = new Set<string>();
  for (const s of p.steps) {
    if (s.needs.some((id) => affected.has(id))) affected.add(s.id);
    if (s.needs.some((id) => downstream.has(id))) downstream.add(s.id);
    if (!downstream.has(s.id) || !s.needs.some((id) => downstream.has(id) || id === panel) ||
      !p.versions[s.id]?.length || s.kind !== 'agent' || s.lock || s.runs || s.finds || s.codes || s.picks || s.reviews) continue;
    if (s.needs.every((id) => !affected.has(id) || id === panel || (available.has(id) && selected.includes(id)))) available.add(s.id);
  }
  return available;
}

export function coverage(p: History) {
  return p.steps.flatMap((panel) => {
    const report = p.versions[panel.id]?.at(-1);
    if (!panel.reviews || !report) return [];
    const subjects = report.subject ? [report.subject] : report.feedback ?? [];
    return subjects.flatMap((id) => {
      const doc = p.steps.find((s) => s.id === id), current = p.versions[id]?.at(-1)?.n, used = report.from[id];
      return doc && current && used ? [{ panel, doc, current, used, explicit: !!report.subject }] : [];
    });
  });
}
