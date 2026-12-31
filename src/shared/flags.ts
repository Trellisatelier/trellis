import type { Evidence, FlagCounts, Mark } from './types.ts';

export type FlagItem = {
  key: string; block: number; words: string; unit: 'sentence' | 'number' | 'quote';
  says: string; priority: 'conflict' | 'unsupported' | 'assumption'; occurrences: number;
};

function classify(m: Mark): Pick<FlagItem, 'unit' | 'priority'> {
  const unit = m.says === 'Nothing in its files supports this' ? 'sentence'
    : m.says.startsWith('These words were not found') ? 'quote' : 'number';
  if (unit === 'quote' || /^Check the (arithmetic|sign or unit)| is said of |did not agree/.test(m.says))
    return { unit, priority: 'conflict' };
  return { unit, priority: m.reviewAs ? 'assumption' : 'unsupported' };
}
// Separate the evidence details for distinct source passages in the same paragraph.
export const markKey = (block: number, m: Mark) => JSON.stringify([block, m.kind, m.says, m.scope, m.chain]);
const rank = { conflict: 0, unsupported: 1, assumption: 2 };

/** Count a repeated value once per option. Keep the most consequential
 * occurrence as its navigation target. All occurrences remain underlined. */
export function collectFlags(got: Evidence | null): { items: FlagItem[]; counts: FlagCounts } {
  const unique = new Map<string, FlagItem>();
  const counts = { sentences: 0, numbers: 0, quotes: 0, total: 0 };
  got?.blocks.forEach((b, block) => {
    for (const m of b.marks) {
      if (m.kind !== 'unverified') continue;
      const { unit, priority } = classify(m);
      const key = JSON.stringify([b.option, unit, m.words || m.says, m.scope]);
      const prior = unique.get(key);
      const occurrences = (prior?.occurrences ?? 0) + (m.occurrences?.length || 1);
      if (!prior) {
        counts.total++;
        if (unit === 'number') counts.numbers++;
        else if (unit === 'quote') counts.quotes++;
        else counts.sentences++;
      } else if (rank[prior.priority] <= rank[priority]) {
        prior.occurrences = occurrences;
        continue;
      }
      unique.set(key, { key: markKey(block, m), block, words: m.words, unit, says: m.says, priority, occurrences });
    }
  });
  const items = [...unique.values()].sort((a, b) => rank[a.priority] - rank[b.priority] || a.block - b.block);
  const conflicts = items.filter((item) => item.priority === 'conflict').length;
  const assumptions = items.filter((item) => item.priority === 'assumption').length;
  return { items, counts: { ...counts, ...(conflicts ? { conflicts } : {}), ...(assumptions ? { assumptions } : {}) } };
}

/** Count of flags that represent real conflicts or unsupported claims (excluding explicit planning assumptions/allocations). */
export const actionableFlagCount = (f?: FlagCounts): number => (f ? Math.max(0, f.total - (f.assumptions ?? 0)) : 0);
