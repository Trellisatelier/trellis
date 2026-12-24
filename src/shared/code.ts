// A program that is written in one step and run in another. What it does and where it runs stand at its beginning,
// so the file says everything by itself.
export type Program = { says: string; /** It runs on hardware of the person, outside Trellis. */ apart: boolean; /** What has to be installed there. */ packages: string; /** The names of all numbers and figures it hands over. Without them, nobody can tell whether some are missing. */ hands: string[]; /** Where the plan asked for something that the rules for programs do not allow, and what the program does instead. */ differs: string[] };

const APART = 'on your own hardware', HERE = 'in Trellis, on this Mac', line = (s: string) => s.replace(/\s+/g, ' ').trim();
export const writeCode = ({ says, apart, packages, hands, differs }: Program, program: string) => `"""\n${says.trim().replace(/"""/g, "'''").replace(/\\/g, '\\\\')}\n\nRuns: ${apart ? APART : HERE}\n${line(packages) ? `Packages: ${line(packages).replace(/"/g, '')}\n` : ''}${differs.map((d) => `Differs from the plan: ${line(d).replace(/"""/g, "'''").replace(/\\/g, '\\\\')}\n`).join('')}${hands.length ? `Hands over: ${hands.map(line).filter((h) => /^[a-z][a-z0-9_-]{0,59}$/.test(h)).join(', ')}\n` : ''}"""\n${program.trim()}\n`;
export function readCode(text: string): Program {
  const top = /^\s*"""([\s\S]*?)"""/.exec(text)?.[1] ?? '', says = top.replace(/^(Runs|Packages|Hands over|Differs from the plan): .*$/gm, '').replace(/\\\\/g, '\\').trim();
  return { says, apart: new RegExp(`^Runs: ${APART}`, 'm').test(top), packages: /^Packages: (.*)$/m.exec(top)?.[1]?.trim() ?? '', hands: /^Hands over: (.*)$/m.exec(top)?.[1]?.split(',').map((h) => h.trim()).filter(Boolean) ?? [], differs: [...top.matchAll(/^Differs from the plan: (.*)$/gm)].map((m) => m[1]!.replace(/\\\\/g, '\\')) };
}
/** The one file that the launcher leaves when a program ran to its end outside Trellis. */
export const RESULTS = 'trellis-results.json';

/** One part of a program, as its author marked it: "# %% title", then comment lines that describe it, then its code. */
export type Stage = { title: string; says: string; /** Words of the plan that it carries out. */ plan: string[]; code: string; /** The line its code begins on. */ from: number };
/** The same text with every sign of a string turned into ", and of a comment into #, so that what is left is code. */
const mask = (text: string) => text.replace(/#[^\n]*|"""(?:\\[\s\S]|[^\\])*?"""|'''(?:\\[\s\S]|[^\\])*?'''|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'/g, (m) => m.replace(/[^\n]/g, m[0] === '#' ? '#' : '"'));
const IMPORTS = /^(?:from[ \t]+[\w.]+[ \t]+)?import[ \t]*(?:\([^)]*\)|(?:[\w.*, \t]|\\\n)+)/gm, bare = (masked: string) => masked.replace(/#[^\n]*/g, '').replace(/[";]/g, '');
/** loose: the first line of code that belongs to no stage. Imports may stand before the first one. */
export function readStages(text: string): { stages: Stage[]; loose?: number } {
  const lines = text.split('\n'), code = mask(text).split('\n'), marks = lines.flatMap((l, i) => (code[i]!.startsWith('#') && /^#\s?%%/.test(l) ? [i] : []));
  const before = bare(code.slice(0, marks[0] ?? lines.length).join('\n').replace(IMPORTS, (m) => m.replace(/[^\n]/g, ' '))).split('\n').findIndex((l) => l.trim());
  const stages = marks.map((at, k): Stage => {
    const end = marks[k + 1] ?? lines.length, says: string[] = [], plan: string[] = []; let i = at + 1;
    for (; i < end && code[i]!.startsWith('#'); i++) { const t = lines[i]!.replace(/^#+\s?/, '').trim(), p = /^Plan:\s*(.*)$/i.exec(t); if (p) plan.push(p[1]!); else if (plan.length) plan.push(`${plan.pop()!} ${t}`); else says.push(t); }
    while (i < end && !lines[i]!.trim()) i++;
    return { title: lines[at]!.replace(/^#\s?%%/, '').trim(), says: line(says.join(' ')), plan: plan.map((p) => line(p).replace(/^["“]|["”]$/g, '')).filter(Boolean), code: bare(code.slice(i, end).join('\n')).trim() ? lines.slice(i, end).join('\n').trimEnd() : '', from: i + 1 };
  });
  return { stages, ...(before >= 0 ? { loose: before + 1 } : {}) };
}

/** What stands in a call as plain text. Nothing if it is put together while the program runs. */
function plain(arg: string | undefined): string | undefined {
  const t = arg?.trim().replace(/^\(([\s\S]*)\)$/, '$1').trim(), STRING = /([a-z]{0,2})("""(?:\\[\s\S]|[^\\])*?"""|'''(?:\\[\s\S]|[^\\])*?'''|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*')/gi;
  if (!t || t.replace(STRING, '').trim() || [...t.matchAll(STRING)].some((m) => /f/i.test(m[1]!))) return undefined;
  return line([...t.matchAll(STRING)].map((m) => { const q = /^("""|''')/.test(m[2]!) ? 3 : 1, inside = m[2]!.slice(q, -q); return /r/i.test(m[1]!) ? inside : inside.replace(/\\([\s\S])/g, (_, c: string) => (/[nt\n]/.test(c) ? ' ' : c)); }).join(''));
}
/** What a program hands over, read from its calls and not from what its author says. open: some of it gets its name or meaning only while the program runs. */
export function readResults(text: string): { values: { name: string; meaning: string }[]; figures: { name: string; meaning: string }[]; rules: string[]; open: string[] } {
  const code = mask(text), out: ReturnType<typeof readResults> = { values: [], figures: [], rules: [], open: [] };
  for (const m of code.matchAll(/(?<![\w.]|def )(?:trellis\.)?(value|figure|rules)\(/g)) {
    const args: string[] = [], named: Record<string, string> = {}; let depth = 1, from = m.index + m[0].length, i = from;
    for (; i < code.length && depth; i++) {
      if ('([{'.includes(code[i]!)) depth++; else if (')]}'.includes(code[i]!)) depth--;
      if (!depth || (depth === 1 && code[i] === ',')) { const k = /^\s*(\w+)\s*=(?!=)/.exec(code.slice(from, i)); if (k) named[k[1]!] = text.slice(from + k[0].length, i); else args.push(text.slice(from, i)); from = i + 1; }
    }
    if (m[1] === 'rules') { const t = plain(named.text ?? args[0]); if (t) out.rules.push(t); continue; }
    const at = m[1] === 'value' ? 0 : 1, name = plain(named.name ?? args[at]), meaning = plain(m[1] === 'value' ? named.meaning ?? args[2] : named.caption ?? args[2]), list = m[1] === 'value' ? out.values : out.figures;
    if (name && meaning && !list.some((x) => x.name === name)) list.push({ name, meaning });
  }
  const had = new Set([...out.values, ...out.figures].map((x) => x.name)); out.open = readCode(text).hands.filter((h) => !had.has(h));
  return out;
}
/** Which of these files the program names. */
export const opened = (text: string, files: string[]) => { const code = mask(text), words = [...text].map((c, i) => (code[i] === '"' ? c : ' ')).join('').replace(/^\s*"""[\s\S]*?"""/, ''); return files.filter((f) => words.includes(f)); };
