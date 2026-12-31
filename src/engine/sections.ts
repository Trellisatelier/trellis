// Project history and checks use the exact, self-contained source. Only the
// editable copy and ZIP use \input, so old versions can be exported as well.
import { type Step, isTex } from '../shared/types.ts';
import { grantRole } from './readiness.ts';

export type SectionSource = { main: string; parts: Record<string, string> };
export const isProposal = (s: Step) => s.kind === 'agent' && !s.slides && isTex(s.file) && grantRole(s.name) === 'proposal';

function filename(title: string, n: number) {
  const slug = title.normalize('NFKD').replace(/\\[a-zA-Z]+\*?/g, '').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-').slice(0, 64).replace(/^-|-$/g, '');
  return 'Sections/' + String(n).padStart(2, '0') + '-' + (slug || 'Section') + '.tex';
}

/** Split literal top-level sections. Never expand macros or read paths from TeX. */
export function proposalSections(source: string): SectionSource | undefined {
  const markers: { at: number; file?: string }[] = [];
  let body = false, end = -1, depth = 0, number = 0, literal = '', references = false;
  const envs: string[] = [];
  const tokens = /%[^\r\n]*|\\(?:url\{[^{}]*\}|verb\*?([^a-zA-Z\s]).*?\1|(?:begin|end)\s*\{([^{}]+)\}|[a-zA-Z@]+|.)|[{}]/g;
  for (const m of source.matchAll(tokens)) {
    const token = m[0], env = m[2], at = m.index;
    if (literal) {
      if (env === literal && token.startsWith('\\end')) literal = '';
      continue;
    }
    if (token === '{') { depth++; continue; }
    if (token === '}') { depth--; continue; }
    if (depth || !token.startsWith('\\')) continue;
    if (!body) { if (env === 'document' && token.startsWith('\\begin')) body = true; continue; }
    if (env && token.startsWith('\\end')) {
      if (env === 'document') {
        if (envs.length || !number) return;
        end = at;
        break;
      }
      if (envs.pop() !== env) return;
      continue;
    }
    if (!envs.length) {
      if (token === '\\section') {
        const title = /^\s*\*?\s*(?:\[[^\]]*\]\s*)?\{((?:[^{}]|\{[^{}]*\})*)\}/.exec(source.slice(at + token.length))?.[1];
        if (title === undefined) return;
        markers.push({ at, file: filename(title, ++number) });
      } else if (env === 'thebibliography' || token === '\\bibliography' || token === '\\printbibliography') {
        if (references) return;
        markers.push({ at, file: 'Sections/References.tex' });
        references = true;
      } else if (token === '\\appendix' || token === '\\part') markers.push({ at });
    }
    if (env) {
      if (/^(?:[vV]erbatim\*?|lstlisting|minted|comment)$/.test(env)) literal = env;
      else envs.push(env);
    }
  }
  if (end < 0 || !number) return;
  markers.push({ at: end });
  const parts: Record<string, string> = {};
  let main = source.slice(0, markers[0]!.at);
  for (const [i, item] of markers.entries()) {
    const text = source.slice(item.at, markers[i + 1]?.at);
    if (!item.file) { main += text; continue; }
    // The input already ends its own line. Avoid inserting a paragraph break
    // between two files, or an extra space for inline section commands.
    const newline = /\r?\n$/.exec(text)?.[0];
    parts[item.file] = newline ? text : text + '%';
    main += '\\input{' + item.file + '}' + (newline ? '%' + newline : '');
  }
  return { main, parts };
}
