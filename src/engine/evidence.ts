// What every paragraph of a document rests on. A program follows each number and each quote back to where it began.
import { collectFlags } from '../shared/flags.ts';
import { judgeOf } from '../shared/who.ts';
import { RAN, RECOMPUTED, verdict } from '../shared/plan.ts';
import { isSlideDeck, isTex, origin, type Evidence, type FlagCounts, type Mark, type Step, type Version } from '../shared/types.ts';
import { deckToMarkdown, parseSlideDeck } from '../shared/slides.ts';
import { budgetShare, calculations, changeInTable, comparable, holds, inOwnCell, inputQuantities, inTable, isClaimNumber, normalizeNumbers, percentBase, quantity } from './quantities.ts';
import { parseDelimited } from './profile.ts';
import { readChoice, facts } from '../shared/choice.ts';
import type { Results } from './analysis.ts';
import { entries, expand, finder, fits, mismatch, numbersIn, quotesIn, same, stripNonClaims, written, type Num, type Quote, type Source } from './checks.ts';
import { diagramLabels, readableTex, texQuotes } from './latex.ts';
import { rulesOf, type Store } from './project.ts';
import { given } from './run.ts';

/** The document says that its own quantities are proposals. */
const PLANNED = /\b(?:quantities|figures|numbers|values) are (?:proposed|planning assumptions)\b/i;
const ESTIMATES = /\b\p{Lu}[\p{L}.]+\s+(?:estimates|expects|anticipates|projects)\b[^.!?\n]*$/u;
type Made = Pick<Version, 'from' | 'results'> & { which: number | 'draft' };
type Trail = Pick<Mark, 'kind' | 'says' | 'chain' | 'reviewAs'>;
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
  const known = new Map<string, ReturnType<typeof inputQuantities>>();
  function quantities(key: string, text: string) {
    if (!known.has(key)) known.set(key, inputQuantities(text));
    return known.get(key)!;
  }
  const tables = new Map<string, string[][]>(), rowsOf = (key: string, src: Source) => tables.get(key) ?? tables.set(key, [...parseDelimited(src.text.replace(/^\uFEFF/, ''), /\.tsv$/i.test(src.file) ? '\t' : ',')]).get(key)!;
  const sourcesOf = new Map<string, Source[]>(), sources = (x: Step, m: Made) => { const k = `${x.id} ${m.which}`; return sourcesOf.get(k) ?? sourcesOf.set(k, given(store, { ...x, needs: Object.keys(m.from).filter((id) => all.some((s) => s.id === id)) }, m.from)).get(k)!; };

  /** What the person asked for in changes of this step. What an AI asked for in their place, and words that they only quote, do not count. */
  function requests(x: Step, m: Made): string {
    const byAi = new Set((store.project.decisions ?? []).map((d) => d.what)), a = m.which === 'draft' ? store.project.attempts[x.id] : undefined;
    return [...store.versions(x.id).slice(0, m.which === 'draft' ? undefined : m.which), ...(a ? [a] : [])].flatMap((v) => [...(v.wishes ?? []), ...(v.carry ?? [])]).filter((w) => !byAi.has(w) && !w.startsWith('[Decision] ')).map((w) => w.replace(/“[^”]*”|"[^"]*"/g, ' ')).join('\n\n');
  }
  // A loop can revisit a step at a different version. Cache each trail separately.
  const trails = new Map<string, Trail>();
  /** Follows one number back, through every step it passed. */
  function follow(x: Step, m: Made, n: Num, ctx: ReturnType<typeof quantity>): Trail {
    const key = `${x.id} ${m.which} ${n.text}` + JSON.stringify(ctx), known = trails.get(key);
    if (known) return known;
    // A damaged imported history must not recurse forever.
    trails.set(key, { kind: 'unverified', says: 'The input history points back to this version.', chain: [] });
    const trail = trace(x, m, n, ctx);
    trails.set(key, trail);
    return trail;
  }
  function trace(x: Step, m: Made, n: Num, ctx: ReturnType<typeof quantity>): Trail {
    const found: Trail[] = [], from = sources(x, m);
    let sameValue = false;
    const nearby: Trail['chain'] = [];
    if (x.runs && !ctx.identifier) {
      const r = JSON.parse(store.made(x.id, m.which)['results.json']?.toString('utf8') ?? '{"values":[]}') as Results, hit = r.values.find((y) => fits(ctx, y)), twice = m.results.some((y) => y.check === RECOMPUTED && verdict(y) === 'passed');
      const conflict = !hit && mismatch(ctx, r.values);
      if (conflict) return { kind: 'unverified', says: conflict, chain: [{ step: x.id, says: x.name }] };
      if (hit && r.on) return { kind: twice ? 'computed' : 'reviewed', says: `Calculated by the program of ${x.name} on your own hardware${twice ? ', and a second time here' : '. Nobody calculated it a second time'}`, chain: [{ step: x.id, says: `${x.name}: ${hit.name}, ${hit.meaning}` }] };
      // nobody was asked for a second program: the number is what the program gives, each time it runs
      if (hit && !m.results.some((y) => y.check === RECOMPUTED)) { const same = m.results.some((y) => y.check === RAN && y.pass); return { kind: same ? 'computed' : 'unverified', says: same ? `Calculated by the program of ${x.name}, which gave the same number twice. No second program was written` : `Calculated in ${x.name}, but its two runs did not agree`, chain: [{ step: x.id, says: `${x.name}: ${hit.name}, ${hit.meaning}` }] }; }
      if (hit) return { kind: twice ? 'computed' : 'unverified', says: twice ? `Calculated twice in ${x.name}` : `Calculated in ${x.name}, but the second program did not agree`, chain: [{ step: x.id, says: `${x.name}: ${hit.name}, ${hit.meaning}` }] };
    }
    for (const src of from) {
      const y = all.find((z) => z.file === src.file)!, ver = store.versions(y.id)[m.from[y.id]! - 1]!, at = `${y.id} ${ver.n}`;
      const rows = table(src) ? rowsOf(at, src) : undefined, inputs = rows ? [] : quantities(at, src.text);
      if (x.picks && y.kind === 'you' && !ver.decided && !rows) {
        const share = budgetShare(ctx, inputs);
        if (share) {
          found.push({ kind: share.calculation ? 'computed' : 'sourced', says: share.calculation ?? 'Total budget in ' + src.file,
            chain: [{ step: y.id, says: src.file + ' · ' + share.source }] });
          continue;
        }
      }
      // Prefer a displayed calculation over a passing mention of its result.
      // Don't use a plan to verify an observation or a scenario to verify a price.
      if (y.kind === 'agent' && !y.finds && !y.link && !y.runs && !ctx.observation && !ctx.identifier &&
          /^(?:return|replay|hour|person-month|day|week|month|point|node|rack|sample|trial|run)$/.test(ctx.unit)) {
        const derived = inputs.find((q) => q.calculation && q.unit === ctx.unit && comparable(ctx, q));
        if (derived) {
          found.push({ kind: 'computed', says: `Arithmetic checked in ${y.name} · ${derived.calculation}`,
            chain: [{ step: y.id, says: y.name + ', version ' + ver.n }] });
          continue;
        }
      }
      const match = rows ? inTable(rows, ctx) : inputs.find((q) => !q.conflict && comparable(ctx, q)) ??
        // a later text speaks of a target in its own words, "the 0.25 mm": the value and the unit are enough to say where it was set, and it stays something to confirm
        (y.kind === 'agent' && !y.finds && !y.link && !ctx.observation && !ctx.identifier && ctx.measure && !['%', '$'].includes(ctx.unit) ? inputs.find((q) =>
          q.target && !q.conflict && !q.estimate && q.n.n === n.n && q.unit === ctx.unit && q.scale === ctx.scale &&
          q.n.percent === n.percent && q.sign === ctx.sign && q.n.below === n.below && q.entity === ctx.entity) : undefined);
      if (!match) {
        const change = rows && !ver.decided && (y.kind !== 'agent' || y.finds || y.link) ? changeInTable(rows, ctx) : undefined;
        if (change) { found.push({ kind: 'computed', says: `Arithmetic checked in ${src.file} · ${change}`, chain: [{ step: y.id, says: y.link ? `${y.file}, from ${origin(y)}` : `${y.file}, which you provided` }] }); continue; }
        const bad = inputs.find((q) => q.conflict && comparable(ctx, q));
        if (bad) found.push({ kind: 'unverified', says: `Check the arithmetic · ${bad.conflict}`, chain: [{ step: y.id, says: y.file }] });
        const candidate = inputs.find((q) => q.n.n === n.n);
        if (rows ? holds(rows, n) : candidate) sameValue = true;
        if (candidate && !ver.decided && nearby.length < 3) {
          const type = y.finds ? 'source list' : y.link ? 'linked input' : y.kind === 'you' ? 'supplied input' : 'generated text';
          nearby.push({ step: y.id, says: y.file + ' (' + type + ', v' + ver.n + ') · ' + candidate.said.trim().slice(-270) });
        }
        continue;
      }
      if (y.kind === 'agent' && !y.finds && !y.link) {
        const next = ctx.observation ? { ...match, observation: true } : match;
        const t = follow(y, { from: ver.from, results: ver.results, which: ver.n }, match.n, next);
        found.push({ ...t, chain: t.chain[0]?.step === y.id ? t.chain : [{ step: y.id, says: y.name + ', version ' + ver.n }, ...t.chain] });
        continue;
      }
      const one = src.list ? entries([src]).find((e) => quantities(at + '/' + e.file, e.text).some((q) => !q.conflict && comparable(ctx, q))) : undefined;
      if (ver.decided && y.kind === 'you') { found.push({ kind: 'unverified', says: `${ver.decided.name} assumed this. You did not provide it`, chain: [{ step: y.id, says: y.file }] }); continue; }
      found.push({ kind: 'sourced', says: one ? `In ${one.file}` : table(src) ? `The same number is in the table ${src.file}` : `In ${src.file}`, chain: [{ step: y.id, says: y.link ? `${y.file}, from ${origin(y)}` : one ? `${one.entry!.title}, looked up in ${y.name}` : `${y.file}, which you provided` }] });
    }
    const gone = Object.keys(m.from).filter((k) => !all.some((z) => z.id === k)).map(name);
    const says = sameValue ? 'The same number appears in the inputs, but Trellis could not match its context or units.' :
      x.id === id ? 'Trellis could not trace this number to an input or repeat a calculation for it.' : 'Trellis traced this number to ' + x.name + ' but could not verify it there.';
    const best = found.sort((p, q) => RANK[p.kind] - RANK[q.kind] || Number(!!q.reviewAs) - Number(!!p.reviewAs))[0];
    if (!ctx.observation && !ctx.identifier && (!best || (best.kind === 'unverified' && !/^Check the/.test(best.says))) && inputQuantities(requests(x, m)).some((q) => !q.conflict && comparable(ctx, q))) return { kind: 'sourced', says: `You asked for this in a change to ${x.name}`, chain: [{ step: x.id, says: x.name }] };
    if (ctx.target && !ctx.observation && (!best || (best.kind === 'unverified' && !/^Check the/.test(best.says) && !best.reviewAs))) return { kind: 'unverified', reviewAs: 'Assumption', says: x.id === id ? 'A target that this document sets. Confirm it before you rely on it.' : `${x.name} sets this as a target. Confirm it before you rely on it.`, chain: [] };
    if (!best && !sameValue && x.id !== id && !ctx.observation && !ctx.identifier && !x.runs && PLANNED.test(m.which === 'draft' ? store.draft(x.id) : store.read(x.id, m.which))) return { kind: 'unverified', reviewAs: 'Assumption', says: `${x.name} describes its quantities as proposed. Confirm this value before you rely on it.`, chain: [] };
    if (!best && !ctx.identifier && (m.which === 'draft' || store.versions(x.id)[m.which - 1]?.rules === rulesOf(x))) {
      const parameter = quantities('goal/' + x.id, x.goal ?? '').find((q) => q.n.n === n.n && q.n.percent === n.percent && q.sign === ctx.sign);
      if (parameter) nearby.unshift({ step: x.id, says: x.name + ' instructions (unverified) · ' + parameter.said.trim().slice(0, 200) });
    }
    if (!best && nearby.length) return { kind: 'unverified', says: sameValue ? says : 'Also in the instructions. Check its meaning and calculation.', chain: nearby };
    return best ?? { kind: 'unverified', says, chain: gone.length ? [{ step: '', says: `It may come from ${gone.join(' or ')}, no longer in the project` }] : [] };
  }

  const tex = isTex(s.file), deck = isSlideDeck(s.file), exact = entries(sources(s, made)), quotes: Quote[] = tex ? texQuotes(text, exact) : [], open = new Map<Source, ReturnType<typeof finder>>();
  const quoted = (q: Quote): Mark => {
    const src = q.file && exact.find((e) => e.file.toLowerCase() === q.file!.toLowerCase()), find = src && (open.get(src) ?? open.set(src, finder(src)).get(src)!), at = find ? find(q.words, q.page) : undefined, y = src && all.find((x) => src.file === x.file || src.file.startsWith(`${x.file}, `));
    const taken = y && y.kind === 'you' && store.versions(y.id)[(made.from[y.id] ?? 0) - 1]?.decided; if (y && taken && at !== undefined) return { kind: 'unverified', words: q.words, says: `${taken.name} assumed this. You did not provide it`, chain: [{ step: y.id, says: y.file }] };
    return at === undefined ? { kind: 'unverified', words: q.words, says: `These words were not found in ${q.file ?? q.name}`, chain: [] } : { kind: 'sourced', words: q.words, says: `Word for word in ${(src as Source).file}${at ? `, page ${at}` : ''}`, chain: y ? [{ step: y.id, says: (src as Source).entry?.title ?? (y.kind === 'you' ? `${y.file}, ${y.link ? `from ${origin(y)}` : 'which you provided'}` : `${y.name}, version ${made.from[y.id]}`) }] : [] };
  };
  const parsedDeck = deck ? parseSlideDeck(text) : null;
  const body = tex ? diagramLabels(expand(text)).replace(/^[\s\S]*?\\begin\{document\}/, '').replace(/\\begin\{thebibliography\}[\s\S]*|\\end\{document\}[\s\S]*/, '') : parsedDeck ? deckToMarkdown(parsedDeck) : text;
  const claims = s.picks ? facts(body) : body;
  const planning = PLANNED.test(claims);
  let example = false;
  const blocks = paragraphs(claims, tex).flatMap((raw) => {
    const shown = tex ? readable(raw) : raw; if (!shown) return [];
    // An explicit scenario caption can precede its figures by several paragraphs.
    // A caption alone cannot establish a quantity or verify an equation.
    const heading = /^(?:#{1,6}\s+|\*\*Table\s+\d+[.:]\s*)([^\n]+)/i.exec(shown);
    if (heading) example = /\b(?:hypothetical|illustrative|nonbinding|sensitivity example|scenario only)\b/i.test(heading[1]!);
    const rawTrimmed = raw.trim();
    const verbatimRaw = tex && rawTrimmed && text.includes(rawTrimmed) ? rawTrimmed : undefined;
    if ((!tex && /^#{1,6}\s|^\s*(```|~~~)/.test(raw)) || (tex && /^###\s+[^\n]+$/.test(shown))) return [{ text: shown, ...(verbatimRaw ? { raw: verbatimRaw } : {}), marks: [] }];
    const words = same(shown), mine = tex ? quotes.filter((q) => words.includes(same(q.words))) : quotesIn(raw), marks: Mark[] = mine.map(quoted);
    let rest = tex ? written(raw) : raw; if (!tex) for (const q of mine) rest = rest.replace(q.words, ' ');
    if (s.picks) rest = rest.replace(/^- Proposed by: .*$/gm, ' ');
    rest = stripNonClaims(rest.replace(/\[[^\]\n]*\.(?:pdf|png|jpe?g|md|csv|tsv|txt|tex)[^\]\n]*\]|\]\([^)\n]*\)/gi, ' '), modelNames);
    rest = normalizeNumbers(rest);
    const conflicts = new Map<number, string>(), sums = calculations(rest, conflicts);
    const occurrences = new Map<string, number>();
    const allocation = /^\s*\|\s*Section\s*\|[^\n]*\|\s*(?:Planned )?Share\s*\|\s*$/im.test(rest);
    for (const n of numbersIn(rest, true)) {
      const occurrence = occurrences.get(n.text) ?? 0;
      occurrences.set(n.text, occurrence + 1);
      const conflict = conflicts.get(n.at);
      if (!isClaimNumber(n) && !conflict || (n.percent && n.n === 100 && /[×*]\s*$|\\times\s*$/.test(rest.slice(0, n.at)))) continue; // "× 100%" only changes the unit
      const context = quantity(rest, n), sum = sums.get(n.at), cell = inOwnCell(rest, n);
      const traced = () => { const t = follow(s, made, n, context), c = t.kind === 'unverified' && cell ? follow(s, made, cell.n, cell) : t; return c.kind === 'unverified' ? t : c; };
      let sourced: Trail | undefined; // "NSF estimates $50,000,000" reports an estimate of somebody else, which can stand in a file
      const trail: Trail = conflict ? { kind: 'unverified', says: `Check the arithmetic · ${conflict}`, chain: [] } :
        sum ? { kind: 'computed', says: `Arithmetic checked · ${sum}`, chain: [] } :
        context.estimate && !(ESTIMATES.test(rest.slice(Math.max(0, n.at - 120), n.at)) && (sourced = traced(), sourced.kind === 'sourced')) ? { kind: 'unverified', says: 'Estimate or scenario. Check the assumptions before treating it as a measurement.', chain: [] } : sourced ?? traced();
      const scope = [context.measure, context.entity, percentBase(context), context.scale, context.sign < 0].join('/');
      const mark: Mark = { words: n.text, scope, ...trail };
      if (!conflict && trail.kind === 'unverified' && !context.observation && setsLength(rest, n, context.unit)) { mark.kind = 'judged'; mark.chain = []; mark.says = 'A length that this document allots itself. It needs no source'; }
      if (!conflict && trail.kind === 'unverified' && !trail.chain.length && !context.identifier && !context.observation) {
        if (s.picks && shownBy(rest, n, sums) && [...sums].some(([at, expr]) => {
          const from = rest.lastIndexOf(expr, at);
          return from >= 0 && from <= n.at && n.at < at && from + expr.length > at;
        })) {
          mark.kind = 'judged';
          mark.says = 'Illustrative input to a worked example. Only the arithmetic was checked.';
        } else if (example || shownBy(rest, n, sums)) {
          mark.reviewAs = 'Assumption';
          mark.says = 'This value appears in an example. Check the assumptions before using it.';
        } else if (context.estimate) mark.reviewAs = 'Assumption';
        else if (allocation && n.percent && /^%\s*\|[ \t]*(?:\n|$)/.test(rest.slice(n.at + n.text.length))) {
          mark.reviewAs = 'Allocation';
          mark.says = 'Review the proposed distribution across sections. Trellis checks the arithmetic separately.';
        } else if (planning) {
          mark.reviewAs = 'Assumption';
          mark.says = 'This document describes its quantities as proposed. Confirm this value before relying on it.';
        }
      }
      const prior = marks.find((m) => m.words === n.text && m.scope === scope && m.says === mark.says && JSON.stringify(m.chain) === JSON.stringify(mark.chain));
      if (prior) prior.occurrences?.push(occurrence);
      else marks.push({ ...mark, occurrences: [occurrence] });
    }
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
  const chosen = s.picks ? readChoice(text)?.chosen : undefined;
  let option: string | undefined;
  if (s.picks) for (const block of blocks as Evidence['blocks']) {
    if (/^## /.test(block.text)) option = /^## ([A-I])\./.exec(block.text)?.[1];
    if (option) block.option = option;
  }
  return { blocks, behind, ...(chosen ? { chosen } : {}), ...(unsupported ? { reader } : {}) };
}

/** Whether the number belongs to a worked example: "for example, $1,400,000 × 0.70 = $980,000", and Trellis found the calculation right. */
function shownBy(text: string, n: { at: number }, sums: Map<number, string>): boolean {
  const start = text.lastIndexOf('\n', n.at) + 1, lead = [...text.slice(start, n.at).matchAll(/\b(?:for example|for instance|e\.g\.)/gi)].at(-1); if (!lead) return false;
  const from = start + lead.index, end = from + (/[.!?](?=\s+\p{Lu}|\s*\n|$)|\n/u.exec(text.slice(from + 8))?.index ?? text.length) + 8;
  return n.at < end && [...sums.keys()].some((at) => at > from && at < end);
}

/** Whether the number is a share of the pages or words that a plan gives to its own parts. A limit that somebody else set is a claim. */
function setsLength(text: string, n: { at: number; text: string; percent?: boolean }, unit: string): boolean {
  const limit = /\b(?:limits?|caps?|max(?:imum)?|at most|no more than|requires?|allows?|permits?|rendered|current(?:ly)?|actual(?:ly)?)\b/i;
  if (n.percent || unit === '$') return false;
  const start = text.lastIndexOf('\n', n.at - 1) + 1, row = text.slice(start).split('\n')[0]!;
  if (row.trim().startsWith('|')) {
    const lines = text.slice(0, start).split('\n').slice(0, -1); let top = lines.length; while (top && lines[top - 1]!.trim().startsWith('|')) top--;
    const cells = (l: string) => l.trim().split('|'), column = cells(`${row.slice(0, n.at - start)}x`).length - 1, head = cells(lines[top] ?? '')[column] ?? '', cell = cells(row)[column] ?? '';
    if (/\b(?:pages?|words?|length)\b/i.test(head) && !limit.test(head + ' ' + cells(row)[1]) && cell.replace(/[*_\s]|pages?|words?/gi, '') === n.text) return true;
  }
  const near = (s: string, last: boolean) => s.split(/[.!?;](?=\s|$)|\|/).at(last ? -1 : 0)!, before = near(text.slice(start, n.at), true), after = near(text.slice(n.at, start + row.length), false), sentence = before + after;
  return /\b(?:allocat\w+|allot\w*|allowance|reserve[sd]?)\b/i.test(sentence) && /\b(?:pages?|words)\b/i.test(sentence) && !limit.test(before + after.slice(0, n.text.length + 20)); // "meeting the cap" further on speaks of the sum
}

/** Counts unique unverified claims in an Evidence result, broken down by sentences, numbers, and quotes. */
export function flagCounts(ev: Evidence | null): FlagCounts {
  return collectFlags(ev).counts;
}

/** Page links require an unambiguous text match. A failed extraction leaves the evidence intact. */
export function mapEvidencePages(report: Evidence, pages: string[]) {
  const key = (s: string) => same(s).replace(/[^\p{L}\p{N}]/gu, '');
  const rendered = pages.map(key);
  for (const block of report.blocks) {
    const words = key(block.text);
    // A short section name can be a common word in the body. Match the
    // whole printed heading, allowing a leading section number.
    if (/^###\s/.test(block.text)) {
      const hits = pages.flatMap((page, i) => page.split(/\r?\n/).some((line) =>
        key(line) === words || key(line.replace(/^\s*\d+(?:\.\d+)*[.)]?\s+/, '')) === words) ? [i + 1] : []);
      if (hits.length === 1) { block.page = hits[0]; continue; }
    }
    if (words.length < 16) continue;
    const excerpt = words.slice(0, 60);
    const matches = rendered.flatMap((p, i) => p.includes(excerpt) ? [i + 1] : []);
    if (matches.length === 1) block.page = matches[0];
    else if (!matches.length && /^\s*\|/.test(block.text)) {
      // PDFKit sometimes reads a table by columns. Require independent,
      // distinctive cells that all identify the same page.
      const cells = [...new Set(block.text.split('|').map(key).filter((x) => x.length >= 16))];
      const hits: number[] = [];
      for (const cell of cells.slice(0, 64)) {
        const pages = rendered.flatMap((p, i) => p.includes(cell.slice(0, 48)) ? [i + 1] : []);
        if (pages.length === 1) hits.push(pages[0]!);
      }
      if (hits.length >= 2 && new Set(hits).size === 1) block.page = hits[0];
    }
  }
}
