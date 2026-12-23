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
  let out = s; for (let i = 0; i < 3; i++) out = out.replace(/\\(?:emph|text|textit|textbf|textsc|textrm|mbox|underline)\s*\{([^{}]*)\}/g, '$1');
  return out.replace(/\\(?:ldots|dots|textellipsis)(?:\{\}|(?![a-zA-Z]))/g, '…').replace(/\\([%&$#_])/g, '$1').replace(/``|''/g, '"').replace(/~|\\[, ]/g, ' ').replace(/-{2,3}/g, '-').replace(/[{}$]/g, '');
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
