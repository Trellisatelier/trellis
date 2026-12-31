import type { Project, Step, Version } from './types.ts';

// The runner measures the extracted JS strings, not the original binary files.
export const MAX_TOGETHER = 600_000;
export const isStructuredData = (name: string) => /\.(csv|tsv|json|jsonl|ndjson)$/i.test(name);
export const countedSize = (s: Step, file: string, length: number) =>
  (s.runs || s.codes) && isStructuredData(file) ? Math.min(length, 24_000) : length;

export function inputSize(s: Step, { steps, versions }: Pick<Project, 'steps' | 'versions'>, sizes: Record<string, number>) {
  const ids = new Map(s.needs.map((id) => [id, versions[id]?.at(-1)]));
  for (const [id, n] of Object.entries(s.feedback ?? {})) if (n) ids.set(id, versions[id]?.[n - 1]);
  const code = s.runs && steps.find((x) => x.codes && s.needs.includes(x.id));
  if (code) {
    for (const [id, n] of Object.entries(ids.get(code.id)?.from ?? {}))
      if (!ids.has(id) && steps.some((x) => x.id === id)) ids.set(id, versions[id]?.[n - 1]);
    ids.delete(code.id);
  }
  const inputs = [...ids].map(([id, v]) => {
    const file = steps.find((x) => x.id === id)?.file ?? id;
    const length = v && sizes[textKey(v)];
    return { file, size: length === undefined ? undefined : countedSize(s, file, length) };
  });
  const total = inputs.reduce((sum, i) => sum + (i.size ?? 0), 0);
  const pending = inputs.filter((i) => i.size === undefined).length;
  const label = total.toLocaleString('en-US') + ' / ' + MAX_TOGETHER.toLocaleString('en-US') + ' characters' +
    (pending ? ' · size pending for ' + pending : '');
  const problem = total > MAX_TOGETHER ? s.name + ' exceeds the input limit (' + label + '). Choose fewer files or shorter excerpts.' : '';
  return { inputs, total, label, problem };
}

export const textKey = (v: Version) => v.text ?? v.sha;
