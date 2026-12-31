// Targeted (marked) revision for Paper and Slides with strict boundary enforcement:
// only the selected passage or slide/region may change; all unselected content must remain unchanged.
import { parseSlideDeck, type SlideDeck } from './slides.ts';
import type { ConsistencyConflict, RegionBox, Result, RevisionTarget } from './types.ts';

export const BOUNDED_EDIT = 'Only the marked passage or slide was changed';
export const REVISION_CONSISTENCY = 'Revised part is consistent with the rest of the document';

export type DocKind = 'paper' | 'slides-tex' | 'slides-deck';

export type ResolvedSpan =
  | { ok: true; start: number; end: number; matched: string; scopeLabel: string; slideIndex?: number }
  | { ok: false; code: 'unsupported' | 'not-found' | 'ambiguous'; reason: string };

/** Locates all `\begin{frame}...\end{frame}` ranges in a Beamer LaTeX document. */
export function texFrameRanges(tex: string): { start: number; end: number; text: string }[] {
  const out: { start: number; end: number; text: string }[] = [];
  const re = /\\begin\{frame\}[\s\S]*?\\end\{frame\}/g;
  for (let m; (m = re.exec(tex));) out.push({ start: m.index, end: m.index + m[0].length, text: m[0] });
  return out;
}

/** Finds exact raw source spans matching `quote` inside `slice`, tolerating collapsed whitespace. */
function findMatches(slice: string, quote: string): { start: number; end: number }[] {
  const trimmed = quote.trim();
  if (!trimmed) return [];
  // 1. Exact literal search first
  const exact: { start: number; end: number }[] = [];
  for (let at = 0; (at = slice.indexOf(trimmed, at)) >= 0; at += Math.max(1, trimmed.length)) {
    exact.push({ start: at, end: at + trimmed.length });
  }
  if (exact.length) return exact;
  // 2. Whitespace-flexible search (e.g. line wraps in Markdown/LaTeX)
  const words = trimmed.split(/\s+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!words.length) return [];
  const flex = new RegExp(words.join('\\s+'), 'g');
  const out: { start: number; end: number }[] = [];
  for (let m; (m = flex.exec(slice));) out.push({ start: m.index, end: m.index + m[0].length });
  return out;
}

/** Puts changes into a text. Each has to name a passage that is there exactly once. lost: those that do not. */
export function applyEdits(text: string, edits: unknown): { text: string; lost: string[]; made: number } {
  const lost: string[] = []; let out = text, made = 0;
  for (const e of Array.isArray(edits) ? edits : []) {
    if (typeof e?.old !== 'string' || typeof e.new !== 'string' || !e.old.trim()) { lost.push(String(e?.old ?? '')); continue; }
    const whole = out.split(e.old); if (whole.length === 2) { out = whole.join(e.new); made++; continue; }
    const at = whole.length > 2 ? [] : findMatches(out, e.old); if (at.length !== 1) { lost.push(e.old); continue; }
    out = out.slice(0, at[0]!.start) + e.new.trim() + out.slice(at[0]!.end); made++;
  }
  return { text: out, lost, made };
}

const TEX_SYM_MAP: Record<string, string> = {
  times: '×', pm: '±', mp: '∓', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠',
  approx: '≈', equiv: '≡', propto: '∝', sim: '~', cdot: '·', in: '∈',
  sum: '∑', prod: '∏', int: '∫', partial: '∂',
  to: '→', rightarrow: '→', leftarrow: '←', leftrightarrow: '↔',
  infty: '∞', mu: 'µ', alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', Delta: 'Δ', sigma: 'σ',
  Sigma: 'Σ', theta: 'θ', eta: 'η', rho: 'ρ', varepsilon: 'ε', epsilon: 'ε', Omega: 'Ω',
  tau: 'τ', lambda: 'λ', omega: 'ω', pi: 'π', ldots: '...', dots: '...', textellipsis: '...',
};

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
const TEX_WRAP_1 = new Set(['emph', 'text', 'textit', 'textbf', 'textsc', 'textrm', 'texttt', 'textsf', 'textup', 'textmd', 'textnormal', 'mbox', 'hbox', 'underline', 'mathrm', 'mathbf', 'mathit', 'mathsf', 'mathtt', 'mathcal', 'operatorname', 'alert', 'structure', 'enquote', 'url', 'makecell', 'title', 'subtitle', 'framesubtitle', 'caption', 'frametitle']);
const TEX_WRAP_2 = new Set(['textcolor', 'href', 'scalebox']);
const TEX_WRAP_3 = new Set(['resizebox', 'multirow', 'multicolumn']);
const TEX_DROP_1 = new Set(['vspace', 'hspace', 'color', 'label', 'cmidrule', 'cline', 'usebeamercolor', 'usebeamerfont', 'setbeamercovered', 'setbeamersize', 'pagestyle', 'thispagestyle', 'hypersetup', 'captionsetup', 'sisetup', 'geometry', 'linespread', 'setstretch', 'addvspace', 'phantom', 'vphantom', 'hphantom']);
const TEX_DROP_2 = new Set(['setlength', 'addtolength', 'setcounter', 'addtocounter', 'setbeamercolor', 'setbeamerfont', 'setbeamertemplate', 'renewcommand', 'newcommand', 'providecommand', 'DeclareRobustCommand']);

function readGroupAt(s: string, pos: number): { open: number; contentStart: number; contentEnd: number; end: number } | null {
  let i = pos;
  while (i < s.length && /\s/.test(s[i]!)) i++;
  if (s[i] !== '{') return null;
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === '\\' && j + 1 < s.length) { j++; continue; }
    if (s[j] === '{') depth++;
    else if (s[j] === '}') { depth--; if (depth === 0) return { open: i, contentStart: i + 1, contentEnd: j, end: j + 1 }; }
  }
  return null;
}

function skipOptAt(s: string, pos: number, open: '[' | '(' = '['): number {
  const close = open === '[' ? ']' : ')';
  let i = pos;
  while (i < s.length && /\s/.test(s[i]!)) i++;
  if (s[i] !== open) return pos;
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === '\\' && j + 1 < s.length) { j++; continue; }
    if (s[j] === open) depth++;
    else if (s[j] === close) { depth--; if (depth === 0) return j + 1; }
  }
  return pos;
}

type TexEnclosure = { outerStart: number; innerStart: number; innerEnd: number; outerEnd: number };

/**
 * Projects realistic LaTeX prose/tables into clean readable text while preserving exact
 * `[rawStart, rawEnd)` character offsets back into the original `.tex` source.
 */
function projectTexWithSpans(source: string, pdf = false): { text: string; starts: number[]; ends: number[]; enclosures: TexEnclosure[] } {
  const chars: string[] = [], starts: number[] = [], ends: number[] = [], enclosures: TexEnclosure[] = [];
  const emit = (str: string, rawStart: number, rawEnd: number) => {
    for (const ch of str) { chars.push(ch); starts.push(rawStart); ends.push(rawEnd); }
  };

  // Restrict to document body when \begin{document} is present so preamble macros never create false ambiguity
  const docBegin = /\\begin\{document\}/.exec(source);
  const scanStart = docBegin ? docBegin.index + docBegin[0].length : 0;
  const bibOrEnd = /\\begin\{thebibliography\}|\\end\{document\}/.exec(source.slice(scanStart));
  const scanEnd = bibOrEnd ? scanStart + bibOrEnd.index : source.length;

  // In a standard numbered bibliography the page shows [1], while
  // Evidence uses [key]. Leave custom labels and cross-references alone.
  const bibliography = pdf ? source.slice(scanEnd).replace(/(?<!\\)%.*$/gm, '') : '';
  const numbers = new Map<string, number>();
  if (bibliography.startsWith('\\begin{thebibliography}') && !/\\bibitem\s*\[/.test(bibliography)) {
    for (const item of bibliography.matchAll(/\\bibitem\s*\{([^}]+)\}/g)) numbers.set(item[1]!.trim(), numbers.size + 1);
  }
  const citation = (m: RegExpExecArray) => {
    const key = m[1]!.trim();
    const ids = /^~?\\cite\{/.test(m[0]) && numbers.size ? key.split(',').map((k) => numbers.get(k.trim())) : [];
    return ' [' + (ids.length && ids.every(Boolean) ? ids.join(', ') : key) + ']';
  };

  const walk = (from: number, to: number, inMath = false) => {
    let i = from;
    while (i < to) {
      const ch = source[i]!;
      // Unescaped % comment -> skip to end of line
      if (ch === '%') {
        const nl = source.indexOf('\n', i);
        i = nl >= 0 && nl < to ? nl + 1 : to;
        continue;
      }
      // Tie + optional citation or cross-reference (matches readableTex: ~?\cite{key} / ~?\ref{key} -> " [key]")
      if (ch === '~') {
        const rest = source.slice(i, to);
        const cm = /^~\\[a-zA-Z]*cite[a-zA-Z]*\*?(?:\[[^\]]*\])*\{([^}]*)\}/.exec(rest)
          ?? /^~\\(?:eq|page|auto|c|C|name)?ref\*?\{([^}]*)\}/.exec(rest);
        if (cm) {
          emit(citation(cm), i, i + cm[0].length);
          i += cm[0].length;
          continue;
        }
        emit(' ', i, i + 1);
        i++;
        continue;
      }
      if (pdf && !inMath && (ch === '-' || ch === "'" || ch === '`')) {
        const punctuation = /^(?:---?|''|``)/.exec(source.slice(i, i + 3));
        if (punctuation) {
          emit(ch === '-' ? '-' : '"', i, i + punctuation[0].length);
          i += punctuation[0].length;
          continue;
        }
      }
      // Inline math $...$
      if (ch === '$' && !inMath) {
        let close = -1;
        for (let j = i + 1; j < to; j++) {
          if (source[j] === '\\' && j + 1 < to) { j++; continue; }
          if (source[j] === '$') { close = j; break; }
        }
        if (close > i) {
          enclosures.push({ outerStart: i, innerStart: i + 1, innerEnd: close, outerEnd: close + 1 });
          walk(i + 1, close, true);
          i = close + 1;
          continue;
        }
      }
      // Superscript markers in math (subscripts keep _ so p_{95} matches detex's p_95; normalizeWithMap unifies p_95 <-> p95)
      if (inMath && ch === '^') { i++; continue; }
      // Balanced grouping braces (record as enclosure so nested subscripts like E_{\text{base}} snap cleanly)
      if (ch === '{') {
        const g = readGroupAt(source, i);
        if (g && g.end <= to) {
          enclosures.push({ outerStart: g.open, innerStart: g.contentStart, innerEnd: g.contentEnd, outerEnd: g.end });
          walk(g.contentStart, g.contentEnd, inMath);
          i = g.end;
          continue;
        }
        i++;
        continue;
      }
      if (ch === '}') { i++; continue; }
      // LaTeX quotes `` and ''
      if ((ch === '`' && source[i + 1] === '`') || (ch === '\'' && source[i + 1] === '\'')) {
        emit('"', i, i + 2);
        i += 2;
        continue;
      }
      // Dashes --- and --
      if (ch === '-' && source[i + 1] === '-') {
        const len = source[i + 2] === '-' ? 3 : 2;
        emit('-', i, i + len);
        i += len;
        continue;
      }
      // Table column separator &
      if (ch === '&') { emit(' ', i, i + 1); i++; continue; }

      // Backslash commands
      if (ch === '\\' && i + 1 < to) {
        const next = source[i + 1]!;
        // Row break \\ with optional [spacing]
        if (next === '\\') {
          let p = i + 2;
          p = skipOptAt(source, p, '[');
          emit(' ', i, p);
          i = p;
          continue;
        }
        // Escaped single characters (\%, \_, \&, \$, \#, \{, \}, \, \; \: \ )
        if ('%&$#_{}'.includes(next)) { emit(next, i, i + 2); i += 2; continue; }
        if (',;: '.includes(next)) { emit(' ', i, i + 2); i += 2; continue; }

        const rest = source.slice(i, to);
        // Citations and cross-references: \cite{...}, \ref{...}, \eqref{...}, etc.
        const citeM = /^\\[a-zA-Z]*cite[a-zA-Z]*\*?(?:\[[^\]]*\])*\{([^}]*)\}/.exec(rest)
          ?? /^\\(?:eq|page|auto|c|C|name)?ref\*?\{([^}]*)\}/.exec(rest);
        if (citeM) {
          emit(citation(citeM), i, i + citeM[0].length);
          i += citeM[0].length;
          continue;
        }
        // \includegraphics[...]{file} -> (figure file)
        const imgM = /^\\includegraphics(?:\[[^\]]*\])?\{([^}]*)\}/.exec(rest);
        if (imgM) {
          emit(`(figure ${imgM[1]!.trim()})`, i, i + imgM[0].length);
          i += imgM[0].length;
          continue;
        }
        // \begin{env} / \end{env}
        const envM = /^\\(begin|end)\{([^}]*)\}/.exec(rest);
        if (envM) {
          const kindEnv = envM[1]!, envName = envM[2]!;
          let p = i + envM[0].length;
          if (kindEnv === 'begin') {
            p = skipOptAt(source, p, '[');
            if (/^(?:tabular\*?|tabularx|tabulary|longtable|array)$/.test(envName)) {
              const specGroups = /^(?:tabular\*|tabularx|tabulary)$/.test(envName) ? 2 : 1;
              for (let k = 0; k < specGroups; k++) {
                p = skipOptAt(source, p, '[');
                const g = readGroupAt(source, p);
                if (g && g.end <= to) p = g.end;
              }
              // Record whole tabular enclosure if matching \end exists
              const endTag = `\\end{${envName}}`;
              const endIdx = source.indexOf(endTag, p);
              if (endIdx >= 0 && endIdx + endTag.length <= to) {
                enclosures.push({ outerStart: i, innerStart: p, innerEnd: endIdx, outerEnd: endIdx + endTag.length });
              }
            } else if (/^(?:column|minipage)$/.test(envName)) {
              const g = readGroupAt(source, p);
              if (g && g.end <= to) p = g.end;
            } else if (/^(?:frame|alertblock|exampleblock|block)$/.test(envName)) {
              const g = readGroupAt(source, p);
              if (g && g.end <= to) {
                emit(' ', i, g.contentStart);
                walk(g.contentStart, g.contentEnd, false);
                p = g.end;
              }
            }
          }
          emit(' ', i, p);
          i = p;
          continue;
        }

        // Named control sequence \cmd*
        const cmdM = /^\\([a-zA-Z@]+)(\*?)/.exec(rest);
        if (cmdM) {
          const name = cmdM[1]!;
          let p = i + cmdM[0].length;

          if (name === 'left' || name === 'right') {
            if (source[p] === '.') p++;
            i = p;
            continue;
          }
          if (/^(?:big|Big|bigg|Bigg)[lrm]?$/.test(name)) {
            i = p;
            continue;
          }
          if (name === 'frac' || name === 'dfrac' || name === 'tfrac') {
            const g1 = readGroupAt(source, p);
            const g2 = g1 && g1.end <= to ? readGroupAt(source, g1.end) : null;
            if (g1 && g2) {
              enclosures.push({ outerStart: i, innerStart: g1.contentStart, innerEnd: g2.contentEnd, outerEnd: g2.end });
              const beforeNum = chars.length;
              walk(g1.contentStart, g1.contentEnd, true);
              const numStr = chars.slice(beforeNum).join('').trim();
              const numP = needsMathParens(numStr);
              if (numP) {
                chars.splice(beforeNum, 0, '('); starts.splice(beforeNum, 0, i); ends.splice(beforeNum, 0, g1.contentStart);
                emit(')', g1.contentEnd, g1.end);
              }
              const sepAt = chars.length;
              emit('/', g1.end, g2.contentStart);
              const beforeDen = chars.length;
              walk(g2.contentStart, g2.contentEnd, true);
              const denStr = chars.slice(beforeDen).join('').trim();
              const denP = needsMathParens(denStr);
              if (numP || denP) {
                chars.splice(sepAt, 1, ' ', '/', ' ');
                starts.splice(sepAt, 1, g1.end, g1.end, g1.end);
                ends.splice(sepAt, 1, g2.contentStart, g2.contentStart, g2.contentStart);
              }
              if (denP) {
                const shiftedDen = beforeDen + (numP || denP ? 2 : 0);
                chars.splice(shiftedDen, 0, '('); starts.splice(shiftedDen, 0, g2.open); ends.splice(shiftedDen, 0, g2.contentStart);
                emit(')', g2.contentEnd, g2.end);
              }
              i = g2.end;
              continue;
            }
          }
          if (name === 'sqrt') {
            const afterOpt = skipOptAt(source, p, '[');
            const hasOpt = afterOpt > p;
            const g = readGroupAt(source, afterOpt);
            if (g && g.end <= to) {
              enclosures.push({ outerStart: i, innerStart: g.contentStart, innerEnd: g.contentEnd, outerEnd: g.end });
              if (hasOpt) {
                const optStart = source.indexOf('[', p) + 1;
                emit('root(', i, optStart);
                walk(optStart, afterOpt - 1, true);
                emit(', ', afterOpt - 1, g.contentStart);
                walk(g.contentStart, g.contentEnd, true);
                emit(')', g.contentEnd, g.end);
              } else {
                const startIdx = chars.length;
                walk(g.contentStart, g.contentEnd, true);
                const bodyStr = chars.slice(startIdx).join('').trim();
                if (needsMathParens(bodyStr)) {
                  chars.splice(startIdx, 0, '√', '(');
                  starts.splice(startIdx, 0, i, i);
                  ends.splice(startIdx, 0, g.contentStart, g.contentStart);
                  emit(')', g.contentEnd, g.end);
                } else {
                  chars.splice(startIdx, 0, '√');
                  starts.splice(startIdx, 0, i);
                  ends.splice(startIdx, 0, g.contentStart);
                }
              }
              i = g.end;
              continue;
            }
          }
          if (name === 'item') {
            const afterOpt = skipOptAt(source, p, '[');
            if (afterOpt > p) {
              const optStart = source.indexOf('[', p) + 1;
              emit('- ', i, optStart);
              walk(optStart, afterOpt - 1, false);
              emit(' ', afterOpt - 1, afterOpt);
              i = afterOpt;
            } else {
              emit('- ', i, p);
              i = p;
            }
            continue;
          }
          if (TEX_SYM_MAP[name]) {
            const g = readGroupAt(source, p);
            if (g && g.contentStart === g.contentEnd && g.end <= to) p = g.end;
            emit(TEX_SYM_MAP[name]!, i, p);
            i = p;
            continue;
          }
          if (/^(?:sub)*(?:section|paragraph)$/.test(name)) {
            p = skipOptAt(source, p, '[');
            const g = readGroupAt(source, p);
            if (g && g.end <= to) {
              enclosures.push({ outerStart: i, innerStart: g.contentStart, innerEnd: g.contentEnd, outerEnd: g.end });
              emit(' ', i, g.contentStart);
              walk(g.contentStart, g.contentEnd, false);
              emit(' ', g.contentEnd, g.end);
              i = g.end;
              continue;
            }
          }
          if (TEX_WRAP_1.has(name)) {
            p = skipOptAt(source, p, '[');
            const g = readGroupAt(source, p);
            if (g && g.end <= to) {
              enclosures.push({ outerStart: i, innerStart: g.contentStart, innerEnd: g.contentEnd, outerEnd: g.end });
              walk(g.contentStart, g.contentEnd, inMath);
              i = g.end;
              continue;
            }
          }
          if (TEX_WRAP_2.has(name)) {
            p = skipOptAt(source, p, '[');
            const g1 = readGroupAt(source, p);
            const g2 = g1 && g1.end <= to ? readGroupAt(source, g1.end) : null;
            if (g2 && g2.end <= to) {
              enclosures.push({ outerStart: i, innerStart: g2.contentStart, innerEnd: g2.contentEnd, outerEnd: g2.end });
              walk(g2.contentStart, g2.contentEnd, inMath);
              i = g2.end;
              continue;
            }
          }
          if (TEX_WRAP_3.has(name)) {
            p = skipOptAt(source, p, '[');
            const g1 = readGroupAt(source, p);
            const g2 = g1 && g1.end <= to ? readGroupAt(source, g1.end) : null;
            const g3 = g2 && g2.end <= to ? readGroupAt(source, g2.end) : null;
            if (g3 && g3.end <= to) {
              enclosures.push({ outerStart: i, innerStart: g3.contentStart, innerEnd: g3.contentEnd, outerEnd: g3.end });
              walk(g3.contentStart, g3.contentEnd, inMath);
              i = g3.end;
              continue;
            }
          }
          if (TEX_DROP_2.has(name)) {
            let cur = skipOptAt(source, p, '[');
            for (let k = 0; k < 2; k++) {
              cur = skipOptAt(source, cur, '[');
              const g = readGroupAt(source, cur);
              if (g && g.end <= to) { cur = g.end; continue; }
              const bare = /^\s*\\[a-zA-Z@]+/.exec(source.slice(cur, to));
              if (bare) cur += bare[0].length;
            }
            emit(' ', i, cur);
            i = cur;
            continue;
          }
          if (TEX_DROP_1.has(name)) {
            let cur = skipOptAt(source, p, '[');
            cur = skipOptAt(source, cur, '(');
            const g = readGroupAt(source, cur);
            if (g && g.end <= to) cur = g.end;
            else {
              const dim = /^\s*-?\d+(?:\.\d+)?(?:em|ex|pt|cm|mm|in|bp|pc|dd|cc|sp)\b/.exec(source.slice(cur, to));
              if (dim) cur += dim[0].length;
            }
            emit(' ', i, cur);
            i = cur;
            continue;
          }
          if (name === 'addlinespace') {
            const cur = skipOptAt(source, p, '[');
            emit(' ', i, cur);
            i = cur;
            continue;
          }
          // Any other formatting switch (\small, \Large, \par, \noindent, \toprule, etc.)
          emit(' ', i, p);
          i = p;
          continue;
        }
      }

      emit(ch, i, i + 1);
      i++;
    }
  };

  walk(scanStart, scanEnd, false);
  return { text: chars.join(''), starts, ends, enclosures };
}

/** Normalizes rendered text (from Evidence or projected LaTeX) for comparison while optionally tracking source spans. */
function normalizeWithMap(raw: string, starts?: number[], ends?: number[]): { norm: string; mapStart: number[]; mapEnd: number[] } {
  // Strip Markdown table separator lines (e.g. | --- | --- |) and Markdown inline syntax when normalizing a quote
  let s = raw;
  const useMap = !!starts && !!ends;
  if (!useMap) {
    s = s
      .replace(/^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/gm, ' ')
      .replace(/^#{1,6}\s+/gm, ' ')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      .replace(/\|/g, ' ');
  }
  const out: string[] = [], mapStart: number[] = [], mapEnd: number[] = [];
  let prevSpace = true;
  for (let i = 0; i < s.length; i++) {
    let ch = s[i]!;
    // Unify LaTeX numeric subscripts (e.g. p_95 from detex($p_{95}$)) with plain p95
    if (ch === '_' && i > 0 && /[A-Za-z]/.test(s[i - 1]!) && i + 1 < s.length && /\d/.test(s[i + 1]!)) continue;
    if (ch === '“' || ch === '”') ch = '"';
    else if (ch === '‘' || ch === '’') ch = '\'';
    else if (ch === '—' || ch === '–' || ch === '−') ch = '-';
    else if (ch === '…') {
      for (const dot of '...') {
        out.push(dot);
        if (useMap) { mapStart.push(starts![i]!); mapEnd.push(ends![i]!); }
      }
      prevSpace = false;
      continue;
    } else if (/\s/.test(ch)) {
      if (prevSpace) continue;
      ch = ' ';
      prevSpace = true;
      out.push(ch);
      if (useMap) { mapStart.push(starts![i]!); mapEnd.push(ends![i]!); }
      continue;
    }
    prevSpace = false;
    out.push(ch);
    if (useMap) { mapStart.push(starts![i]!); mapEnd.push(ends![i]!); }
  }
  while (out.length && out[out.length - 1] === ' ') { out.pop(); if (useMap) { mapStart.pop(); mapEnd.pop(); } }
  return { norm: out.join(''), mapStart, mapEnd };
}

/** Verifies a candidate raw LaTeX slice has balanced `{...}` and `$...$` so edits never corrupt markup. */
function isBalancedTexSlice(slice: string): boolean {
  let braces = 0, dollars = 0;
  for (let i = 0; i < slice.length; i++) {
    const ch = slice[i]!;
    if (ch === '\\' && i + 1 < slice.length) { i++; continue; }
    if (ch === '%') { const nl = slice.indexOf('\n', i); if (nl < 0) break; i = nl; continue; }
    if (ch === '{') braces++;
    else if (ch === '}') { braces--; if (braces < 0) return false; }
    else if (ch === '$') dollars++;
  }
  return braces === 0 && dollars % 2 === 0;
}

/** Maps a rendered Evidence passage or Markdown table back to exact raw LaTeX offsets, failing closed on ambiguity or unbalanced spans. */
function findTexRenderedMatches(slice: string, quote: string, pdf = false): { hits: { start: number; end: number }[]; unbalanced?: boolean } {
  const { norm: needle } = normalizeWithMap(quote);
  if (needle.replace(/\s+/g, '').length < 3) return { hits: [] };
  const proj = projectTexWithSpans(slice, pdf);
  const { norm: hay, mapStart, mapEnd } = normalizeWithMap(proj.text, proj.starts, proj.ends);
  const rawHits: { start: number; end: number }[] = [];
  let sawUnbalanced = false;
  for (let at = 0; (at = hay.indexOf(needle, at)) >= 0; at += Math.max(1, needle.length)) {
    let rawStart = mapStart[at]!, rawEnd = mapEnd[at + needle.length - 1]!;
    // Expand cleanly to enclosing inline wrappers (e.g. \textbf{...}, $p_{95}$, \begin{tabular}...\end{tabular})
    // ONLY when the hit starts right at the wrapper's opening edge or ends right at its closing edge
    // (never silently broadening to include unselected words outside the match).
    let grew = true;
    while (grew) {
      grew = false;
      for (const enc of proj.enclosures) {
        const cleanEdge = (seg: string) => seg.replace(/(?<!\\)%[^\n]*/g, '').replace(/\\(?:toprule|midrule|bottomrule|hline|small|footnotesize|centering|addlinespace(?:\[[^\]]*\])?)\b|\\(?:cmidrule|cline)\([^)]*\)\{[^}]*\}|\\(?:cmidrule|cline)\{[^}]*\}|\\\\|\s+/g, '');
        const startsAtEdge = rawStart >= enc.innerStart && rawStart <= enc.innerEnd && !cleanEdge(slice.slice(enc.innerStart, rawStart));
        const endsAtEdge = rawEnd >= enc.innerStart && rawEnd <= enc.innerEnd && !cleanEdge(slice.slice(rawEnd, enc.innerEnd));
        if (startsAtEdge && endsAtEdge && (enc.outerStart < rawStart || enc.outerEnd > rawEnd)) {
          rawStart = Math.min(rawStart, enc.outerStart);
          rawEnd = Math.max(rawEnd, enc.outerEnd);
          grew = true;
        } else if (startsAtEdge && rawEnd >= enc.innerEnd && enc.outerStart < rawStart) {
          rawStart = enc.outerStart;
          grew = true;
        } else if (endsAtEdge && rawStart <= enc.innerStart && enc.outerEnd > rawEnd) {
          rawEnd = enc.outerEnd;
          grew = true;
        }
      }
    }
    if (!isBalancedTexSlice(slice.slice(rawStart, rawEnd))) {
      sawUnbalanced = true;
      continue;
    }
    rawHits.push({ start: rawStart, end: rawEnd });
  }
  return { hits: rawHits, ...(sawUnbalanced && !rawHits.length ? { unbalanced: true } : {}) };
}

/** Finds a raw JSON slice corresponding to slide index `idx` (0-based) inside a `.slides.json` string. */
function deckSlideRange(raw: string, deck: SlideDeck, idx: number): { start: number; end: number } | null {
  const slide = deck.slides[idx];
  if (!slide) return null;
  const serialized = JSON.stringify(slide, null, 2);
  const indented = serialized.split('\n').map((l) => `    ${l}`).join('\n');
  const at = raw.indexOf(indented);
  if (at >= 0) return { start: at, end: at + indented.length };
  // Fallback: locate by unique slide id key inside the slides array
  const idNeedle = `"id": ${JSON.stringify(slide.id)}`;
  const idAt = raw.indexOf(idNeedle);
  if (idAt < 0) return null;
  let start = raw.lastIndexOf('{', idAt);
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < raw.length; i++) {
    const ch = raw[i]!;
    if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) return { start, end: i + 1 }; }
  }
  return null;
}

/** Describes a normalized 0..1 visual box in human-readable spatial terms for the revision prompt. */
export function describeRegion(box: RegionBox): string {
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
  const v = cy < 0.35 ? 'upper' : cy > 0.65 ? 'lower' : 'middle';
  const h = cx < 0.35 ? 'left' : cx > 0.65 ? 'right' : 'center';
  const pct = (n: number) => `${Math.round(Math.max(0, Math.min(1, n)) * 100)}%`;
  return `${v}-${h} region (x: ${pct(box.x)}–${pct(box.x + box.w)}, y: ${pct(box.y)}–${pct(box.y + box.h)})`;
}

/**
 * Resolves a user's marked RevisionTarget to an exact editable character range `[start, end)` in `source`.
 * Never silently broadens an unsupported, missing, or ambiguous selection.
 */
export function resolveTargetSpan(source: string, target: RevisionTarget, kind: DocKind): ResolvedSpan {
  if (!source.trim()) return { ok: false, code: 'unsupported', reason: 'There is no document text to target yet.' };

  if (target.kind === 'region') {
    if (!target.region || target.region.w <= 0.01 || target.region.h <= 0.01) {
      return { ok: false, code: 'unsupported', reason: 'Draw or choose a visible region before requesting a revision.' };
    }
    if (kind === 'paper') {
      return { ok: false, code: 'unsupported', reason: 'Visual box selection on rendered PDF pages cannot be mapped unambiguously to LaTeX source lines. Switch to Evidence view and mark the exact passage or table instead.' };
    }
    if (!target.page || target.page < 1) {
      return { ok: false, code: 'unsupported', reason: 'A slide number is required to map a marked region to its slide.' };
    }
    if (kind === 'slides-tex') {
      const frames = texFrameRanges(source);
      const frame = frames[target.page - 1];
      if (!frame) return { ok: false, code: 'not-found', reason: `Slide ${target.page} could not be mapped to a LaTeX frame in the source (found ${frames.length} ${frames.length === 1 ? 'frame' : 'frames'}).` };
      return { ok: true, start: frame.start, end: frame.end, matched: frame.text, scopeLabel: `Slide ${target.page}${target.label ? ` (${target.label})` : ''} · ${describeRegion(target.region)}`, slideIndex: target.page - 1 };
    }
    // slides-deck
    const deck = parseSlideDeck(source);
    if (!deck) return { ok: false, code: 'unsupported', reason: 'The slide deck could not be parsed.' };
    const range = deckSlideRange(source, deck, target.page - 1);
    if (!range) return { ok: false, code: 'not-found', reason: `Slide ${target.page} could not be located in the slide deck.` };
    return { ok: true, start: range.start, end: range.end, matched: source.slice(range.start, range.end), scopeLabel: `Slide ${target.page}${target.label ? ` (${target.label})` : ''} · ${describeRegion(target.region)}`, slideIndex: target.page - 1 };
  }

  // Passage targeting
  const quote = (target.quote ?? '').trim();
  if (quote.replace(/\s+/g, '').length < 3) {
    return { ok: false, code: 'unsupported', reason: 'Select at least a few words so Trellis can locate the exact passage without guessing.' };
  }

  // If a slide number is given, restrict search to that exact slide first
  let searchOffset = 0, searchSlice = source;
  if (target.page && target.page >= 1) {
    if (kind === 'slides-tex') {
      const frame = texFrameRanges(source)[target.page - 1];
      if (frame) { searchOffset = frame.start; searchSlice = frame.text; }
    } else if (kind === 'slides-deck') {
      const deck = parseSlideDeck(source);
      const range = deck ? deckSlideRange(source, deck, target.page - 1) : null;
      if (range) { searchOffset = range.start; searchSlice = source.slice(range.start, range.end); }
    }
  }

  // 1. Prefer exact verbatim rawQuote (e.g. raw LaTeX block from Evidence) when supplied
  let hits: { start: number; end: number }[] = [];
  let unbalanced = false;
  if (target.rawQuote?.trim()) {
    hits = findMatches(searchSlice, target.rawQuote);
    if (hits.length > 1) {
      return { ok: false, code: 'ambiguous', reason: `That selection appears ${hits.length} times in the document. Mark a slightly longer, unique passage so only the intended part is changed.` };
    }
  }
  // A PDF may split a word at the right margin. Check both discretionary
  // and real hyphens, and reject multiple matches even when only one of
  // them is literal in the source (the other might contain formatting).
  if (!hits.length && kind === 'paper' && target.page && !target.rawQuote) {
    const selected = quote.replace(/[\uFB00-\uFB06]/g, (x) => x.normalize('NFKC')).replace(/\u00ad/g, '');
    const wrap = /(?<=\p{L})[-‐][ \t]*\r?\n\s*(?=\p{L})/gu;
    const variants = new Set([selected.replace(wrap, ''), selected.replace(wrap, '-')]);
    const seen = new Set<string>();
    for (const phrase of variants) {
      const projected = findTexRenderedMatches(searchSlice, phrase, true);
      for (const hit of projected.hits) {
        const key = `${hit.start}:${hit.end}`;
        if (!seen.has(key)) hits.push(hit);
        seen.add(key);
      }
      if (projected.unbalanced) unbalanced = true;
    }
  }
  // 2. Literal / whitespace-flexible match on quote
  if (!hits.length && !unbalanced) {
    hits = findMatches(searchSlice, quote);
  }
  // 3. Realistic LaTeX-to-source mapping (citations, inline formatting, math, tables, escapes)
  if (!hits.length && !unbalanced && kind !== 'slides-deck' && !(kind === 'paper' && target.page)) {
    const texRes = findTexRenderedMatches(searchSlice, quote);
    hits = texRes.hits;
    unbalanced = !!texRes.unbalanced;
  }
  if (hits.length === 0) {
    if (unbalanced) {
      return { ok: false, code: 'unsupported', reason: 'That partial selection crosses a LaTeX command or table boundary and cannot be isolated safely. Mark the full paragraph or table in Evidence instead.' };
    }
    return { ok: false, code: 'not-found', reason: 'The selected passage could not be mapped cleanly to the document source (for example, formatted PDF text may differ from LaTeX markup). Mark a clearer phrase in Evidence or edit the source directly.' };
  }
  if (hits.length > 1) {
    return { ok: false, code: 'ambiguous', reason: `That selection appears ${hits.length} times in the document. Mark a slightly longer, unique passage so only the intended part is changed.` };
  }
  const h = hits[0]!;
  const start = searchOffset + h.start, end = searchOffset + h.end;
  const where = [target.page ? `${kind === 'paper' ? 'Page' : 'Slide'} ${target.page}` : '', target.label ?? ''].filter(Boolean).join(' · ');
  return { ok: true, start, end, matched: source.slice(start, end), scopeLabel: where || 'Marked passage', ...(target.page && kind !== 'paper' ? { slideIndex: target.page - 1 } : {}) };
}

/**
 * Programmatically verifies that ONLY content inside `[span.start, span.end)` changed.
 * Unselected prefix and suffix must be byte-for-byte identical.
 */
export function checkBoundedEdit(before: string, after: string, span: Extract<ResolvedSpan, { ok: true }>): Result {
  const base = { check: BOUNDED_EDIT, by: 'program' as const };
  const prefix = before.slice(0, span.start);
  const suffix = before.slice(span.end);
  const prefixOk = after.startsWith(prefix);
  const suffixOk = after.endsWith(suffix) && after.length >= prefix.length + suffix.length;
  if (!prefixOk || !suffixOk) {
    const where = !prefixOk && !suffixOk ? 'before and after' : !prefixOk ? 'before' : 'after';
    return {
      ...base,
      pass: false,
      reason: `The draft modified unselected content ${where} the marked target (${span.scopeLabel}). Only the marked selection may change.`,
    };
  }
  const nextSlice = after.slice(prefix.length, after.length - suffix.length);
  if (nextSlice === span.matched) {
    return {
      ...base,
      pass: false,
      reason: `The marked target (${span.scopeLabel}) was left unchanged.`,
    };
  }
  return {
    ...base,
    pass: true,
    seen: { compared: 1, of: 1 },
    reason: `Only the marked target (${span.scopeLabel}) changed; all unselected content remained byte-for-byte identical.`,
  };
}

type Segment = { location: string; text: string };

/** Splits unchanged Paper/Markdown/LaTeX text into labeled sections for conflict reporting. */
function paperSegments(text: string, fallback: string): Segment[] {
  if (!text.trim()) return [];
  const headingRe = /^(?:\\(?:sub)*section\*?\{([^}]+)\}|\\begin\{(abstract)\}|#{1,3}\s+(.+))$/gm;
  const marks: { at: number; title: string }[] = [];
  for (let m; (m = headingRe.exec(text));) {
    const title = (m[1] || m[2] || m[3] || '').trim();
    if (title) marks.push({ at: m.index, title });
  }
  if (!marks.length) return [{ location: fallback, text }];
  const out: Segment[] = [];
  if (marks[0]!.at > 0 && text.slice(0, marks[0]!.at).trim()) {
    out.push({ location: fallback, text: text.slice(0, marks[0]!.at) });
  }
  for (let i = 0; i < marks.length; i++) {
    const start = marks[i]!.at, end = marks[i + 1]?.at ?? text.length;
    out.push({ location: marks[i]!.title, text: text.slice(start, end) });
  }
  return out;
}

/** Extracts unchanged segments outside the revised span so conflicts can point to exact locations without editing them. */
function unchangedSegments(after: string, span: Extract<ResolvedSpan, { ok: true }>, kind: DocKind, prefixLen: number, suffixLen: number): Segment[] {
  if (kind === 'slides-deck' && span.slideIndex !== undefined) {
    const deck = parseSlideDeck(after);
    if (deck) {
      return deck.slides.flatMap((sl, i) => i === span.slideIndex ? [] : [{
        location: `Slide ${i + 1}: ${sl.title}`,
        text: [sl.title, sl.subtitle ?? '', ...(sl.points ?? []), sl.figure?.caption ?? '', sl.notes ?? ''].filter(Boolean).join('\n'),
      }]);
    }
  }
  if (kind === 'slides-tex' && span.slideIndex !== undefined) {
    const frames = texFrameRanges(after);
    if (frames.length) {
      return frames.flatMap((f, i) => {
        if (i === span.slideIndex) return [];
        const tm = /\\frametitle\{([^}]+)\}|\\begin\{frame\}(?:\[[^\]]*\])?\{([^}]+)\}/.exec(f.text);
        const title = (tm?.[1] || tm?.[2] || '').trim();
        return [{ location: title ? `Slide ${i + 1}: ${title}` : `Slide ${i + 1}`, text: f.text }];
      });
    }
  }
  const prefix = after.slice(0, prefixLen);
  const suffix = after.slice(after.length - suffixLen);
  return [...paperSegments(prefix, 'Earlier in document'), ...paperSegments(suffix, 'Later in document')];
}

/** Extracts distinctive numeric values (ignoring single-digit integers, years, and label tokens like p95/v2). */
function significantNumbers(text: string): string[] {
  const cleaned = text
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\b(?:p(?:50|75|90|95|99(?:\.9)?)|v\d+(?:\.\d+)*|GPT-[\d.]+|Claude[\s-][\w.-]*\d[\d.]*)\b/gi, ' ')
    .replace(/\\(?:vspace|hspace|setlength|fontsize)\{[^}]*\}/g, ' ');
  const out = new Set<string>();
  for (const m of cleaned.matchAll(/(?<![A-Za-z0-9._-])(-?\d+(?:,\d{3})*(?:\.\d+)?%?)(?![A-Za-z0-9._-])/g)) {
    const raw = m[1]!;
    const bare = raw.replace(/[,%-]/g, '');
    // Skip bare single-digit integers (1..9) and calendar years (1900..2099) unless decimal or percent
    if (!raw.includes('.') && !raw.endsWith('%')) {
      const n = Number(bare);
      if (n < 10 || (n >= 1900 && n <= 2099)) continue;
    }
    out.add(raw);
  }
  return [...out];
}

function escapeRe(s: string): string { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

function lineExcerpt(text: string, needle: string): string {
  const line = text.split('\n').find((l) => l.toLowerCase().includes(needle.toLowerCase())) ?? needle;
  return line.trim().slice(0, 180);
}

function extractHeadings(text: string, kind: DocKind): string[] {
  const out: string[] = [];
  if (kind === 'slides-deck') {
    const m = /"title"\s*:\s*"([^"]+)"/.exec(text);
    if (m?.[1]) out.push(m[1].trim());
    return out;
  }
  for (const m of text.matchAll(/\\(?:frametitle|(?:sub)*section\*?)\{([^}]+)\}|\\begin\{frame\}(?:\[[^\]]*\])?\{([^}]+)\}|^#{1,3}\s+(.+)$/gm)) {
    const h = (m[1] || m[2] || m[3] || '').trim();
    if (h.length >= 4) out.push(h);
  }
  return out;
}

/**
 * Checks whether a strictly bounded revision introduced potential inconsistencies with the
 * unchanged rest of the document (stale numbers, broken cross-references, or renamed headings
 * still cited elsewhere). NEVER mutates unselected content.
 */
export function checkRevisionConsistency(
  before: string,
  after: string,
  span: Extract<ResolvedSpan, { ok: true }>,
  kind: DocKind,
): { result: Result; conflicts: ConsistencyConflict[] } {
  const prefixLen = span.start;
  const suffixLen = before.length - span.end;
  const newSlice = after.slice(prefixLen, Math.max(prefixLen, after.length - suffixLen));
  const oldSlice = span.matched;
  const segments = unchangedSegments(after, span, kind, prefixLen, suffixLen);
  const conflicts: ConsistencyConflict[] = [];
  const seenKey = new Set<string>();
  const push = (c: ConsistencyConflict) => {
    const k = `${c.kind}|${c.location}|${c.detail}`;
    if (!seenKey.has(k)) { seenKey.add(k); conflicts.push(c); }
  };

  // 1. Stale numbers: a distinctive number changed/removed in the revised target still appears in unchanged text
  const oldNums = significantNumbers(oldSlice);
  const newNums = significantNumbers(newSlice);
  const removedNums = oldNums.filter((n) => !newNums.includes(n));
  const addedNums = newNums.filter((n) => !oldNums.includes(n));
  if (removedNums.length && addedNums.length) {
    for (const oldN of removedNums) {
      const re = new RegExp(`(?<![A-Za-z0-9._-])${escapeRe(oldN)}(?![A-Za-z0-9._-])`);
      for (const seg of segments) {
        if (re.test(seg.text)) {
          push({
            kind: 'stale-number',
            location: seg.location,
            detail: `Still mentions "${oldN}" (changed in ${span.scopeLabel}; new value(s): ${addedNums.slice(0, 3).join(', ')})`,
            excerpt: lineExcerpt(seg.text, oldN),
          });
        }
      }
    }
  }

  // 2. Broken LaTeX cross-references (\label removed while still \ref'd, or new \ref with missing \label)
  if (kind !== 'slides-deck') {
    const oldLabels = new Set([...oldSlice.matchAll(/\\label\{([^}]+)\}/g)].map((m) => m[1]!.trim()));
    const newLabels = new Set([...newSlice.matchAll(/\\label\{([^}]+)\}/g)].map((m) => m[1]!.trim()));
    const allLabelsAfter = new Set([...after.matchAll(/\\label\{([^}]+)\}/g)].map((m) => m[1]!.trim()));
    for (const lbl of oldLabels) {
      if (newLabels.has(lbl)) continue;
      const refRe = new RegExp(`\\\\(?:eq|page|auto|c|C)?ref\\{${escapeRe(lbl)}\\}`);
      for (const seg of segments) {
        if (refRe.test(seg.text)) {
          push({
            kind: 'broken-ref',
            location: seg.location,
            detail: `References removed label "\\label{${lbl}}"`,
            excerpt: lineExcerpt(seg.text, lbl),
          });
        }
      }
    }
    for (const m of newSlice.matchAll(/\\(?:eq|page|auto|c|C)?ref\{([^}]+)\}/g)) {
      const target = m[1]!.trim();
      if (target && !allLabelsAfter.has(target)) {
        push({
          kind: 'broken-ref',
          location: span.scopeLabel,
          detail: `References "\\ref{${target}}" which has no matching \\label in the document`,
          excerpt: lineExcerpt(newSlice, target),
        });
      }
    }
  }

  // 3. Renamed section or slide title still quoted/referenced in unchanged content
  const oldHeadings = extractHeadings(oldSlice, kind);
  const newHeadings = extractHeadings(newSlice, kind);
  for (const h of oldHeadings) {
    if (newHeadings.some((nh) => nh.toLowerCase() === h.toLowerCase())) continue;
    const re = new RegExp(`(?<![A-Za-z0-9])${escapeRe(h)}(?![A-Za-z0-9])`, 'i');
    for (const seg of segments) {
      if (re.test(seg.text)) {
        push({
          kind: 'title-mismatch',
          location: seg.location,
          detail: `Still refers to previous title "${h}"${newHeadings[0] ? ` (renamed to "${newHeadings[0]}")` : ''}`,
          excerpt: lineExcerpt(seg.text, h),
        });
      }
    }
  }

  const base = { check: REVISION_CONSISTENCY, by: 'program' as const, seen: { compared: segments.length, of: segments.length } };
  if (!conflicts.length) {
    return {
      conflicts: [],
      result: {
        ...base,
        pass: true,
        reason: 'No stale numbers, broken cross-references, or heading conflicts were found between the revised part and the unchanged rest.',
      },
    };
  }
  const preview = conflicts.slice(0, 3).map((c) => `${c.location}: ${c.detail}`).join('; ');
  return {
    conflicts,
    result: {
      ...base,
      pass: false,
      reason: `Found ${conflicts.length} potential ${conflicts.length === 1 ? 'inconsistency' : 'inconsistencies'} with unchanged content (${preview}). Unselected content was kept unchanged; review before approving.`,
    },
  };
}

/** Concise human-readable request string recorded in project wishes/history. */
export function formatTargetWish(target: RevisionTarget, comment: string): string {
  const parts = [
    target.page ? `${target.kind === 'region' ? 'Slide' : 'Page/Slide'} ${target.page}` : '',
    target.label ? `“${target.label}”` : '',
    target.kind === 'region' && target.region ? describeRegion(target.region) : '',
    target.kind === 'passage' && target.quote ? `“${target.quote.trim().slice(0, 120)}${target.quote.trim().length > 120 ? '…' : ''}”` : '',
    `(${target.version === 'draft' ? 'draft' : `version ${target.version}`})`,
  ].filter(Boolean);
  return `Revise only ${parts.join(' ')}: ${comment.trim()}`;
}

/** Prompt block enforcing strict marked-region boundary during revision. */
export function targetPromptBlock(target: RevisionTarget, span: Extract<ResolvedSpan, { ok: true }>, comment: string): string {
  return `STRICT TARGETED REVISION BOUNDARY:
- The user marked ONLY this target for revision: ${span.scopeLabel} (from ${target.version === 'draft' ? 'current draft' : `version ${target.version}`}).
- User comment: ${comment.trim()}
${target.kind === 'region' && target.region ? `- Visual region marked on the slide: ${describeRegion(target.region)}. Limit your edits within this slide to the elements/visuals in that region.\n` : ''}- You MUST keep EVERY character outside the exact marked slice below 100% BYTE-FOR-BYTE UNCHANGED. A program checks the exact prefix and suffix around this slice and will REJECT any edit outside it.
- Exact marked slice to revise:
<<<MARKED_TARGET_START>>>
${span.matched}
<<<MARKED_TARGET_END>>>`;
}
