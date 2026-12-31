export type Num = { n: number; sign: number; /** Digits after the point; fewer than none for thousands. */ places: number; text: string; percent: boolean; below: boolean; /** Where it stands in the text. */ at: number };
/** Numbers that a claim rests on: signed numbers, those with decimals, percentages, and whole numbers from 100 that are not years. all: the others too. */
export function numbersIn(text: string, all = false): Num[] {
  const body = normalizeNumbers(text);
  return [...body.matchAll(/(<\s*)?(?<![\w.,/:])(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(?:[eE]([-+]?\d+)|\s*(?:×|\\times)\s*10\s*\^\s*\{?\s*([-+]?\d+)\}?)?(?![\d/:]|[.,]\d|[eE][-+]?\d)(\s*(?:\\?%|per ?cent))?/g)].map((m) => { const e = Number(m[4] ?? m[5] ?? 0); return { sign: signBefore(body, m.index), n: Number(`${m[2]!.replace(/,/g, '')}${m[3] ?? ''}e${e}`), places: (m[3]?.length ?? 1) - 1 - e, text: m[0].replace(/^<\s*|\s*\\?%$|\s*per ?cent$/g, ''), percent: !!m[6], below: !!m[1], at: m.index + (m[1]?.length ?? 0) }; })
    .filter((x) => all || isClaimNumber(x));
}

export const isClaimNumber = (x: Num) => x.sign !== 0 || x.percent || x.places !== 0 || (x.n >= 100 && !(x.n >= 1900 && x.n < 2100 && !x.text.includes(',')));

// Work on the same representation as numbersIn so offsets stay aligned.
export const normalizeNumbers = (text: string) => text.replace(/(\d)(?=[⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹])/g, '$1^').normalize('NFKC').replace(/[\u2010-\u2015\u2212]/g, '-');
/** Canonical spellings only. Comparing a different scale requires a conversion
 * that the report should show explicitly. Preserve case for SI prefixes. */
export function measurement(raw: string): string {
  const label = raw.trim();
  if (/^(?:mW|MW|mJ|MJ|mHz|MHz|Mb|MB|Gb|GB)$/.test(label)) return label;
  const unit = label.toLowerCase();
  if (/^(?:percentage[ -]points?|points?|pts?|pp)$/.test(unit)) return 'point';
  if (/^(?:%|per ?cent|pct)$/.test(unit)) return '%';
  if (/^(?:ms|msecs?|milliseconds?)$/.test(unit)) return 'ms';
  if (/^(?:s|secs?|seconds?)$/.test(unit)) return 's';
  if (/^(?:[μµu]s|microseconds?)$/.test(unit)) return 'μs';
  if (/^(?:ns|nanoseconds?)$/.test(unit)) return 'ns';
  if (/^(?:mins?|minutes?)$/.test(unit)) return 'min';
  if (/^(?:h|hrs?|hours?)$/.test(unit)) return 'hour';
  if (/^(?:mm|millimet(?:er|re)s?)$/.test(unit)) return 'mm';
  if (/^(?:°|degrees?|\^?\{?\\circ\}?)$/.test(unit)) return '°';
  if (/^(?:w|watts?)$/.test(unit)) return 'w';
  if (/^(?:j|joules?)$/.test(unit)) return 'j';
  if (/^(?:\$|usd|dollars?)$/.test(unit)) return '$';
  if (/^(?:person-month|node|rack|gpu|cpu|replay|return|sample|trial|day|week|month|year|byte|bit|token)s?$/.test(unit)) return unit.replace(/s$/, '');
  return /^(?:k?w|mw|kj|mj|[kmgt]i?b|[kmg]?hz|[kcm]?m|[mk]?g|°[cf]|fps)$/.test(unit) ? unit : '';
}

// Separate unary signs from list markers, ranges and binary operators.
function signBefore(text: string, at: number): number {
  const left = text.slice(Math.max(0, at - 40), at);
  const match = /(?:^|[^\p{L}\d.,%])([+-])[ \t]*$/u.exec(left);
  if (!match || /\d\s*%?\s*[+-]\s*$/.test(left) || /(?:^|\n)[ \t]*[+-][ \t]+$/.test(left)) return 0;
  const unit = /\d[ \t]*([a-zμµ]+)[ \t]*[+-][ \t]*$/i.exec(left)?.[1];
  if (unit && measurement(unit)) return 0;
  return match[1] === '-' ? -1 : 1;
}

// A comparison that names multiple groups needs the sentence-level check.
export function entityOf(text: string): string | undefined {
  const matches = [...text.matchAll(/\b([Ss]ite|[Gg]roup|[Cc]luster|[Cc]ohort|[Aa]rm|[Ff]acility|[Mm]odel|[Tt]reatment|[Cc]ondition)\s+([A-Z]\d*|\d+)\b/g)];
  return matches.length === 1 ? matches[0]![0].toLowerCase() : undefined;
}

export function quantity(text: string, n: Num) {
  const prefix = text.slice(Math.max(0, n.at - 100), n.at);
  // A period in "No." or "U.S.C." is not a sentence boundary. Keep the
  // identifier namespace so an unrelated count can't substantiate a citation.
  const law = /\b(\d+)\s+U\.?S\.?C\.?\s*§{1,2}\s*(?:\d+\s*-\s*)?$/i.exec(prefix);
  const identifier = law ? law[1] + ' USC' : /\b(award|grant)\s*(?:no\.?|number|#)\s*$/i.exec(prefix)?.[1]?.toLowerCase();
  const left = prefix.slice(-70).split(/[.!?;\n]/).at(-1)!;
  const right = text.slice(n.at + n.text.length, n.at + n.text.length + 70).split(/[.!?;\n]/)[0]!;
  const sign = n.sign;
  // In "decreased by 2.5 ms (9.49 - 12.00 = ..." the word speaks of the result, not of the numbers it is calculated from.
  const operand = /^\s+[-+×÷*/]\s+\d/.test(text.slice(n.at + n.text.length, n.at + n.text.length + 12)) || /\d\s+[-+×÷*/]\s+$/.test(prefix);
  const decline = !operand && /\b(?:drop|decrease|reduction|decline|loss|dropped|decreased|fell|reduced|lowered)\b[^!?;\n]{0,35}$/i.test(prefix.replace(/\.(?!\d)/g, ';')) && !/(?<!\brounded )\b(?:to|from)\W*$/i.test(prefix); // "fell from 12 to 9.49" says where it began and ended
  const raw = /^[}*_\s-]*(percentage[ -]points?|person-months?|°[CF]|[a-zμµ]+)\b/i.exec(right)?.[1] ?? /^\s*(°|\^?\{?\\circ\}?)/.exec(right)?.[1] ?? '';
  const measure = n.percent ? '%' : /\$\s*[+-]?\s*$/.test(left) && !/^\^/.test(right) /* $0.5^\circ$ is a formula */ ? '$' : measurement(raw);
  const unit = measure || raw.toLowerCase().replace(/s$/, '');
  const entity = entityOf(left);
  const scale = unit === '$' ? (/^\s*(?:million|m\b)/i.test(right) ? 1e6 : /^\s*(?:billion|b\b)/i.test(right) ? 1e9 : /^\s*(?:thousand|k\b)/i.test(right) ? 1e3 : 1) : 1;
  const terms = (left + ' ' + right).toLowerCase().match(/\p{L}{3,}/gu)?.filter((w) =>
    !/^(?:the|and|are|for|from|was|with|this|that|total|has|had|were|will|our|per|percent|estimated|about|over|than)$/.test(w)) ?? [];
  if (unit === '$') {
    if (/\b(?:minimum|floor)\b/i.test(right) || /\b(?:between|minimum|under)\s+\$\s*$/i.test(left) || /^\s*(?:million|billion|thousand)?\s+(?:to|through)\s+\$/i.test(right)) terms.push('lower-limit');
    if (/\b(?:cap|ceiling|maximum|limit|up to|at most|no more than)\b/i.test(left) || /\$\d[\d,.]*(?:\s*(?:million|billion|thousand))?\s+(?:to|through)\s+\$\s*$/i.test(prefix) || /\bbetween\s+\$[^$]*\band\s+\$\s*$/i.test(prefix)) terms.push('upper-limit');
    if (/\b(?:over|above|exceed(?:s|ed|ing)?|(?:more|greater) than)\s+\$\s*$|[>≥]\s*\$\s*$/i.test(left) || /^\s*(?:million\s+)?threshold\b/i.test(right)) terms.push('threshold');
  }
  if (terms.includes('rose')) terms.push('rise');
  const estimate = /\b(?:estimates?|estimated|illustrative|hypothetical|assumptions?|assumed|projected|scenario)\b/i.test(left + right);
  // Two operands used together in a formula provide context even without unit labels.
  const around = text.slice(Math.max(0, n.at - 44), n.at + n.text.length + 44);
  const peers = around.match(/\d+\.\d+/g)?.filter((x) => x !== n.text) ?? [];

  const start = text.slice(Math.max(0, n.at - 200), n.at).split(SENTENCE).at(-1)!, said = (start + text.slice(n.at, n.at + n.text.length + 70).split(SENTENCE)[0]!).toLowerCase();
  // "The design target is an error of at most 0.10 s for 99% of measured intervals": a target, whatever it speaks of. "97%, below the target of 99%" is a result.
  const target = /\btargets?\s+(?:is|are|of)\b(?!.*\b(?:was|were|missed|reached|achieved|observed|exceeded)\b)/.test(said.slice(0, start.length)) ||
    /^[\d.,%°\s-]*(?:and\s+)?[\d.%\s-]*(?:(?!(?:above|below|against|the|a|of|under|over|versus|missed)\b)[a-z]+[-\s]+){0,3}targets?\b/.test(said.slice(start.length + n.text.length));
  const observation = !target && /\b(?:observed|measured|recorded|actually|actual|completed|logged)\b/i.test(left + right);
  return { sign, decline, measure, entity, observation, target, unit, identifier, scale, terms, estimate, n, peers, said, /** Where the number stands in what is said. */ pos: start.length, formula: /\\frac|[=+×÷]/.test(around) };
}
/** The number is what something changed to, and not how much. */
const REACHED = /(?<!\brounded )\bto\W*$/i;
/** "It did not fall by 2.5" does not say what the data say. */
const DENIED = /(?:\b(?:not|never|cannot|neither|nor|without)\b|n['’]t\b)(?![^;]*\bbut\b)[^,;]{0,40}$/;
/** Where a sentence ends. The point in a decimal number does not end one. */
const SENTENCE = /[!?;\n]|\.(?!\d)/;

const amount = (cell: string) => { const digits = normalizeNumbers(cell).replace(/[$%,\s]/g, ''); return digits ? Number(digits) : NaN; };
/** The unit at the end of a column name, such as before_ms or Before (ms). One or two letters alone are a name, not a unit. */
function unitOf(column: string): string { const words = column.split(/[^\p{L}%$°]+/u).filter(Boolean), last = words.at(-1) ?? ''; return words.length > 1 || last.length > 2 || /[%$]/.test(last) ? measurement(last) : ''; }
const plainCell = (s = '') => normalizeNumbers(s).replace(/[.!?;\n]/g, ' ').trim();
/** What a row is about: its cells with text, or else its first one.
 * "A" is found in any sentence, so a short name counts only together with the name of its column, as in "Site A". */
function namesOf(head: string[], row: string[], column: number) {
  const text = row.flatMap((c, i) => (i !== column && c.trim() && Number.isNaN(amount(c)) ? [i] : []));
  return (text.length ? text : [0].filter((i) => i !== column)).map((i) => { const cell = plainCell(row[i]), full = `${plainCell(head[i])} ${cell}`.trim(); return { i, full, name: (cell.length > 2 ? cell : full).toLowerCase() }; });
}
/** A number in a table says little alone. Its row says what it is about, and its column what was measured and in which unit. */
function cellQuantity(head: string[], row: string[], column: number, at = 0) {
  const cell = normalizeNumbers(row[column]!), alone = !Number.isNaN(amount(cell)), unit = alone ? unitOf(head[column] ?? '') : '';
  const named = namesOf(head, row, column), before = `${named.map((r) => r.full).join(', ')}, ${plainCell(head[column])}: ${unit === '$' && !cell.includes('$') ? '$' : ''}`, whole = `${before}${cell}${unit && unit !== '$' && !cell.includes(unit) ? ` ${unit}` : ''}`;
  const n = numbersIn(whole, true).find((x) => x.at >= before.length + at); if (!n) return;
  return { ...quantity(whole, n), entity: entityOf(named.map((r) => r.full).join(', ')), rows: named.map((r) => r.name) };
}
const places = (text: string, words: string) => (words && text.includes(words) ? [...text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'gu'))].map((m) => m.index) : []);
const has = (text: string, words: string) => places(text, words).length > 0;
/** Where a row is named. "Park" is not named in "South Park" if that is another row. */
function namedAt(head: string[], rows: string[][], names: string[], said: string) {
  const at = names.flatMap((name) => places(said, name).map((at) => ({ at, end: at + name.length })));
  return at.length ? at.filter((p) => !rows.some((r) => namesOf(head, r, -1).some(({ name }) => name.length > p.end - p.at && places(said, name).some((q) => q <= p.at && q + name.length >= p.end)))) : at;
}
const EARLY = 'before|baseline|initially|originally|previously', LATE = 'after|afterwards|follow-?up';
/** Whether a sentence says a number of another time than its column, as in "150 in 2023" from the column of 2024. */
function otherTime(head: string[], column: number, { said, pos, n }: ReturnType<typeof quantity>) {
  const mine = timed(head[column] ?? ''); if (!mine) return false;
  const times = head.flatMap((h) => { const t = timed(h); return t && t.what === mine.what ? [t.time] : []; }), left = said.slice(0, pos); if (times.length < 2) return false;
  const word = mine.time > 1 ? '(?:19|20)\\d\\d' : `${EARLY}|${LATE}`, order = (w: string) => (mine.time > 1 ? Number(w) : new RegExp(`^(?:${EARLY})$`).test(w) ? 0 : 1);
  // "130 in 2023": the time right after a number is the time of that number.
  const beside = (end: number) => { const m = new RegExp(`^(?:(?!\\b(?:and|but|to|from|than|while)\\b)[^\\d,;(]){0,20}?\\b(${word})\\b`).exec(said.slice(end)); return m ? { at: end + m[0].length - m[1]!.length, time: order(m[1]!) } : undefined; };
  const own = beside(pos + n.text.length); if (own) return own.time !== mine.time;
  if (/\bfrom\W*$/.test(left)) return mine.time === Math.max(...times);
  if (REACHED.test(left) && (/\bfrom\b/.test(left) || [...left.matchAll(CHANGE)].length)) return mine.time === Math.min(...times);
  // Else it is the last time that was named, unless that belongs to another number or is only compared with.
  const taken = numbersIn(left, true).map((x) => beside(x.at + x.text.length)?.at), told = [...left.replace(/\bafter (?:-|minus) before\b/g, (x) => ' '.repeat(x.length)).matchAll(new RegExp(`(?<!\\b(?:than|with|to|since|from|until|as) (?:in )?)\\b(?:${word})\\b`, 'g'))].filter((m) => !taken.includes(m.index)).at(-1);
  return !!told && order(told[0]) !== mine.time;
}
/** Which rows a number can be of. "West sold 260 and East 90" gives each number one row, "West and East sold 260 and 90" gives both numbers two.
 * ponytail: "compared with West, East sold 260" also names two rows before one number; whoever reads it has to see that */
function rowsOf(head: string[], rows: string[][], { said, pos }: ReturnType<typeof quantity>) {
  const all = rows.map((row) => namesOf(head, row, -1).map(({ i, name }) => ({ i, at: namedAt(head, rows, [name], said) })));
  const near = new Map([...new Set(all.flat().map((x) => x.i))].flatMap((i) => {
    const at = all.flat().flatMap((x) => (x.i === i ? x.at : [])); if (!at.length) return [];
    const others = numbersIn(said, true).filter((x) => !/^(?:19|20)\d\d$/.test(x.text)).map((x) => x.at).filter((x) => !at.some((p) => x >= p.at && x < p.end)), left = at.filter((p) => p.at < pos), right = at.filter((p) => p.at > pos);
    const before = left.length && (!right.length || left.some((p) => p.at < Math.min(...others))), last = Math.max(...left.map((p) => p.at)), next = Math.min(...right.map((p) => p.at));
    return [[i, new Set((before ? left.filter((p) => !others.some((x) => x > p.at && x < last)) : right.filter((p) => !others.some((x) => x > next && x < p.at))).map((p) => p.at))] as const];
  }));
  return (row: string[]) => { const mine = all[rows.indexOf(row)]!; return mine.some((x) => x.at.length) && mine.every((x) => !near.has(x.i) || x.at.some((p) => near.get(x.i)!.has(p.at))); };
}
/** Finds a claim in a data table. Almost any number is somewhere in a large one, so the sentence also has to name the row. */
export function inTable([head = [], ...rows]: string[][], claim: ReturnType<typeof quantity>) {
  // "Rose by 14.51" is not what a column with the values after it says.
  if (DENIED.test(claim.said.slice(0, claim.pos))) return;
  const change = /\b(?:by|of)\W*$/.test(claim.said.slice(0, claim.pos)) && direction(claim) !== undefined, said = rowsOf(head, rows, claim);
  for (const row of rows) for (const [i, c] of row.entries()) {
    if (Math.abs(amount(c)) !== claim.n.n || (change && timed(head[i] ?? '')) || otherTime(head, i, claim)) continue;
    const q = cellQuantity(head, row, i), named = !!q?.rows.length && said(row); if (!q || (q.rows.length && !named)) continue;
    // Money, and a number without a unit, need a word in common. That can be the name of the row.
    const about = named && (q.unit === '$' || !claim.unit) ? { terms: ['row'] } : {}; if (comparable({ ...claim, ...about }, { ...q, ...about })) return q;
  }
}

const UP = 'increas(?:e|es|ed|ing)|rose|rise|risen|rises|grew|grown|growth|gain(?:s|ed)?|climbed|(?<!follow[- ])up', DOWN = 'decreas(?:e|es|ed|ing)|fell|falls?|fallen|drop(?:s|ped)?|declin(?:e|es|ed)|reduc(?:ed|tion)|lowered|shrank|loss|lost|down';
const CHANGE = new RegExp(`\\b(?:(${UP})|(${DOWN})|chang(?:e|es|ed)|differences?|after (?:-|minus) before)\\b`, 'g');
/** The direction of the change a number is said to be: 1, -1, or 0 for its size alone. Nothing if it is not said to be a change, as in "fell to 2.5 ms". */
function direction({ said, pos, sign, n }: ReturnType<typeof quantity>): number | undefined {
  const left = said.slice(0, pos).replace(/\brounded to(?=\W*$)/, ''), right = said.slice(pos + n.text.length);
  if (/^\s*(?:[×x]|times\b|-?\s?fold\b)/.test(right)) return;
  if (sign) return sign;
  const next = /^\s*\p{L}*(?: points?)? (?:(higher|more|increase|rise|gain)|lower|less|fewer|decrease|drop|reduction|decline)\b/u.exec(right); if (next) return next[1] ? 1 : -1;
  const word = [...left.matchAll(CHANGE)].at(-1); if (!word || /.{61}|\b(?:to|from|and|but)\b/.test(left.slice(word.index + word[0].length))) return;
  return word[1] ? 1 : word[2] ? -1 : /\b(?:size|magnitude|absolute)\b/.test(said) ? 0 : 1;
}
/** Splits a column name such as before_ms or families_2023 into the time it speaks of and what it measures. */
function timed(column: string) {
  const words = plainCell(column).toLowerCase().replace(/follow[-_ ]up/, 'followup').split(/[^\p{L}\p{N}%$°]+/u).filter(Boolean), order = (w: string) => (/^(?:before|pre|baseline|initial|old|start)$/.test(w) ? 0 : /^(?:after|post|followup|final|new|end)$/.test(w) ? 1 : /^(?:19|20)\d\d$/.test(w) ? Number(w) : -1);
  const time = words.filter((w) => order(w) >= 0), rest = words.filter((w) => order(w) < 0), unit = unitOf(`value ${rest.join(' ')}`);
  return time.length === 1 ? { time: order(time[0]!), what: rest.join(' '), about: rest.filter((w) => !measurement(w)), unit } : undefined;
}
/** Calculates a stated change again, between two columns that measure the same at two times, in the one row that the sentence says it of.
 * ponytail: knows before and after, words like them, and years. Other pairs of columns do not say which one comes first */
export function changeInTable([head = [], ...rows]: string[][], claim: ReturnType<typeof quantity>): string | undefined {
  const way = direction(claim); if (way === undefined || DENIED.test(claim.said.slice(0, claim.pos)) || claim.scale !== 1 || claim.n.below || claim.identifier) return;
  const columns = head.flatMap((h, i) => { const t = timed(h); return t ? [{ ...t, i }] : []; }), unit = (u: string) => (u === '%' ? 'point' : u), measure = /^\s*(?:percentage[ -]points?|pp)\b/.test(claim.said.slice(claim.pos + claim.n.text.length)) ? 'point' : claim.measure;
  let pairs = columns.flatMap((a) => columns.filter((b) => a.time < b.time && (a.time > 1) === (b.time > 1) && a.what === b.what && (!measure || measure === unit(a.unit))).map((b) => ({ a, b })));
  if (new Set(pairs.map((p) => p.a.what)).size > 1) pairs = pairs.filter((p) => p.a.about.some((w) => has(claim.said, w)));
  if (!pairs.length) return;
  const named = rows.flatMap((row) => { const at = namedAt(head, rows, namesOf(head, row, -1).map((n) => n.name), claim.said); return at.length ? [{ row, at }] : []; }), known = named.flatMap((r) => r.at);
  // A site that is not in the table is also named, and its change is not that of another site.
  const kind = plainCell(head[0]).toLowerCase(), all = [...known, ...[...claim.said.matchAll(/\b(\p{L}+) (?:\p{L}\d*|\d+)(?![\p{L}\p{N}])/gu)].flatMap((m) => (m[1] === kind && !known.some((h) => h.at === m.index) ? [{ at: m.index, end: m.index + m[0].length }] : []))];
  // "At Site A it fell by 2 and at Site B by 3" names the row first. "It fell by 2 at Site A and by 3 at Site B" names it afterwards.
  const first = numbersIn(claim.said, true).find((x) => !all.some((h) => x.at >= h.at && x.at < h.end))?.at ?? claim.pos, leads = all.some((h) => h.at < first);
  const near = leads ? Math.max(...all.filter((h) => h.at < claim.pos).map((h) => h.at)) : Math.min(...all.filter((h) => h.at > claim.pos).map((h) => h.at));
  const here = named.filter((r) => r.at.some((h) => h.at === near)), most = Math.max(...here.map((r) => r.at.length)), one = here.filter((r) => r.at.length === most);
  if (one.length !== 1) return;
  const show = (x: string) => plainCell(x.replace(/\./g, '\0')).replace(/\0/g, '.').replace('-', '−');
  for (const { a, b } of pairs) {
    const from = one[0]!.row[a.i] ?? '', to = one[0]!.row[b.i] ?? '', by = amount(to) - amount(from);
    if (Math.abs(Math.abs(by) - claim.n.n) <= 0.5 * 10 ** -claim.n.places * (1 + 1e-6) + 1e-12 && (!way || way * by >= 0)) return `${show(to)} − ${show(from)} = ${show(String(Number(by.toPrecision(12))))}`;
  }
}
export const holds = (rows: string[][], n: Num) => rows.some((r) => r.some((c) => Math.abs(amount(c)) === n.n));
/** The same for a number in a Markdown table of a document. */
export function inOwnCell(text: string, n: Num) {
  const lines = text.split('\n'), cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()); let from = 0, i = 0;
  while (i < lines.length && from + lines[i]!.length < n.at) from += lines[i++]!.length + 1;
  if (!/^\s*\|/.test(lines[i] ?? '')) return;
  let top = i; while (top && /^\s*\|/.test(lines[top - 1]!)) top--;
  const left = lines[i]!.slice(0, n.at - from), column = left.split('|').length - 2; if (top === i || column < 0) return;
  return cellQuantity(cells(lines[top]!), cells(lines[i]!), column, left.length - left.lastIndexOf('|') - 1 - /[^|]*$/.exec(left)![0].search(/\S|$/));
}

// Exact time conversions used by both arithmetic checks and quantity comparison.
const seconds = new Map([['ms', 0.001], ['s', 1], ['min', 60], ['hour', 3600], ['day', 86400], ['week', 604800]]);

export function percentBase(q: ReturnType<typeof quantity>) {
  if (!q.n.percent) return '';
  if (/\b(?:indirect|mtdc|overhead)\b|f\s*&\s*a\b/i.test(q.said)) return 'indirect';
  if (/\bfringe\b/i.test(q.said)) return 'fringe';
  if (/\b(?:trainees?|participants?|respondents?|attainment|survey|completion)\b/i.test(q.said)) return 'participant';
  return '';
}

export function comparable(a: ReturnType<typeof quantity>, b: ReturnType<typeof quantity>) {
  if (a.entity && b.entity && a.entity !== b.entity) return false;
  if (a.n.percent && b.n.percent) {
    const left = percentBase(a), right = percentBase(b);
    if (left && right && left !== right) return false;
  }
  const bothTime = seconds.has(a.measure) && seconds.has(b.measure);
  if (a.measure && b.measure && a.measure !== b.measure && !bothTime) return false;
  if ((a.sign < 0 || (!a.sign && a.decline)) !== (b.sign < 0 || (!b.sign && b.decline))) return false;
  const va = a.n.n * a.scale * (bothTime ? seconds.get(a.measure)! : 1);
  const vb = b.n.n * b.scale * (bothTime ? seconds.get(b.measure)! : 1);
  if (Math.abs(va - vb) > 1e-9 * Math.max(1, Math.abs(va), Math.abs(vb)) || a.n.below !== b.n.below || a.n.percent !== b.n.percent || b.estimate && !a.estimate) return false;
  if (a.identifier || b.identifier) return a.identifier === b.identifier && a.n.text === b.n.text;
  if (a.unit === '$' && b.unit === '$') return a.terms.some((w) => !/^(?:million|billion|thousand|costs?|prices?|amounts?)$/.test(w) && b.terms.includes(w));
  if (!bothTime && a.unit !== b.unit && (a.unit && b.unit || a.unit === '$' || b.unit === '$') && [a.unit, b.unit].some((u) => /^(?:\$|node|rack|gpu|cpu|replay|return|person-month|hour|day|week|year|point|kw|mw|watt|gb|tb|second|ms)$/.test(u))) return false;
  if (a.formula && !a.unit && a.peers.some((x) => b.peers.includes(x))) return true;
  if (bothTime) return true;
  return !!(a.unit && a.unit === b.unit && !/^(?:%|\$|of|and|in|for|a|to|is|or|per|on|by)$/.test(a.unit)) ||
    a.terms.some((w) => b.terms.includes(w));
}

// Only accept an explicit equality. Labels may describe factors in a product,
// but never skip arbitrary prose or evaluate expressions as code.
const factorLabel = /^(?:points?|returns?|repeats?|events?|(?:robot )?arms?|passes|replays?|ms|milliseconds?|s|seconds?|minutes?|hours?|nights?|days?|weeks?|months?|people|nodes?|locations?|blocks?|samples?|trials?|runs?)\s*(?=[+×*/÷=-]|$)/i;
function gap(text: string) {
  return text.replace(/^\s*(?:\\?%|per ?cent\b)/i, '').replace(/\\times\b/g, '×')
    .replace(/\*\*/g, '').replace(/\$\s*$/, '').trim().replace(factorLabel, '').trim();
}

// Evaluate products before sums. Percentages are fractions in products, and
// percentage points in a displayed sum such as 10 + 90 = 100%.
function evaluate(row: string, terms: Num[], ops: string[], result: Num) {
  const percent = result.percent;
  const quantities = terms.map((term) => quantity(row, term)), target = quantity(row, result);
  // Convert only unambiguous time sums and products with a single time factor.
  const timed = quantities.filter((q) => seconds.has(q.measure));
  const scales = new Map<Num, number>();
  const additive = ops.every((op) => op === '+' || op === '-');
  if (additive && terms.some((n) => n.percent) && (!percent || !terms.every((n) => n.percent))) return;
  if (timed.length) {
    if (percent || terms.some((t) => t.percent)) return;
    if (!additive && (timed.length !== 1 || !ops.every((op) => op === '*' || op === '×'))) return;
    const unit = target.measure || timed[0]!.measure;
    if (!seconds.has(unit) || (additive && timed.length !== terms.length)) return;
    for (const q of timed) scales.set(q.n, seconds.get(q.measure)! / seconds.get(unit)!);
  } else if (additive) {
    const units = new Set([...quantities, target].map((q) => q.measure).filter(Boolean));
    if (units.size > 1) return;
  }
  if (target.scale !== 1 || quantities.some((q) => q.scale !== 1)) return;
  const points = additive && percent;
  const value = (n: Num) => n.n * (scales.get(n) ?? 1) / (n.percent && !points ? 100 : 1);
  let sum = 0, product = value(terms[0]!) * (terms[0]!.sign || 1);
  for (const [i, op] of ops.entries()) {
    const v = value(terms[i + 1]!);
    if (op === '+' || op === '-') {
      sum += product;
      product = op === '+' ? v : -v;
    } else if (op === '/' || op === '÷') product /= v;
    else product *= v;
  }
  return (sum + product) * (percent && !points ? 100 : 1);
}

/** Map result offsets to the arithmetic we reproduced. A contrary result
 * must not pass just because its digits also occur in an input. */
export function calculations(text: string, conflicts?: Map<number, string>, resultsOnly = false) {
  const found = new Map<number, string>();
  for (const line of text.matchAll(/[^\n]+/g)) {
    const row = line[0];
    if (!row.includes('=')) continue;
    const nums = numbersIn(row, true);
    const between = (i: number) => gap(row.slice(nums[i - 1]!.at + nums[i - 1]!.text.length, nums[i]!.at));
    for (let i = 2; i < nums.length; i++) {
      const z = nums[i]!, eq = between(i);
      if (!/^=\s*(?:[+-]|about|approximately)?$/.test(eq) || z.below) continue;
      const ops: string[] = [];
      let start = i - 1;
      while (start) {
        const op = between(start);
        if (!/^[-+×*/÷]$/.test(op)) break;
        ops.push(op);
        start--;
      }
      if (!ops.length) continue;
      const terms = nums.slice(start, i), first = terms[0]!, end = z.at + z.text.length;
      const startAt = first.sign ? row.slice(0, first.at).search(/[+-]\s*$/) : first.at;
      const prefix = row.slice(0, startAt).trimEnd().replace(/(?:\*\*)?\$?$/, '').trimEnd();
      // Don't accept a trailing fragment of an unsupported expression.
      if (/[-+×*/÷^=\d.]$|\\times$/.test(prefix) || terms.some((t) => t.below) ||
          /^\s*(?:\\?%)?\s*(?:[-+×*/÷^=]|\\times\b)\s*[\d$(]/.test(row.slice(end))) continue;
      const value = evaluate(row, terms, ops.reverse(), z);
      if (value === undefined) continue;
      const suffix = /^\s*(?:ms|milliseconds?|s|seconds?|minutes?|hours?|days?|weeks?)\b/i.exec(row.slice(end))?.[0] ?? '';
      const expr = row.slice(startAt - Number(row[startAt - 1] === '$'), end + suffix.length).replace(/\*\*|\\(?=%)/g, '') + (z.percent ? '%' : '');
      const right = (v: number | undefined) => v !== undefined && Number.isFinite(v) && Math.abs(v - (eq.endsWith('-') ? -z.n : z.n)) <= 0.5 * 10 ** -z.places + 1e-9;
      // "The parts - 2 + 3 = 5": after words, a dash that stands apart from the number is no minus sign.
      const dash = first.sign < 0 && /^-\s/.test(row.slice(startAt)) && /\p{L}[)"*]*$/u.test(prefix);
      if (!right(value) && !(dash && right(evaluate(row, [{ ...first, sign: 0 }, ...terms.slice(1)], ops, z)))) {
        conflicts?.set(line.index + z.at, expr);
        continue;
      }
      found.set(line.index + z.at, expr);
      if (!resultsOnly && first.percent && first.n === 100 && z.percent && ops.every((op) => op === '-')) found.set(line.index + first.at, expr);
    }
  }
  for (const [at, says] of logarithms(text, conflicts)) if (!resultsOnly || !found.has(at)) found.set(at, says);
  return found;
}

const LOGS = /\\?\b(?:ln|log)\s*\(\s*(0?\.\d+)\s*\)\s*(?:÷|\/|\}\s*\{)\s*\\?(?:ln|log)\s*\(\s*(0?\.\d+)\s*\)[^\d=≈~|]{0,20}(?:=|≈|~|\\approx)\s*(\d+(?:\.\d+)?)(?![\d.]*\d)/dg;
/** How many trials without a failure show a rate: ln(0.05) ÷ ln(0.99) ≈ 299. Also the same numbers for other rates in the same paragraph, "for 98% it is about 149". */
function logarithms(text: string, conflicts?: Map<number, string>): Map<number, string> {
  const found = new Map<number, string>(); if (!/\b(?:ln|log)\s*\(/.test(text)) return found;
  for (const line of text.matchAll(/(?:[^\n]|\n(?!\s*\n))+/g)) {
    const right = new Map<number, string>(), risks = new Set<number>();
    for (const m of line[0].matchAll(LOGS)) {
      const [a, b, z] = [Number(m[1]), Number(m[2]), Number(m[3])] as [number, number, number], value = Math.log(a) / Math.log(b), at = line.index + m.indices![3]![0], says = `ln(${m[1]}) ÷ ln(${m[2]}) ≈ ${m[3]}`;
      if (Math.ceil(value - 1e-9) !== z && Math.abs(value - z) > 0.5 * 10 ** -(m[3]!.split('.')[1]?.length ?? 0) + 1e-9) { conflicts?.set(at, says); continue; }
      found.set(at, says); right.set(a, says).set(b, says); if (z >= 100) right.set(z, says); risks.add(a);
    }
    if (!risks.size) continue;
    const nums = numbersIn(line[0], true), rates = nums.filter((n) => n.percent && n.n > 50 && n.n < 100).map((n) => n.n / 100);
    for (const n of nums) {
      const at = line.index + n.at, own = [...right].find(([x]) => Math.abs(x - n.n / (n.percent ? 100 : 1)) < 1e-9)?.[1]; if (found.has(at) || conflicts?.has(at)) continue;
      const rate = own || n.percent || n.places || n.n < 100 ? undefined : rates.find((r) => [...risks].some((a) => Math.ceil(Math.log(a) / Math.log(r) - 1e-9) === n.n));
      if (own) found.set(at, own); else if (rate) found.set(at, `ln(${[...risks][0]}) ÷ ln(${rate}) ≈ ${n.n}`);
    }
  }
  return found;
}

/** A failed equality is not supporting evidence when another step repeats its result. */
export function inputQuantities(text: string) {
  const source = normalizeNumbers(text).replace(/\bTotal(?=\d)/gi, 'Total ');
  const conflicts = new Map<number, string>(), sums = calculations(source, conflicts);
  return numbersIn(source, true).map((n) => ({
    ...quantity(source, n), calculation: sums.get(n.at), conflict: conflicts.get(n.at),
  }));
}

/** Trace a share of a supplied budget. Require both the named expense and
 * an explicit duration before extending an annual figure over the project. */
export function budgetShare(claim: ReturnType<typeof quantity>, inputs: ReturnType<typeof inputQuantities>) {
  if (claim.unit !== '$' || claim.scale !== 1 || claim.sign || claim.n.below ||
      claim.observation || claim.identifier || claim.estimate) return;
  const share = /\$([\d,]+)\s*[÷/]\s*\$([\d,]+)\s*=\s*[\d.]+%\s+of (?:the )?total\b/i.exec(claim.said);
  if (!share) return;
  const dollars = (v: string) => Number(v.replace(/,/g, ''));
  const eligible = (q: typeof inputs[number]) => q.unit === '$' && !q.conflict && q.scale === 1 &&
    !q.estimate && !q.n.below && !q.sign && !q.identifier && !q.observation;
  const total = inputs.find((q) => eligible(q) && q.n.n === dollars(share[2]!) &&
    /\b(?:grand total|total(?: request| budget)?)\s*(?:is|of|:)?\s*(?:\$[\d,]+\/year or )?\$$/i.test(q.said.slice(0, q.pos)));
  if (!total) return;
  if (claim.pos === share.index + share[0].lastIndexOf('$') + 1) return { source: total.said.trim() };
  if (claim.pos !== share.index + 1) return;
  const years = /^\s*over (two|three|four|five|[2-9]) years\b/.exec(total.said.slice(total.pos + total.n.text.length))?.[1];
  if (!years) return;
  const count = Number(years) || ['two', 'three', 'four', 'five'].indexOf(years) + 2;
  const label = claim.said.slice(0, share.index).trim().replace(/\s+(?:is|accounts for|represents)(?: only)?$/, '');
  if (!/^[a-z][a-z -]{2,48}$/.test(label)) return;
  const annual = inputs.find((q) => eligible(q) && q.n.n * count === claim.n.n &&
    q.said.slice(q.pos + q.n.text.length).trimStart().startsWith(label + ' per year'));
  if (annual) return { calculation: '$' + annual.n.text + ' × ' + count + ' = $' + claim.n.text,
    source: annual.said.trim() + ' · ' + total.said.trim() };
}
