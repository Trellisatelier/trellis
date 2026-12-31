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

/** What was asked for, point by point. A request that is a list already has its points: their sentences stay together. */
export const revisionPoints = (request: string) => {
  const listed = request.split(/\n+(?=\s*(?:[-*•]|\d+[.)])\s)|(?:^|\s)(?=\d+[.)]\s+\p{L})/u).map((p) => p.trim()).filter(Boolean), list = listed.filter((p) => /^(?:[-*•]|\d+[.)])\s/.test(p)).length >= 3;
  return (list ? listed.map((p) => p.replace(/^(?:[-*•]|\d+[.)])\s+/, '')) : request.split(/\n+|;\s*|(?<=[.!?])\s+(?=[A-Z])|(?:^|\s)\d+[.)]\s+/)).map((p) => p.trim()).filter((p) => p && !/^[^.!?]{0,80}:$/.test(p));
};

// Highlight changed passages only. A shared word is weak evidence unless
// accompanied by a figure. An explicitly quoted phrase is a direct match.
export function possibleReturns(requests: string[], text: string, before = '') {
  const old = new Set(before.split('\n').map((line) => line.trim()));
  const cues = requests.flatMap(revisionPoints).filter((point) =>
    /\b(?:remove|drop|omit|avoid|exclude|delete|do not|don't|never|without)\b/i.test(point)
  ).map((point) => {
    const quote = /[“"](.+?)[”"]/.exec(point)?.[1]?.toLowerCase();
    const terms = words(point).filter((w) => !/^(?:remove|exclude|avoid|never|delete|without|stale|statistic|statistics|claim|figure|dated|outdated|about|reference|again|mention|include|using|state|please|reintroduce|should|report|number|section|draft|previous|earlier|estimate)$/.test(w));
    return { quote, terms };
  });
  function words(line: string) { return line.toLowerCase().match(/[\p{L}]{5,}|\d+(?:\.\d+)?%?/gu) ?? []; }
  if (!cues.length) return [];
  return text.split('\n').filter((line) => {
    if (old.has(line.trim())) return false;
    const tokens = new Set(words(line));
    return cues.some(({ quote, terms }) => {
      if (quote) return line.toLowerCase().includes(quote);
      if (/\b(?:no|not|never|unconfirmed|unknown|unavailable|pending|without)\b/i.test(line)) return false;
      const hits = new Set(terms.filter((w) => tokens.has(w)));
      return hits.size >= 2 || (hits.size === 1 && /\d/.test(line));
    });
  });
}
