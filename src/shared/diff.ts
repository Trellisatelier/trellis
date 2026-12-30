// What is different between two texts, line by line. Used to show an earlier try beside what took its place.
export type Line = { is: 'same' | 'gone' | 'new'; text: string };
// ponytail: compares every line with every line, so very long texts are cut; a linear-space diff if that is ever felt
export const MOST = 3000;
export function diff(before: string, after: string): Line[] {
  const a = before.split('\n').slice(0, MOST), b = after.split('\n').slice(0, MOST), n = a.length, m = b.length, t = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1)), out: Line[] = [];
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i]![j] = a[i] === b[j] ? t[i + 1]![j + 1]! + 1 : Math.max(t[i + 1]![j]!, t[i]![j + 1]!);
  let i = 0, j = 0;
  while (i < n || j < m) if (i < n && j < m && a[i] === b[j]) { out.push({ is: 'same', text: a[i]! }); i++; j++; } else if (i < n && (j === m || t[i + 1]![j]! >= t[i]![j + 1]!)) out.push({ is: 'gone', text: a[i++]! }); else out.push({ is: 'new', text: b[j++]! });
  return out;
}
/** Only the changes, with a line around each. A gap says that something in between is the same. */
export function changes(lines: Line[]): (Line | null)[] {
  const near = lines.map((_, i) => lines.slice(Math.max(0, i - 1), i + 2).some((l) => l.is !== 'same')); let gap = false;
  return lines.flatMap((l, i): (Line | null)[] => { if (near[i]) { gap = false; return [l]; } if (gap) return []; gap = true; return [null]; });
}
