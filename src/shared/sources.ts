// A list of sources, as one readable file. A program writes it from what it looked up itself, and reads it back.
export type Found = {
  key: string; kind: 'paper' | 'page'; title: string; authors: string[]; year: string; venue: string;
  doi: string; url: string; /** Addresses where the whole paper may be free, with spaces between. */ copies: string; cited: string;
  /** Who gave these details: a paper database, or the page itself. */ from: string;
  /** Why the agent chose it. The only words here that an AI wrote. */ why: string;
  /** The abstract, or the text of the page. */ text: string;
};

const FIELDS = [['Title', 'title'], ['Authors', 'authors'], ['Year', 'year'], ['Published in', 'venue'], ['Kind', 'kind'], ['DOI', 'doi'], ['Page', 'url'], ['Free copies', 'copies'], ['Cited by', 'cited'], ['Details from', 'from'], ['Why it was chosen', 'why']] as const;
const line = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Every line of a found text begins with >, so a page can never pretend to be another entry. */
export const compose = (head: string[], list: Found[]): string => `# Sources\n\n${head.map((h) => `- ${line(h)}\n`).join('')}${list.map((f) => `\n## ${f.key}\n\n${FIELDS.map(([label, k]) => [label, line(k === 'authors' ? f.authors.join('; ') : f[k])]).filter(([, v]) => v).map(([l, v]) => `- ${l}: ${v}\n`).join('')}\n${f.text.split(/\n+/).map(line).filter(Boolean).map((t) => `> ${t}\n`).join('>\n') || '> (Only the details above are known. The text was not available.)\n'}`).join('')}`;

export function parse(text: string): { head: string[]; list: Found[] } {
  const [top = '', ...parts] = text.split(/^## /m), points = (s: string) => [...s.matchAll(/^- (.*)$/gm)].map((m) => m[1]!);
  return { head: points(top), list: parts.map((p) => {
    const f: Found = { key: p.split('\n')[0]!.trim(), kind: 'paper', title: '', authors: [], year: '', venue: '', doi: '', url: '', copies: '', cited: '', from: '', why: '', text: [...p.matchAll(/^> ?(.*)$/gm)].map((m) => m[1]!).filter(Boolean).join('\n') };
    for (const x of points(p)) { const at = FIELDS.find(([l]) => x.startsWith(`${l}: `)), v = at && x.slice(at[0].length + 2); if (!at || !v) continue; if (at[1] === 'authors') f.authors = v.split('; '); else if (at[1] === 'kind') f.kind = v === 'page' ? 'page' : 'paper'; else f[at[1]] = v; }
    return f;
  }) };
}
/** Only the sources the person kept. */
export const keepOnly = (text: string, keys: string[], by = 'You') => { const { head, list } = parse(text); const kept = list.filter((f) => keys.includes(f.key)); return compose(kept.length < list.length ? [...head, `${by} kept ${kept.length} of ${list.length}.`] : head, kept); };
/** The same paper in two lists has the same one. */
export const paperId = (f: Found) => f.doi || f.url || f.title;
/** muller2020 becomes Muller 2020. */
export const paperName = (key: string) => key.replace(/^([a-z]+)(?=\d)/, '$1 ').replace(/^./, (c) => c.toUpperCase());
