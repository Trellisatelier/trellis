// What every paragraph of a document rests on. A program follows each number and each quote back to where it began.
import { judgeOf } from '../shared/who.ts';
import { RAN, RECOMPUTED, verdict } from '../shared/plan.ts';
import { isSlideDeck, isTex, origin, type Evidence, type FlagCounts, type Mark, type Step, type Version } from '../shared/types.ts';
import { deckToMarkdown, parseSlideDeck } from '../shared/slides.ts';
import { facts } from '../shared/choice.ts';
import type { Results } from './analysis.ts';
import { entries, expand, finder, fits, numbersIn, quotesIn, same, stripNonClaims, written, type Num, type Quote, type Source } from './checks.ts';
import { readableTex, texQuotes } from './latex.ts';
import type { Store } from './project.ts';
import { given } from './run.ts';

type Made = Pick<Version, 'from' | 'results'> & { which: number | 'draft' };
type Trail = Pick<Mark, 'kind' | 'says' | 'chain'>;
const RANK = { computed: 0, sourced: 1, reviewed: 2, judged: 3, unverified: 4 }, table = (s: Source) => /\.(csv|tsv)$/i.test(s.file);

/** The paragraphs of a document. Code between fences and LaTeX tabular environments stay together, and so does an indented part of a list. */
function paragraphs(text: string, tex = false): string[] {
  const out: string[] = []; let fence = false, open = false, tabDepth = 0;
  for (const line of text.split('\n')) {
    const mark = !tex && /^\s*(```|~~~)/.test(line);
    const tabOpen = tex ? (line.match(/\\begin\{(?:tabular\*?|tabularx|tabulary|longtable|array)\}/g)?.length ?? 0) : 0;
    const tabClose = tex ? (line.match(/\\end\{(?:tabular\*?|tabularx|tabulary|longtable|array)\}/g)?.length ?? 0) : 0;
    const startsTexBlock = tex && tabDepth === 0 && /^\s*(?:\\(?:sub)*(?:section|paragraph)\*?\{|\\begin\{(?:frame|table|tabular\*?|tabularx|tabulary|longtable)\})/.test(line);
    if (!line.trim() && !fence && tabDepth === 0) { open = false; continue; }
    if (startsTexBlock) { out.push(line); open = !/^\s*\\(?:sub)*(?:section|paragraph)\*?\{/.test(line); }
    else if (open || tabDepth > 0 || (out.length && /^\s{2,}\S/.test(line) && !fence)) out[out.length - 1] += `${open || tabDepth > 0 ? '' : '\n'}\n${line}`;
    else out.push(line);
    tabDepth = Math.max(0, tabDepth + tabOpen - tabClose);
    if (!startsTexBlock) open = tabDepth > 0 || !/^#{1,6}\s/.test(line) || fence;
    if (mark) fence = !fence;
  }
  return out;
}
/** A LaTeX paragraph as a reader sees it, with formatting commands stripped and tables rendered as clean Markdown tables. */
const readable = (tex: string) => readableTex(tex);

export function evidence(store: Store, id: string, which: number | 'draft'): Evidence | null {
  const s = store.step(id); if (s.kind !== 'agent' || s.finds || s.codes) return null;
  const a = store.project.attempts[id], v = which === 'draft' ? undefined : store.versions(id)[which - 1], made: Made = { from: (v ?? a!).from, results: (v ?? a!).results, which }, text = which === 'draft' ? store.draft(id) : store.read(id, which), unsupported = (v ?? a!).unsupported, judge = made.results.find((r) => r.by !== 'program'), reader = judge ? judgeOf(judge) : 'the checker';
  const all = store.project.steps, name = (n: string) => all.find((x) => x.id === n)?.name ?? store.project.removed.find((x) => x.id === n)?.name ?? n;
  const modelNames = [...new Set([
    ...all.flatMap((x) => [x.worker?.name, x.checker?.name, x.third?.name, ...(x.reviewers ?? []).map((r) => r.name)]),
    ...Object.values(store.project.attempts).flatMap((x) => [x.worker.name, ...(x.replies ?? []).map((r) => r.choice.name)]),
    ...Object.values(store.project.versions).flat().map((x) => x.model),
    ...Object.values(store.project.tries ?? {}).flat().map((x) => x.model),
  ].filter((x): x is string => !!x && /\d/.test(x) && /\p{L}/u.test(x)))].sort((a, b) => b.length - a.length);
  const known = new Map<string, Num[]>(), nums = (key: string, t: string) => known.get(key) ?? known.set(key, numbersIn(t, true)).get(key)!;
  const sourcesOf = new Map<string, Source[]>(), sources = (x: Step, m: Made) => { const k = `${x.id} ${m.which}`; return sourcesOf.get(k) ?? sourcesOf.set(k, given(store, { ...x, needs: Object.keys(m.from).filter((id) => all.some((s) => s.id === id)) }, m.from)).get(k)!; };

  // A loop can revisit a step at a different version. Cache each trail separately.
  const trails = new Map<string, Trail>();
  /** Follows one number back, through every step it passed. */
  function follow(x: Step, m: Made, n: Num): Trail {
    const key = `${x.id} ${m.which} ${n.text}`, known = trails.get(key);
    if (known) return known;
    // A damaged imported history must not recurse forever.
    trails.set(key, { kind: 'unverified', says: 'The input history points back to this version.', chain: [] });
    const trail = trace(x, m, n);
    trails.set(key, trail);
    return trail;
  }
  function trace(x: Step, m: Made, n: Num): Trail {
    const found: Trail[] = [], from = sources(x, m);
    if (x.runs) {
      const r = JSON.parse(store.made(x.id, m.which)['results.json']?.toString('utf8') ?? '{"values":[]}') as Results, hit = r.values.find((y) => fits(n, y.value)), twice = m.results.some((y) => y.check === RECOMPUTED && verdict(y) === 'passed');
      if (hit && r.on) return { kind: twice ? 'computed' : 'reviewed', says: `Calculated by the program of ${x.name} on your own hardware${twice ? ', and a second time here' : '. Nobody calculated it a second time'}`, chain: [{ step: x.id, says: `${x.name}: ${hit.name}, ${hit.meaning}` }] };
      // nobody was asked for a second program: the number is what the program gives, each time it runs
      if (hit && !m.results.some((y) => y.check === RECOMPUTED)) { const same = m.results.some((y) => y.check === RAN && y.pass); return { kind: same ? 'computed' : 'unverified', says: same ? `Calculated by the program of ${x.name}, which gave the same number twice. No second program was written` : `Calculated in ${x.name}, but its two runs did not agree`, chain: [{ step: x.id, says: `${x.name}: ${hit.name}, ${hit.meaning}` }] }; }
      if (hit) return { kind: twice ? 'computed' : 'unverified', says: twice ? `Calculated twice in ${x.name}` : `Calculated in ${x.name}, but the second program did not agree`, chain: [{ step: x.id, says: `${x.name}: ${hit.name}, ${hit.meaning}` }] };
    }
    for (const src of from) {
      const y = all.find((z) => z.file === src.file)!, ver = store.versions(y.id)[m.from[y.id]! - 1]!, at = `${y.id} ${ver.n}`;
      const inValues = src.values?.some((q) => fits(n, q.value)), inText = nums(at, src.text).some((q) => q.n === n.n); if (!inValues && !inText) continue;
      if (y.kind === 'agent' && !y.finds && !y.link) { const t = follow(y, { from: ver.from, results: ver.results, which: ver.n }, n); found.push({ ...t, chain: t.chain[0]?.step === y.id ? t.chain : [{ step: y.id, says: `${y.name}, version ${ver.n}` }, ...t.chain] }); continue; }
      const one = src.list ? entries([src]).find((e) => numbersIn(e.text, true).some((q) => q.n === n.n)) : undefined;
      if (ver.decided && y.kind === 'you') { found.push({ kind: 'unverified', says: `${ver.decided.name} assumed this. You did not provide it`, chain: [{ step: y.id, says: y.file }] }); continue; }
      found.push({ kind: 'sourced', says: one ? `In ${one.file}` : table(src) ? `The same number is in the table ${src.file}` : `In ${src.file}`, chain: [{ step: y.id, says: y.link ? `${y.file}, from ${origin(y)}` : one ? `${one.entry!.title}, looked up in ${y.name}` : `${y.file}, which you provided` }] });
    }
    const gone = Object.keys(m.from).filter((k) => !all.some((z) => z.id === k)).map(name);
    return found.sort((p, q) => RANK[p.kind] - RANK[q.kind])[0] ?? { kind: 'unverified', says: x.id === id ? 'In none of its files. The agent may have worked it out itself' : `${x.name} is the first to state it, and none of its files contains it`, chain: gone.length ? [{ step: '', says: `It may come from ${gone.join(' or ')}, no longer in the project` }] : [] };
  }

  const tex = isTex(s.file), deck = isSlideDeck(s.file), exact = entries(sources(s, made)), quotes: Quote[] = tex ? texQuotes(text, exact) : [], open = new Map<Source, ReturnType<typeof finder>>();
  const quoted = (q: Quote): Mark => {
    const src = q.file && exact.find((e) => e.file.toLowerCase() === q.file!.toLowerCase()), find = src && (open.get(src) ?? open.set(src, finder(src)).get(src)!), at = find ? find(q.words, q.page) : undefined, y = src && all.find((x) => src.file === x.file || src.file.startsWith(`${x.file}, `));
    const taken = y && y.kind === 'you' && store.versions(y.id)[(made.from[y.id] ?? 0) - 1]?.decided; if (y && taken && at !== undefined) return { kind: 'unverified', words: q.words, says: `${taken.name} assumed this. You did not provide it`, chain: [{ step: y.id, says: y.file }] };
    return at === undefined ? { kind: 'unverified', words: q.words, says: `These words were not found in ${q.file ?? q.name}`, chain: [] } : { kind: 'sourced', words: q.words, says: `Word for word in ${(src as Source).file}${at ? `, page ${at}` : ''}`, chain: y ? [{ step: y.id, says: (src as Source).entry?.title ?? (y.kind === 'you' ? `${y.file}, ${y.link ? `from ${origin(y)}` : 'which you provided'}` : `${y.name}, version ${made.from[y.id]}`) }] : [] };
  };
  const parsedDeck = deck ? parseSlideDeck(text) : null;
  const body = tex ? expand(text).replace(/^[\s\S]*?\\begin\{document\}/, '').replace(/\\begin\{thebibliography\}[\s\S]*|\\end\{document\}[\s\S]*/, '') : parsedDeck ? deckToMarkdown(parsedDeck) : text;
  const claims = s.picks ? facts(body) : body, blocks = paragraphs(claims, tex).flatMap((raw) => {
    const shown = tex ? readable(raw) : raw; if (!shown) return [];
    const rawTrimmed = raw.trim();
    const verbatimRaw = tex && rawTrimmed && text.includes(rawTrimmed) ? rawTrimmed : undefined;
    if ((!tex && /^#{1,6}\s|^\s*(```|~~~)/.test(raw)) || (tex && /^###\s+[^\n]+$/.test(shown))) return [{ text: shown, ...(verbatimRaw ? { raw: verbatimRaw } : {}), marks: [] }];
    const words = same(shown), mine = tex ? quotes.filter((q) => words.includes(same(q.words))) : quotesIn(raw), marks: Mark[] = mine.map(quoted);
    let rest = tex ? written(raw) : raw; if (!tex) for (const q of mine) rest = rest.replace(q.words, ' ');
    if (s.picks) rest = rest.replace(/^- Proposed by: .*$/gm, ' ');
    rest = stripNonClaims(rest.replace(/\[[^\]\n]*\.(?:pdf|png|jpe?g|md|csv|tsv|txt|tex)[^\]\n]*\]|\]\([^)\n]*\)/gi, ' '), modelNames);
    const sums = [...rest.normalize('NFKC').replace(/[\u2010-\u2015\u2212]/g, '-').matchAll(/(\d[\d,]*(?:\.\d+)?)\s*%?\s*(\$?\\times\$?|[-+×*/÷])\s*(\d[\d,]*(?:\.\d+)?)\s*%?\s*=\s*(-?\d[\d,]*(?:\.\d+)?)/g)].flatMap((m) => { const [x, y, z] = [m[1], m[3], m[4]].map((t) => Number(t!.replace(/,/g, ''))) as [number, number, number], real = m[2] === '-' ? x - y : m[2] === '+' ? x + y : /[/÷]/.test(m[2]!) ? x / y : x * y, places = m[4]!.split('.')[1]?.length ?? 0; return Math.abs(real - z) <= 0.5 * 10 ** -places + 1e-9 ? [{ is: Math.abs(z), as: m[0].trim() }] : []; });
    for (const n of new Map(numbersIn(rest).map((x) => [x.text, x])).values()) { const t = follow(s, made, n), sum = t.kind === 'unverified' && sums.find((q) => q.is === n.n); marks.push({ words: n.text, ...(sum ? { kind: 'computed' as const, says: `A program repeated the sum ${sum.as}`, chain: [] } : t) }); }
    for (const u of unsupported ?? []) if (words.includes(same(tex ? readable(u) : u))) marks.push({ kind: 'unverified', words: tex ? readable(u) : u, says: 'Nothing in its files supports this', chain: [] });
    if (v?.by === 'you') marks.push({ kind: 'judged', words: '', says: 'You edited this version yourself', chain: [] });
    else if (!marks.length && unsupported && /\p{L}{3}/u.test(raw.replace(/!\[[^\]]*\]\([^)]*\)/g, ''))) marks.push({ kind: 'reviewed', words: '', says: `${reader} read it and found nothing without support`, chain: [] });
    return [{ text: shown, ...(verbatimRaw ? { raw: verbatimRaw } : {}), marks }];
  });

  if (claims !== body) for (const raw of paragraphs(body.slice(claims.trimEnd().length))) { const who = /^- (.*?): ([A-I])\. /.exec(raw); blocks.push({ text: raw, marks: who ? [{ kind: 'judged', words: '', says: `This is what ${who[1]} would choose. A preference needs no source`, chain: [] }] : [] }); }

  /** Everything it was made from, and what was let through there. */
  const behind: Evidence['behind'] = [], seen = new Set<string>(), walk = (from: Record<string, number>) => { for (const [n, k] of Object.entries(from)) { const x = store.versions(n)[k - 1]; if (!x || seen.has(`${n} ${k}`)) continue; seen.add(`${n} ${k}`); behind.push(...passed(n, x)); walk(x.from); } };
  const passed = (n: string, x: Pick<Version, 'override' | 'results' | 'unsupported' | 'by' | 'from'>) => [
    ...(x.override ? [{ step: n, says: `${name(n)} was accepted although this did not pass: ${x.results.filter((r) => !r.pass).map((r) => r.check).join('; ')}. Your reason: ${x.override}` }] : []),
    ...(x.unsupported?.length ? [{ step: n, says: `${name(n)} has ${x.unsupported.length} ${x.unsupported.length === 1 ? 'sentence' : 'sentences'} without a source` }] : []),
    ...(x.by === 'you' && Object.keys(x.from).length ? [{ step: n, says: `You edited ${name(n)} yourself${x.results.length ? '' : '. Its checks were not repeated'}` }] : [])];
  if (v) behind.push(...passed(id, { ...v, unsupported: undefined })); walk(made.from);
  return { blocks, behind, ...(unsupported ? { reader } : {}) };
}

/** Counts unique unverified claims in an Evidence result, broken down by sentences, numbers, and quotes. */
export function flagCounts(ev: Evidence | null): FlagCounts {
  if (!ev) return { sentences: 0, numbers: 0, quotes: 0, total: 0 };
  const seen = new Set<string>(); let sentences = 0, numbers = 0, quotes = 0;
  for (const b of ev.blocks) for (const m of b.marks) {
    if (m.kind !== 'unverified' || seen.has(m.words)) continue;
    seen.add(m.words);
    if (m.says === 'Nothing in its files supports this') sentences++;
    else if (m.says.startsWith('These words were not found')) quotes++;
    else numbers++;
  }
  return { sentences, numbers, quotes, total: sentences + numbers + quotes };
}
