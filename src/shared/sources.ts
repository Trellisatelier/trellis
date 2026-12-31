// A list of sources, as one readable file. A program writes it from what it looked up itself, and reads it back.
export type Found = {
  originalId?: string; originalYear?: string; volume?: string; issue?: string; /** Pages, or the number of the article. */ pages?: string;
  key: string; kind: 'paper' | 'page'; title: string; authors: string[]; year: string; venue: string;
  doi: string; url: string; /** Addresses where the whole paper may be free, with spaces between. */ copies: string; cited: string;
  /** Who gave these details: a paper database, or the page itself. */ from: string;
  /** Why the agent chose it. The only words here that an AI wrote. */ why: string;
  /** The abstract, or the text of the page. */ text: string;
};

const FIELDS = [['Title', 'title'], ['Authors', 'authors'], ['Year', 'year'], ['Year as retrieved', 'originalYear'], ['Original record', 'originalId'], ['Published in', 'venue'], ['Volume', 'volume'], ['Issue', 'issue'], ['Pages', 'pages'], ['Kind', 'kind'], ['DOI', 'doi'], ['Page', 'url'], ['Free copies', 'copies'], ['Cited by', 'cited'], ['Details from', 'from'], ['Why it was chosen', 'why']] as const;
const line = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Every line of a found text begins with >, so a page can never pretend to be another entry. */
export const compose = (head: string[], list: Found[]): string => `# Sources\n\n${head.map((h) => `- ${line(h)}\n`).join('')}${list.map((f) => `\n## ${f.key}\n\n${FIELDS.map(([label, k]) => [label, line(k === 'authors' ? f.authors.join('; ') : f[k] ?? '')]).filter(([, v]) => v).map(([l, v]) => `- ${l}: ${v}\n`).join('')}\n${f.text.split(/\n+/).map(line).filter(Boolean).map((t) => `> ${t}\n`).join('>\n') || '> (Only the details above are known. The text was not available.)\n'}`).join('')}`;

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
/** Lists from before kept no volume, issue and pages, and no more than twelve authors. Preprints have none, and a citation that you corrected stays yours. */
export const incomplete = (f: Found) => f.kind === 'paper' && !!f.doi && !f.originalId && !/^10\.48550\//.test(f.doi) && ((!f.volume && !f.pages) || f.authors.length === 12);
/** The same paper in two lists has the same one. */
export const paperId = (f: Found) => f.originalId || f.doi || f.url || f.title;
/** muller2020 becomes Muller 2020. */
export const paperName = (key: string) => key.replace(/^([a-z]+)(?=\d)/, '$1 ').replace(/^./, (c) => c.toUpperCase());

/** Possible mismatches are prompts for a person to inspect the cover, not silent corrections. */
export function coverWarnings(f: Found, text: string): string[] {
  const page = text.replace(/^\[page 1\]\s*/, '').split(/\[page 2\]|\f/)[0]!.slice(0, 1800);
  const dates = [...new Set(page.match(/\b(?:19|20)\d\d\b/g) ?? [])];
  const warnings: string[] = [];
  if (f.year && dates.length && !dates.includes(f.year)) warnings.push('The cover mentions ' + dates.join(', ') + '. The catalog lists ' + f.year + '. Check the publication year.');
  const doi = page.match(/\b10\.\d{4,9}\/[-._;()/:a-z0-9]+/i)?.[0].replace(/\.$/, '');
  if (doi && f.doi && doi.toLowerCase() !== f.doi.toLowerCase()) warnings.push('The cover shows a different DOI. Check ' + doi + '.');
  const normal = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (/[\p{Ll}]{4,}(?:with|and|for|from|the)\b/u.test(f.title) || (page.length > 90 && !normal(page).includes(normal(f.title)))) warnings.push('Check the title and word spacing against the first page.');
  return warnings;
}

export function paperLabel(f: Found) {
  const suffix = f.originalYear && f.year ? f.key.replace(/(\d{4})([a-z]?)$/, f.year + '$2') : f.key;
  return paperName(suffix);
}

export const hasTitle = (f: Found) => !!f.title.trim() && !/^https?:\/\//i.test(f.title.trim());
// Offer a dated byline for review without changing the retrieved record. A
// trailing digit can be an affiliation marker in text extracted from a page.
export function bylineHint(f: Found) {
  if (f.kind !== 'page' || f.authors.length) return;
  const lines = f.text.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 12);
  const title = lines.findIndex((l) => l.toLowerCase() === f.title.trim().toLowerCase());
  const i = lines.findIndex((l) => /^by\s+\p{L}/iu.test(l));
  const at = i >= 0 ? i : title >= 0 ? title + 1 : -1;
  const name = lines[at]?.replace(/^by\s+/i, '').replace(/(?<=\p{L})[\d¹²³]+$/u, '');
  if (!name || !/^[\p{L}.'’\-]+(?:\s+[\p{L}.'’\-]+){1,5}$/u.test(name)) return;
  const date = lines[at + 1] ?? '';
  const year = /^(?:(?:\d{1,2}\s+)?(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(?:\d{1,2}(?:st|nd|rd|th)?,?\s+)?)((?:19|20)\d{2})$/i.exec(date)?.[1];
  if (i >= 0 || year) return { name, year: year ?? '' };
}

export function accessSummary(f: Found, saved: boolean) {
  const placeholder = /^\s*(?:loading[.… ]*|please enable javascript.*|just a moment[.… ]*)$/i.test(f.text);
  if (placeholder && !saved) return 'Placeholder only · Open the source to check the claim';
  const content = !placeholder && !!f.text.trim() && !f.text.startsWith('(Only the details above');
  return [hasTitle(f) ? 'Title retrieved' : 'Title unverified', f.kind === 'paper' ?
    content ? 'Abstract available' : 'No abstract' : content ? 'Page text saved' : 'No page text',
    saved ? 'Full copy saved' : f.copies ? 'Copy link only' : 'No full copy'].join(' · ');
}

export function sourceKind(f: Found) {
  if (f.kind === 'paper') return /arxiv|preprint/i.test(f.venue) ? 'Preprint' : 'Paper';
  try {
    const host = new URL(f.url).hostname;
    if (/^(?:pmc|pubmed)\.ncbi\.nlm\.nih\.gov$/i.test(host)) return 'Article record';
    return /\.gov(?:\.[a-z]{2})?$/i.test(host) ? 'Government page' : /(?:^|\.)(?:nature\.com|springer\.com|sciencedirect\.com|wiley\.com|tandfonline\.com)$/i.test(host) ? 'Publisher page' : 'Web page';
  } catch { return 'Web page'; }
}
