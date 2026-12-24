// LaTeX documents. A program makes the PDF, in a box where the document can reach none of the person's files,
// and compares quotes and references with the files the step was given.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { find, run } from '../agents/process.ts';
import { PDF_MADE, REFERENCES } from '../shared/plan.ts';
import { isPdf, isPicture, Plain, type Result } from '../shared/types.ts';
import { finder, type Source } from './checks.ts';
import { box } from './files.ts';

const LONGEST = 180_000;
/** The folder of the figures, beside the document here and in the person's project, so the file makes the same pages in both. */
const FIGURES = 'figures';
/** Points something may stick out before a reader would notice. */
const OFF = 20;
export async function needTectonic(): Promise<string> {
  const at = await find('tectonic');
  if (!at) throw new Plain('Making a PDF needs Tectonic, a free LaTeX program. To install it, open Terminal and run: brew install tectonic');
  return at;
}

/** Makes the PDF. A problem in the document is a result, so the agent can correct it. The other files may hold a class, a style or references. */
export async function makePdf(tex: string, others: Source[], signal: AbortSignal): Promise<{ result: Result; pdf?: Buffer }> {
  const program = realpathSync(await needTectonic()), cache = process.env.TECTONIC_CACHE_DIR ?? join(homedir(), 'Library/Caches/Tectonic');
  const no = (reason: string, quote?: string) => ({ result: { check: PDF_MADE, by: 'program' as const, pass: false, reason, ...(quote ? { quote } : {}) } });
  mkdirSync(cache, { recursive: true });
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'trellis-tex-')));
  try {
    mkdirSync(join(dir, FIGURES));
    for (const f of others) { if (!isPdf(f.file) && !isPicture(f.file)) writeFileSync(join(dir, f.file), f.text); for (const x of f.figures ?? []) for (const name of [x.file, x.was]) if (name) writeFileSync(join(dir, name), x.data); }
    writeFileSync(join(dir, 'document.tex'), tex);
    const late = AbortSignal.timeout(LONGEST); let err = '';
    try { ({ err } = await run('sandbox-exec', ['-p', box([dir, realpathSync(cache), program], true), program, '-X', 'compile', '--untrusted', '--keep-logs', 'document.tex'], { cwd: dir, signal: AbortSignal.any([signal, late]) })); }
    catch (e) { if (late.aborted && !signal.aborted) return no('Making the PDF took more than three minutes, so it was stopped.'); throw e; }
    const read = (f: string) => { try { return readFileSync(join(dir, f), 'latin1'); } catch { return ''; } }, log = Buffer.from(read('document.log'), 'latin1').toString('utf8');
    if (!existsSync(join(dir, 'document.pdf'))) {
      const said = [...err.matchAll(/^error: (.*)$/gm)].map((m) => m[1]!).filter((l) => !/^halted on|^something bad/.test(l)), line = Number(/document\.tex:(\d+)/.exec(said[0] ?? '')?.[1]);
      if (/fetch|network|dns|connect|download/i.test(err) && !line) throw new Plain('Tectonic could not download a LaTeX package it needs. Check your internet connection and run the step again.');
      return no(`LaTeX stopped with this message: ${(said[0] ?? 'no reason was given').replace(/^document\.tex:(\d+): /, 'line $1: ')}.`, line ? tex.split('\n')[line - 1]?.trim().slice(0, 300) : undefined);
    }
    const flat = log.replace(/\n/g, ''); // the log breaks lines in the middle of words
    const lost = [...new Set([...flat.matchAll(/(Citation|Reference) [`']([^'`]+)' on page \d+ ?undefined/g)].map((m) => m[2]!))], blank = /* text in nullfont is only measured, never printed */ [...new Set([...flat.matchAll(/Missing character: There is no (\S+)(?: \([^)]*\))? in font (?!nullfont)/g)].map((m) => m[1]!))];
    if (lost.length) return no(`It refers to ${lost.slice(0, 5).join(', ')}, which ${lost.length === 1 ? 'is' : 'are'} not defined in the document.`);
    if (blank.length) return no(`These letters or signs would be missing from the pages, because the font does not have them: ${blank.slice(0, 10).join(' ')}. Use another font or other signs.`);
    const off = [...flat.matchAll(/Overfull \\([hv])box \((\d+(?:\.\d+)?)pt too (?:wide|high)\)(?: in \w+ at lines (\d+)| detected at line (\d+)|)/g)].map((m) => ({ far: Number(m[2]), line: Number(m[3] ?? m[4]) || 0 })).filter((m) => m.far > OFF).sort((a, b) => b.far - a.far);
    if (off[0]) return { pdf: readFileSync(join(dir, 'document.pdf')), result: { check: PDF_MADE, by: 'program', pass: false, reason: `Something runs ${Math.round(off[0].far * 0.35)} mm over the edge of its place on the page${off.length > 1 ? `, and so do ${off.length - 1} more` : ''}. Shorten it, or let it break or shrink.`, ...(off[0].line && tex.split('\n')[off[0].line - 1]?.trim() ? { quote: tex.split('\n')[off[0].line - 1]!.trim().slice(0, 300) } : {}) } };
    const pages = Number(/Output written on document\.\w+ \((\d+) page/.exec(flat)?.[1]);
    return { pdf: readFileSync(join(dir, 'document.pdf')), result: { check: PDF_MADE, by: 'program', pass: true, reason: pages ? `It has ${pages} ${pages === 1 ? 'page' : 'pages'}.` : 'The PDF was made.' } };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** The files a document shows, under the names it calls them by. They are saved with it. */
export const shows = (tex: string, sources: Source[]): Record<string, Buffer> => Object.fromEntries(sources.flatMap((s) => s.figures ?? []).flatMap((x) => [x.file, ...(x.was ? [x.was] : [])].filter((f) => new RegExp(`\\{\\s*${f.replace(/\.\w+$/, '').replace(/[.\\]/g, '\\$&')}(?:\\.\\w+)?\\s*\\}`).test(withoutComments(tex))).map((f) => [f, x.data])));

/** Which file each cited work comes from, as the document says in lines such as: % file smith2020 = Smith 2020.pdf */
const origins = (tex: string) => new Map([...tex.matchAll(/^[ \t]*%+[ \t]*file[ \t]+(\S+)[ \t]*=[ \t]*(.+?)[ \t]*$/gm)].map((m) => [m[1]!, m[2]!.replace(/(\.pdf)\.txt$/i, '$1')]));
const source = (sources: Source[], file?: string) => sources.find((s) => s.file.toLowerCase() === file?.toLowerCase());
/** The source with this key, in a list the step was given. */
const listed = (sources: Source[], key: string) => sources.find((s) => s.entry?.key === key);
const withoutComments = (tex: string) => tex.replace(/(?<!\\)%.*$/gm, '');

const letters = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

/** The words as a reader sees them. */
export function detex(s: string): string {
  let out = s; for (let i = 0; i < 3; i++) out = out.replace(/\\(?:emph|text|textit|textbf|textsc|textrm|texttt|textsf|textup|textmd|textnormal|mbox|hbox|underline|mathrm|mathbf|mathit|mathsf|mathtt|mathcal|operatorname|alert|structure|enquote)\s*\{([^{}]*)\}/g, '$1');
  return out.replace(/\\(?:ldots|dots|textellipsis)(?:\{\}|(?![a-zA-Z]))/g, '…').replace(/\\([%&$#_])/g, '$1').replace(/``|''/g, '"').replace(/~|\\[, ;:]/g, ' ').replace(/-{2,3}/g, '-').replace(/[{}$]/g, '');
}

/** Reads a balanced `{...}` group starting at `start` (ignoring leading whitespace). */
function takeGroup(s: string, start: number): { content: string; end: number } | null {
  let i = start;
  while (i < s.length && /\s/.test(s[i]!)) i++;
  if (s[i] !== '{') return null;
  let depth = 0, j = i;
  for (; j < s.length; j++) {
    if (s[j] === '\\' && j + 1 < s.length) { j++; continue; }
    if (s[j] === '{') depth++;
    else if (s[j] === '}') { depth--; if (depth === 0) return { content: s.slice(i + 1, j), end: j + 1 }; }
  }
  return null;
}

/** Reads an optional `[...]` or `(...)` argument at `start`. */
function takeOpt(s: string, start: number, open: '[' | '(' = '['): { content: string; end: number } | null {
  const close = open === '[' ? ']' : ')';
  let i = start;
  while (i < s.length && /\s/.test(s[i]!)) i++;
  if (s[i] !== open) return null;
  let depth = 0, j = i;
  for (; j < s.length; j++) {
    if (s[j] === '\\' && j + 1 < s.length) { j++; continue; }
    if (s[j] === open) depth++;
    else if (s[j] === close) { depth--; if (depth === 0) return { content: s.slice(i + 1, j), end: j + 1 }; }
  }
  return null;
}

/** Replaces a LaTeX command that takes `drop` discarded groups and optionally keeps one body group (`keepIndex`, 0-based). */
function replaceCmd(s: string, re: RegExp, totalArgs: number, keepIndex = -1, allowOpt = true, allowParen = false): string {
  let out = '', at = 0;
  re.lastIndex = 0;
  for (let m; (m = re.exec(s));) {
    out += s.slice(at, m.index);
    let pos = m.index + m[0].length;
    if (allowOpt) { for (let o; (o = takeOpt(s, pos, '['));) pos = o.end; }
    if (allowParen) { for (let o; (o = takeOpt(s, pos, '('));) pos = o.end; }
    let kept = '';
    let ok = true;
    for (let k = 0; k < totalArgs; k++) {
      if (allowOpt) { for (let o; (o = takeOpt(s, pos, '['));) pos = o.end; }
      const g = takeGroup(s, pos);
      if (!g) {
        // Handle unbraced control sequence argument like \setlength\itemsep{0.7em}
        const bare = /^\s*\\[a-zA-Z@]+/.exec(s.slice(pos));
        if (bare && k !== keepIndex) { pos += bare[0].length; continue; }
        ok = false; break;
      }
      if (k === keepIndex) kept = g.content;
      pos = g.end;
    }
    if (!ok) { out += m[0]; at = m.index + m[0].length; }
    else { out += kept; at = pos; re.lastIndex = pos; }
  }
  return out + s.slice(at);
}

const SYMBOLS: [RegExp, string][] = [
  [/\\times(?![a-zA-Z])/g, '×'], [/\\pm(?![a-zA-Z])/g, '±'], [/\\mp(?![a-zA-Z])/g, '∓'],
  [/\\leq?(?![a-zA-Z])/g, '≤'], [/\\geq?(?![a-zA-Z])/g, '≥'], [/\\neq?(?![a-zA-Z])/g, '≠'],
  [/\\approx(?![a-zA-Z])/g, '≈'], [/\\equiv(?![a-zA-Z])/g, '≡'], [/\\propto(?![a-zA-Z])/g, '∝'],
  [/\\sim(?![a-zA-Z])/g, '~'], [/\\cdot(?![a-zA-Z])/g, '·'], [/\\in(?![a-zA-Z])/g, '∈'],
  [/\\sum(?![a-zA-Z])/g, '∑'], [/\\prod(?![a-zA-Z])/g, '∏'], [/\\int(?![a-zA-Z])/g, '∫'], [/\\partial(?![a-zA-Z])/g, '∂'],
  [/\\(?:to|rightarrow)(?![a-zA-Z])/g, '→'], [/\\leftarrow(?![a-zA-Z])/g, '←'], [/\\leftrightarrow(?![a-zA-Z])/g, '↔'],
  [/\\infty(?![a-zA-Z])/g, '∞'], [/\\mu(?![a-zA-Z])/g, 'µ'], [/\\alpha(?![a-zA-Z])/g, 'α'], [/\\beta(?![a-zA-Z])/g, 'β'],
  [/\\gamma(?![a-zA-Z])/g, 'γ'], [/\\delta(?![a-zA-Z])/g, 'δ'], [/\\Delta(?![a-zA-Z])/g, 'Δ'], [/\\sigma(?![a-zA-Z])/g, 'σ'],
  [/\\Sigma(?![a-zA-Z])/g, 'Σ'], [/\\theta(?![a-zA-Z])/g, 'θ'], [/\\eta(?![a-zA-Z])/g, 'η'], [/\\rho(?![a-zA-Z])/g, 'ρ'],
  [/\\varepsilon(?![a-zA-Z])/g, 'ε'], [/\\epsilon(?![a-zA-Z])/g, 'ε'], [/\\Omega(?![a-zA-Z])/g, 'Ω'],
  [/\\tau(?![a-zA-Z])/g, 'τ'], [/\\lambda(?![a-zA-Z])/g, 'λ'], [/\\omega(?![a-zA-Z])/g, 'ω'], [/\\pi(?![a-zA-Z])/g, 'π'],
];

/** Whether a fraction numerator/denominator needs parentheses when written inline. */
function needsMathParens(text: string): boolean {
  const s = text.trim();
  if (!s) return false;
  if (s.startsWith('(') && s.endsWith(')')) {
    let depth = 0, wraps = true;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '(') depth++;
      else if (s[i] === ')') { depth--; if (depth === 0 && i < s.length - 1) { wraps = false; break; } }
    }
    if (wraps && depth === 0) return false;
  }
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (ch === '(' || ch === '[') depth++;
    else if ((ch === ')' || ch === ']') && depth > 0) depth--;
    else if (depth === 0 && /[\s+\-−×·/*=<>≤≥]/.test(ch)) return true;
  }
  return false;
}

/** Formats `\frac{num}{den}` (and `\dfrac`/`\tfrac`) and `\sqrt[n]{x}` cleanly without leaving raw commands. */
function renderMathCommands(s: string): string {
  // Replace \frac / \dfrac / \tfrac recursively
  const fracRe = /\\(?:d|t)?frac\b/g;
  let out = '', at = 0;
  for (let m; (m = fracRe.exec(s));) {
    out += s.slice(at, m.index);
    const g1 = takeGroup(s, m.index + m[0].length);
    const g2 = g1 ? takeGroup(s, g1.end) : null;
    if (!g1 || !g2) { out += m[0]; at = m.index + m[0].length; continue; }
    const num = cleanInline(g1.content).trim(), den = cleanInline(g2.content).trim();
    const numP = needsMathParens(num), denP = needsMathParens(den);
    const left = numP ? `(${num})` : num, right = denP ? `(${den})` : den;
    out += numP || denP ? `${left} / ${right}` : `${left}/${right}`;
    at = g2.end;
    fracRe.lastIndex = at;
  }
  s = out + s.slice(at);

  // Replace \sqrt[n]{x} and \sqrt{x}
  const sqrtRe = /\\sqrt\b/g;
  out = ''; at = 0;
  for (let m; (m = sqrtRe.exec(s));) {
    out += s.slice(at, m.index);
    let pos = m.index + m[0].length;
    const deg = takeOpt(s, pos, '[');
    if (deg) pos = deg.end;
    const g = takeGroup(s, pos);
    if (!g) { out += m[0]; at = m.index + m[0].length; continue; }
    const body = cleanInline(g.content).trim();
    out += deg ? `root(${cleanInline(deg.content).trim()}, ${body})` : needsMathParens(body) ? `√(${body})` : `√${body}`;
    at = g.end;
    sqrtRe.lastIndex = at;
  }
  return out + s.slice(at);
}

const ZERO_ARG_FMT = /\\(?:tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge|bfseries|mdseries|itshape|slshape|scshape|upshape|rmfamily|sffamily|ttfamily|normalfont|bf|it|rm|tt|sc|sf|centering|raggedright|raggedleft|noindent|indent|maketitle|tableofcontents|pause|newpage|clearpage|cleardoublepage|pagebreak|linebreak|hfill|vfill|toprule|midrule|bottomrule|hline|protect|relax|leavevmode|strut|medskip|bigskip|smallskip|onslide|only|uncover|visible|invisible)\b/g;

/** Cleans inline LaTeX commands into plain readable text without disturbing cell values or citations. */
function cleanInline(tex: string): string {
  let s = withoutComments(tex);
  // Commands that discard 2 args (e.g. \setlength\itemsep{0.7em}, \setbeamercolor{...}{...}, \renewcommand{\arraystretch}{1.2})
  s = replaceCmd(s, /\\(?:setlength|addtolength|setcounter|addtocounter|setbeamer(?:color|font|template)|renewcommand\*?|newcommand\*?|providecommand\*?|DeclareRobustCommand\*?)\b/g, 2, -1);
  // Commands that discard 1 arg and keep 2nd (\textcolor{red}{text}, \href{url}{label}, \scalebox{0.9}{text})
  s = replaceCmd(s, /\\(?:textcolor|href|scalebox)\b/g, 2, 1);
  // \resizebox{w}{h}{content} -> keep 3rd arg
  s = replaceCmd(s, /\\resizebox\b/g, 3, 2);
  // \multirow{n}{w}{content} -> keep 3rd arg
  s = replaceCmd(s, /\\multirow\b/g, 3, 2);
  // \multicolumn{n}{align}{content} (when appearing outside table parser) -> keep 3rd arg
  s = replaceCmd(s, /\\multicolumn\b/g, 3, 2);
  // \makecell[align]{a \\ b} -> keep content with line breaks flattened
  s = replaceCmd(s, /\\makecell\b/g, 1, 0);
  // Commands that discard 1 arg (\vspace{1.5em}, \hspace{...}, \color{...}, \label{...}, \cmidrule(lr){1-2}, \cline{1-2}, etc.)
  s = replaceCmd(s, /\\(?:vspace\*?|hspace\*?|color|label|cmidrule|cline|usebeamercolor|usebeamerfont|setbeamercovered|setbeamersize|pagestyle|thispagestyle|hypersetup|captionsetup|sisetup|geometry|linespread|setstretch|addvspace|phantom|vphantom|hphantom)\b/g, 1, -1, true, true);
  // \addlinespace[4pt] or bare \addlinespace
  s = s.replace(/\\addlinespace(?:\[[^\]]*\])?/g, ' ');
  // \url{...} -> keep content
  s = replaceCmd(s, /\\url\b/g, 1, 0);
  // Citations, cross-references (rendered by label key without fabricating numbers), and figures
  s = s.replace(/\\includegraphics(?:\[[^\]]*\])?\{([^}]*)\}/g, '(figure $1)');
  s = s.replace(/~?\\[a-zA-Z]*cite[a-zA-Z]*\*?(?:\[[^\]]*\])*\{([^}]*)\}/g, ' [$1]');
  s = s.replace(/~?\\(?:eq|page|auto|c|C|name)?ref\*?\{([^}]*)\}/g, ' [$1]');
  // Math sizing prefixes and fractions/roots
  s = s.replace(/\\(?:left|right)\./g, '');
  s = s.replace(/\\(?:left|right|big|Big|bigg|Bigg)[lrm]?(?=[()[\]|\\])/g, '');
  s = renderMathCommands(s);
  // Spacing & style switches
  s = s.replace(/\\(?:quad|qquad|enspace|thinspace)\b/g, ' ');
  s = s.replace(ZERO_ARG_FMT, ' ');
  for (const [re, sym] of SYMBOLS) s = s.replace(re, sym);
  // Clean unbraced \vspace 1.5em / \hspace 1em edge cases
  s = s.replace(/\\[vh]space\*?\s+-?\d+(?:\.\d+)?(?:em|ex|pt|cm|mm|in|bp|pc|dd|cc|sp)\b/g, ' ');
  return detex(s);
}

/** Splits a string on a top-level delimiter (outside `{...}`). */
function splitTop(s: string, sep: RegExp): string[] {
  const parts: string[] = [];
  let depth = 0, last = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && i + 1 < s.length) {
      if (depth === 0) {
        sep.lastIndex = i;
        const m = sep.exec(s);
        if (m && m.index === i) { parts.push(s.slice(last, i)); last = i + m[0].length; i = last - 1; continue; }
      }
      i++; continue;
    }
    if (s[i] === '{') depth++;
    else if (s[i] === '}' && depth > 0) depth--;
    else if (depth === 0) {
      sep.lastIndex = i;
      const m = sep.exec(s);
      if (m && m.index === i) { parts.push(s.slice(last, i)); last = i + m[0].length; i = last - 1; }
    }
  }
  parts.push(s.slice(last));
  return parts;
}

/** Converts a LaTeX tabular body into a clean GFM Markdown table while preserving every cell value. */
function renderLatexTable(body: string): string {
  const rawRows = splitTop(withoutComments(body), /\\\\(?:\s*\[[^\]]*\])?/g);
  const rows: string[][] = [];
  for (const rawRow of rawRows) {
    // Strip rule-only commands from row edges before splitting columns
    const stripped = replaceCmd(rawRow, /\\(?:cmidrule|cline)\b/g, 1, -1, true, true)
      .replace(/\\(?:toprule|midrule|bottomrule|hline)\b|\\addlinespace(?:\[[^\]]*\])?/g, '')
      .trim();
    if (!stripped) continue;
    const rawCells = splitTop(stripped, /(?<!\\)&/g);
    const cells: string[] = [];
    for (const rawCell of rawCells) {
      let span = 1, cellSrc = rawCell.trim();
      const mc = /^\\multicolumn\s*\{(\d+)\}\s*\{[^{}]*\}\s*/.exec(cellSrc);
      if (mc) {
        span = Math.max(1, Number(mc[1]));
        const g = takeGroup(cellSrc, mc[0].length);
        if (g) cellSrc = g.content + cellSrc.slice(g.end);
      }
      const cleaned = cleanInline(cellSrc.replace(/\\\\(?:\[[^\]]*\])?/g, ' ')).replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim();
      cells.push(cleaned);
      for (let k = 1; k < span; k++) cells.push('');
    }
    if (cells.some((c) => c.length > 0)) rows.push(cells);
  }
  if (!rows.length) return '';
  const width = Math.max(...rows.map((r) => r.length));
  const pad = (r: string[]) => Array.from({ length: width }, (_, i) => r[i] ?? '');
  const head = pad(rows[0]!);
  const rest = rows.slice(1).map(pad);
  return `\n\n| ${head.join(' | ')} |\n| ${head.map(() => '---').join(' | ')} |${rest.length ? `\n${rest.map((r) => `| ${r.join(' | ')} |`).join('\n')}` : ''}\n\n`;
}

/** Converts LaTeX environments and formatting into clean Markdown/text for Evidence view while preserving headings, table values, quotes, and numbers. */
export function readableTex(tex: string): string {
  let s = withoutComments(tex);
  // 1. Convert tabular environments to Markdown tables first
  const tabRe = /\\begin\{(tabular\*?|tabularx|tabulary|longtable|array)\}/g;
  let built = '', at = 0;
  for (let m; (m = tabRe.exec(s));) {
    const env = m[1]!;
    let pos = m.index + m[0].length;
    // Skip optional position [t] and width/column spec groups (tabular*/tabularx/tabulary take 2 groups; others take 1)
    const specGroups = env === 'tabular*' || env === 'tabularx' || env === 'tabulary' ? 2 : 1;
    for (let o; (o = takeOpt(s, pos, '['));) pos = o.end;
    for (let k = 0; k < specGroups; k++) {
      for (let o; (o = takeOpt(s, pos, '['));) pos = o.end;
      const g = takeGroup(s, pos);
      if (g) pos = g.end;
    }
    const endTag = `\\end{${env}}`;
    const endAt = s.indexOf(endTag, pos);
    if (endAt < 0) break;
    built += s.slice(at, m.index) + renderLatexTable(s.slice(pos, endAt));
    at = endAt + endTag.length;
    tabRe.lastIndex = at;
  }
  s = built + s.slice(at);

  // 2. Beamer frames, blocks, columns, and section headings
  s = s.replace(/\\begin\{frame\}(?:\[[^\]]*\])?(?:\s*\{([^{}]*)\})?/g, (_, t: string | undefined) => (t?.trim() ? `\n\n### ${t.trim()}\n\n` : '\n\n'));
  s = s.replace(/\\begin\{(?:alert|example)?block\}\s*\{([^{}]*)\}/g, (_, t: string) => `\n\n**${t.trim()}**\n\n`);
  s = s.replace(/\\begin\{(?:column|minipage)\}(?:\[[^\]]*\])?\s*\{[^{}]*\}/g, '\n\n');
  s = s.replace(/\\(?:begin|end)\{[^}]*\}(?:\[[^\]]*\])?/g, '\n');
  s = s.replace(/\\(?:sub)*(?:section|paragraph)\*?\{([^{}]*)\}/g, '\n\n### $1\n\n');
  s = s.replace(/\\frametitle\{((?:[^{}]|\{[^{}]*\})*)\}/g, '\n\n### $1\n\n');
  s = s.replace(/\\(?:title|subtitle|framesubtitle|caption)\{((?:[^{}]|\{[^{}]*\})*)\}/g, '\n\n$1\n\n');

  // 3. List items and paragraph/line breaks
  s = s.replace(/\\item\s*\[([^\]]*)\]/g, '\n- **$1** ');
  s = s.replace(/\\item\b/g, '\n- ');
  s = s.replace(/\\par\b/g, '\n\n');
  s = s.replace(/\\\\(?:\s*\[[^\]]*\])?/g, '\n');

  // 4. Clean inline LaTeX commands line-by-line (preserving Markdown table rows intact)
  const lines = s.split('\n').map((line) => {
    if (/^\s*\|.*\|\s*$/.test(line)) return line.trim();
    return cleanInline(line).replace(/[ \t]{2,}/g, ' ').trim();
  });
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Finds each ``quoted words''~\cite{key} in the document. Returns the words with the file they should be in. */
export function texQuotes(tex: string, sources: Source[] = []): { words: string; name: string; file?: string }[] {
  const from = origins(tex);
  return [...withoutComments(tex).matchAll(/(?:``((?:(?!``|'')[\s\S]){2,2000})''|\\enquote\{([^{}]{2,2000})\}|[“"]([^“”"]{2,2000})[”"])[.,;]?[~\s]*(?:\\footnote\{)?\\[a-zA-Z]*cite[a-zA-Z]*\*?(?:\[[^\]]*\]){0,2}\{([^}]+)\}/g)]
    .map((m) => { const keys = m[4]!.split(',').map((k) => k.trim()); return { words: detex(m[1] ?? m[2] ?? m[3]!), name: keys[0]!, file: keys.map((k) => from.get(k) ?? listed(sources, k)?.file).find(Boolean) }; });
}

/** A work can be cited only if its title is in a file the step was given, or if it is in a .bib file the person provided. */
export function checkReferences(tex: string, sources: Source[]): Result {
  const base = { check: REFERENCES, by: 'program' as const }, no = (reason: string, quote?: string) => ({ ...base, pass: false, reason, ...(quote ? { quote } : {}) }), body = withoutComments(tex), from = origins(tex);
  const lists = [...body.matchAll(/\\(?:bibliography|addbibresource)(?:\[[^\]]*\])?\{([^}]*)\}/g)].flatMap((m) => m[1]!.split(',')).map((f) => `${f.trim().replace(/\.bib$/, '')}.bib`);
  for (const f of lists) if (!source(sources, f)) return no(`It takes references from ${f}, which this step was not given.`);
  const items = [...body.matchAll(/\\bibitem\s*(?:\[(?:[^\][]|\{[^}]*\})*\])?\s*\{([^}]+)\}([\s\S]*?)(?=\\bibitem|\\end\{thebibliography\}|$)/g)];
  let known = 0;
  for (const [, key, entry] of items) {
    const k = key!.trim(), file = from.get(k) ?? listed(sources, k)?.file, src = source(sources, file), title = /\\(?:emph|textit)\s*\{((?:[^{}]|\{[^{}]*\})+)\}/.exec(entry!)?.[1], text = detex(entry!).replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!file) return no(`It does not say which of your files ${key} comes from.`, text);
    if (!src) return no(`It says ${key} comes from ${file}, which this step was not given.`, text);
    if (!title) return no(`The title of ${key} is not marked, so it could not be looked up.`, text);
    if (finder(src)(detex(title).replace(/[.,]\s*$/, '')) === undefined) return no(`This title is not in ${src.file}.`, text);
    const e = src.entry; if (!e) continue;
    const has = letters(text), who = letters(e.authors[0] ?? '').split(/[^\p{L}]+/u).filter((w) => w.length > 1);
    if (e.year && !text.includes(e.year)) return no(`${key} is from ${e.year}, but the reference does not say so.`, text);
    if (who.length && !who.some((w) => has.includes(w))) return no(`The first author of ${key} is ${e.authors[0]}, but the reference does not say so.`, text);
    known++;
  }
  const parts = [...(known ? [`${known} ${known === 1 ? 'reference agrees' : 'references agree'} with what the program looked up: title, first author and year.`] : []), ...(items.length > known ? [`${items.length - known === 1 ? 'The title of 1 reference was' : `The titles of ${items.length - known} references were`} found in your files. Authors, years and journals were not compared.`] : []), ...(lists.length ? [`References come from ${lists.join(' and ')}, which you provided.`] : [])];
  return { ...base, pass: true, reason: parts.join(' ') || 'It lists no references, so there was nothing to compare.', ...(items.length || !lists.length ? { seen: { compared: items.length, of: items.length } } : {}) };
}

/** What a writer of LaTeX has to know, so that a program can do its checks. */
export const texRules = (inputs: Source[], slides = false) => { const bib = inputs.filter((i) => /\.bib$/i.test(i.file)), pdf = inputs.find((i) => isPdf(i.file)), list = inputs.find((i) => i.list), figures = inputs.flatMap((i) => i.figures ?? []); return `Use LaTeX. Write one complete file, from \\documentclass to \\end{document}. A program makes the PDF from it with Tectonic, which works like XeLaTeX and has the usual packages. Type letters such as é directly. Do not use biblatex, commands that need a shell, or ${figures.length ? 'any picture other than the figures named below' : 'pictures from files'}. ${slides ? 'Make slides with the beamer class and aspectratio=169. Give every frame a title, also the first one, as \\begin{frame}{Title}. Each frame must be exactly one page, so use no \\pause, no overlays and no allowframebreaks. Few words, large enough to read from the back of a room. A figure gets a frame of its own: at most width=0.8\\textwidth, height=0.6\\textheight, keepaspectratio, with a caption of one short line in your own words. If there is a list of cited works, put it in a last frame called References.' : 'For slides, use the beamer class.'} Write only the document itself, with no notes about how you made it.
${figures.length ? `
These figures can be used. Include one with \\includegraphics{its path, exactly as given here}, inside a figure environment with a caption that says only what is known about it from the files:
${figures.map((f) => `- ${f.file}: ${f.caption}`).join('\n')}
` : ''}
Rules:
- When you quote a file, copy the words exactly, put them in \`\`...'', and put \\cite{key} right after. A program compares every such quote with its file.
- For each key you quote or list, add one comment line on its own that names the file it comes from, exactly like this: % file smith2020 = ${pdf?.file ?? inputs[0]?.file ?? 'File.md'}${list ? `\n- ${list.file} lists sources. Cite them with their own keys, the words after ##. They need no such comment line. Give title, first author and year as listed. Quote only their title and the lines that begin with >.` : ''}
- ${bib.length ? `Take references from ${bib.map((b) => b.file).join(' and ')} with \\bibliography, and cite only what is in there. If you need to list another work, ` : 'List the works you cite in a thebibliography environment at the end. For each one, '}write a \\bibitem{key} with the title in \\emph{...}, worded exactly as in its file. A program looks for the title in that file, so list only works that your files name. Never add one from memory. If the text cites nothing, leave the list out.`; };
