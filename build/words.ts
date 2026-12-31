// The words of the window in other languages. The code is written in English only. While it is built, every text in it that a person reads
// becomes a lookup in src/words/<language>.json. Run this file (npm run words) to have the texts that are new or missing translated by Claude.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseAst } from 'rolldown/parseAst';
import { TEMPLATES } from '../src/shared/templates.ts';

const ROOT = join(import.meta.dirname, '..'), WORDS = join(ROOT, 'src/words');
type Node = { type: string; start: number; end: number; [k: string]: any };
/** Attributes and calls whose text is for the program, not for a person. */
const NOT = /^(className|style|d|viewBox|type|id|key|href|src|transform|rel|target|autoComplete|accept|role|name|points|preserveAspectRatio|sandbox|htmlFor|tab|kind|aria-keyshortcuts)$/, CALLS = /^(startsWith|endsWith|includes|indexOf|querySelector|querySelectorAll|getElementById|closest|matches|split|join|replace|test|exec|match|addEventListener|removeEventListener|setAttribute|getAttribute|setProperty|createElement|getContext|matchMedia|replaceSync|error|t|tx|said)$/;
/** What a program of Trellis says, wherever the window shows it. */
const TOLD = new Set(['reason', 'check', 'note', 'says', 'problem', 'about', 'lacks']), LISTS = new Set(['PRESETS', 'SERVICES', 'TEMPLATES']), TELLS = new Set(['tally', 'progress', 'counted', 'atMost', 'need', 'span', 'plain']);
/** Single words that are part of a sentence when they are one of two, as in x ? 'writes' : 'checks'. Anywhere else such a word is an id. */
const ALONE = new Set(['writes', 'checks', 'years', 'and']);
const isText = (s: string) => { const w = s.replace(/\{\d+\}/g, ' ').trim(); return /^, \p{Ll}{3,}$/u.test(s) || /^\p{Ll}{4,}(?: \p{Ll}+)* \{\d+\}$/u.test(s) || (/\p{L}{2}/u.test(w) && !/^[.#<@/]|[{}<>=\\]|\w\(|\w@\w|^python |^\.|\w\/\w|\dpx|https?:|^[\w-]+\.\w+$/.test(w) && (/^[A-Z“][a-z’]+/.test(w) || /^[(,.]? ?[a-z’]+[,.;:]? [a-z“]+/.test(w) || /[A-Za-z’]+[,.;:]? [a-z]+ /.test(w))); };
const parse = (code: string, file: string): Node[] => (parseAst(code, { lang: file.endsWith('x') ? 'tsx' : 'ts', sourceType: 'module' }) as unknown as Node).body;
const templ = (n: Node) => n.quasis.map((q: any, i: number) => (i ? `{${i - 1}}` : '') + q.value.cooked).join('');
const kids = (n: Node, f: (c: Node, k: string) => void) => { for (const k in n) { const v = n[k]; if (k === 'type' || !v || typeof v !== 'object') continue; if (Array.isArray(v)) v.forEach((c) => c?.type && f(c, k)); else if (v.type) f(v, k); } };
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
const decodeJsx = (s: string) => s.replace(/&(?:(amp|lt|gt|quot|apos|nbsp)|#(\d+)|#x([0-9a-f]+));/gi, (m, name, dec, hex) => (name ? ENTITIES[name.toLowerCase()]! : dec ? String.fromCodePoint(Number(dec)) : hex ? String.fromCodePoint(parseInt(hex, 16)) : m));
const strip = (n: Node): Node => (/^TS(As|NonNull|Satisfies)Expression$/.test(n.type) ? strip(n.expression) : n.type === 'ParenthesizedExpression' ? strip(n.expression) : n);

/** The code with its texts looked up, and the texts themselves. */
export function translate(code: string, file: string): { code: string; keys: string[] } {
  const keys = new Set<string>(), q = JSON.stringify;
  /** The source of a part, with everything inside it replaced. */
  const out = (from: number, to: number, edits: [number, number, string][]) => { let s = '', at = from; for (const [a, b, x] of edits.sort((x, y) => x[0] - y[0])) { s += code.slice(at, a) + x; at = b; } return s + code.slice(at, to); };
  const part = (n: Node, shows = false): string => { const e: [number, number, string][] = []; walk(n, e, shows); return out(n.start, n.end, e); };
  const inner = (n: Node, e: [number, number, string][], shows: boolean) => kids(n, (c) => walk(c, e, shows));
  /** shows: what this gives is read by a person as it is. */
  function walk(n: Node, e: [number, number, string][], shows: boolean) {
    if (/^Import/.test(n.type) || (/^TS/.test(n.type) && strip(n) === n)) return;
    if (n.type === 'JSXElement' || n.type === 'JSXFragment') {
      if (n.openingElement) walk(n.openingElement, e, false);
      let run: Node[] = []; const end = () => {
        const all = run; run = []; if (!all.some((c) => c.type === 'JSXText' && /\p{L}/u.test(c.value))) { all.forEach((c) => walk(c, e, true)); return; }
        const xs: string[] = [], raw = all.map((c) => (c.type === 'JSXText' ? decodeJsx(c.value).replace(/[ \t]*\n\s*/g, '') : `{${xs.push(part(c.expression, true)) - 1}}`)).join(''), key = raw.trim();
        if (!isText(key) && !/^\p{L}[\p{L}’]*[.:?…]?$/u.test(key) && !/\p{L}{3}/u.test(key.replace(/\{\d+\}/g, ''))) { all.forEach((c) => walk(c, e, true)); return; }
        keys.add(key); const a = raw.slice(0, raw.indexOf(key)), b = raw.slice(raw.indexOf(key) + key.length);
        e.push([all[0]!.start, all.at(-1)!.end, `${a ? `{${q(a)}}` : ''}{_x(${[q(key), ...xs].join(', ')})}${b ? `{${q(b)}}` : ''}`]);
      };
      for (const c of n.children as Node[]) if (c.type === 'JSXText' || (c.type === 'JSXExpressionContainer' && c.expression.type !== 'JSXEmptyExpression')) run.push(c); else { end(); walk(c, e, false); }
      end(); return;
    }
    if (n.type === 'JSXAttribute') { if (!NOT.test(n.name.name) && n.value) { if (n.value.type === 'Literal') { const val = typeof n.value.value === 'string' ? decodeJsx(n.value.value) : n.value.value; if (isText(val) || /^(aria-label|title|placeholder|label|alt)$/.test(n.name.name)) { keys.add(val); e.push([n.value.start, n.value.end, `{_t(${q(val)})}`]); } } else walk(n.value, e, /^(aria-label|title|placeholder|label|alt)$/.test(n.name.name)); } else if (n.value?.type === 'JSXExpressionContainer' && NOT.test(n.name.name)) { /* for the program */ } return; }
    if (n.type === 'Literal') { if (typeof n.value === 'string' && (isText(n.value) || (shows && /^\p{Ll}{2,}$/u.test(n.value)))) { keys.add(n.value); e.push([n.start, n.end, `_t(${q(n.value)})`]); } return; }
    if (n.type === 'TemplateLiteral') { const key = templ(n); if (isText(key)) { keys.add(key); e.push([n.start, n.end, `_t(${[q(key), ...n.expressions.map((x: Node) => part(x, true))].join(', ')})`]); } else n.expressions.forEach((x: Node) => walk(x, e, false)); return; }
    if (n.type === 'TaggedTemplateExpression') return;
    if (n.type === 'BinaryExpression' && /^[!=]==?$/.test(n.operator)) { for (const c of [n.left, n.right] as Node[]) if (!['Literal', 'TemplateLiteral'].includes(c.type)) walk(c, e, false); return; }
    if (n.type === 'Property') { if (n.computed) walk(n.key, e, false); if (!n.shorthand) walk(n.value, e, n.value.type !== 'Literal' && ['text', 'label'].includes(n.key?.name)); return; }
    if (n.type === 'MemberExpression') { if (shows && !n.computed && (TOLD.has(n.property.name) || LISTS.has(n.object.object?.name))) { const own: [number, number, string][] = []; walk(n.object, own, false); e.push([n.start, n.end, `_s(${out(n.start, n.end, own)})`]); return; } walk(n.object, e, false); if (n.computed && n.property.type !== 'Literal') walk(n.property, e, false); return; }
    if (n.type === 'Identifier') { if (shows && n.name === 'error') e.push([n.start, n.end, '_s(error)']); return; }
    if (n.type === 'CallExpression') {
      const name = n.callee.property?.name ?? n.callee.name, own: [number, number, string][] = []; walk(n.callee, own, false);
      for (const a of n.arguments as Node[]) if (!(CALLS.test(name) && ['Literal', 'TemplateLiteral'].includes(a.type))) walk(a, own, name === 'list');
      if (shows && TELLS.has(n.callee.name)) e.push([n.start, n.end, `_s(${out(n.start, n.end, own)})`]); else e.push(...own); return;
    }
    if (n.type === 'ConditionalExpression') { walk(n.test, e, false); for (const c of [n.consequent, n.alternate] as Node[]) walk(c, e, shows || (c.type === 'Literal' && ALONE.has(c.value))); return; }
    if (n.type === 'LogicalExpression') { walk(n.left, e, shows && n.operator !== '&&'); walk(n.right, e, shows); return; }
    inner(n, e, /^(JSXExpressionContainer|ParenthesizedExpression|ChainExpression|TS.*|JSXSpreadChild)$/.test(n.type) && shows);
  }
  const all: [number, number, string][] = []; parse(code, file).forEach((n) => walk(n, all, false));
  return { code: all.length ? `import { t as _t, tx as _x, said as _s } from '../shared/words.ts'; ${out(0, code.length, all)}` : code, keys: [...keys] };
}

/** Texts of the parts without a window: what they are called where they are said. */
const SAY = /^(note|say|log|tell|update|is|bad|no|Plain|recordEvent)$/, FIELD = /^(reason|note|says|text|check|what|doing|name|about)$/;
export function toldBy(code: string, file: string): string[] {
  const keys = new Set<string>(), take = (n: Node, on: boolean) => {
    if (/^Import/.test(n.type) || (/^TS/.test(n.type) && strip(n) === n)) return;
    if (on && n.type === 'Literal' && typeof n.value === 'string' && isText(n.value) && n.value.length < 420) keys.add(n.value.trim());
    if (on && n.type === 'TemplateLiteral') { const k = templ(n).trim(); if (k.length < 420 && !k.includes('\n') && /\p{L}{2}/u.test(k.replace(/\{\d+\}/g, ''))) keys.add(k); }
    const name = n.type === 'CallExpression' || n.type === 'NewExpression' ? n.callee.property?.name ?? n.callee.name : '';
    kids(n, (c, k) => take(c, (on && !(n.type === 'BinaryExpression' && /^[!=]==?$/.test(n.operator))) || (k === 'arguments' && SAY.test(name)) || (n.type === 'Property' && k === 'value' && FIELD.test(n.key?.name)) || (n.type === 'AssignmentExpression' && k === 'right' && FIELD.test(n.left?.property?.name)) || (n.type === 'VariableDeclarator' && k === 'init' && /^doing$/.test(n.id?.name ?? ''))));
  };
  parse(code, file).forEach((n) => take(n, file.endsWith('shared/plan.ts'))); return [...keys].filter((k) => !/^\{0\}$|^\W*$/.test(k) && !/JSON|\\|^- |schema|\w@\w|^python |https?:|^\./.test(k));
}
/** Sentences that are put together from pieces, as they come out. */
const MORE = ['{0} sent, {1} received.', 'Pages of each part: {0}.', 'figure', 'figures', 'sentence', 'sentences', 'assumption', 'assumptions', '{0} step', '{0} steps', '{0} input', '{0} inputs', '{0} is {1}', '{0} check failed', '{0} checks failed', '{0} check passed', '{0} checks passed', '{0} passed', '{0} was only partially verified', '{0} were only partially verified', '{0} could not be checked', '{0} had nothing to check', '{0} exception', '{0} exceptions', '{0} warning', '{0} warnings', 'Passed', 'Failed', 'Partially verified', 'Not checked', 'One sentence has no source', 'At most {0} words', 'At most {0} pages', 'At most 1 page', 'At most {0} pages, not counting the references', 'You approved {0}', 'version {0} of {1}', 'judging 1 check of {0}', 'judging {0} checks of {1}', 'changing {0}', 'correcting {0}', ...['writing', 'correcting'].flatMap((x) => [`${x} the program for {0}`, `${x} a second program for {0}`])];
/** "Claude is writing Report" is put together from two texts, and few languages can join them as English does. */
const FIXED: Record<string, string> = { '{0} is {1}': '{0}: {1}' };
const read = (f: string) => readFileSync(join(ROOT, 'src', f), 'utf8'), files = (d: string) => readdirSync(join(ROOT, 'src', d)).filter((f) => /\.tsx?$/.test(f) && !f.endsWith('.d.ts')).map((f) => `${d}/${f}`);
/** Every text that can be translated. */
export function texts(): string[] {
  const told = [...files('engine').filter((f) => !/template|skills\.ts|overview|coordinator/.test(f)), ...files('main').filter((f) => /api|devices|voice\.ts/.test(f)), 'agents/agent.ts', 'agents/claude.ts', 'agents/codex.ts', 'agents/gemini.ts', 'shared/plan.ts', 'shared/who.ts'];
  return [...new Set([...files('ui').flatMap((f) => translate(read(f), f).keys), ...told.flatMap((f) => toldBy(read(f), f)), ...TEMPLATES.flatMap((x) => [x.name, x.prompt, x.says, x.lacks ?? '']), ...MORE])].filter((k) => k.trim() && k.length < 500);
}
export const gaps = (s: string) => [...s.matchAll(/\{\d+\}/g)].map((m) => m[0]).sort().join();
export const wordsPlugin = () => ({ name: 'words', enforce: 'pre' as const, transform(code: string, id: string) { const f = id.split('?')[0]!; return /\/src\/ui\/[^/]+\.tsx?$/.test(f) ? { code: translate(code, f).code, map: null } : undefined; } });

const NAMES: Record<string, string> = { 'zh-Hans': 'Simplified Chinese', 'zh-Hant': 'Traditional Chinese (Taiwan)', ja: 'Japanese', ko: 'Korean', es: 'Spanish (neutral, informal tú)', fr: 'French (vous)', de: 'German (Sie)', 'pt-BR': 'Brazilian Portuguese', vi: 'Vietnamese', ru: 'Russian (вы)', pl: 'Polish', ar: 'Modern Standard Arabic' };
const ask = (prompt: string) => new Promise<string>((ok, no) => { const p = spawn('claude', ['-p', '--model', process.env.TRELLIS_WORDS_MODEL ?? 'claude-sonnet-5-6', '--effort', 'low', '--output-format', 'text', '--tools', ''], { cwd: '/' }); let s = '', bad = ''; p.stdout.on('data', (d) => { s += d; }); p.stderr.on('data', (d) => { bad += d; }); p.on('error', no); p.on('close', (c) => (c ? no(new Error(bad || s)) : ok(s))); p.stdin.end(prompt); });
async function fill(tag: string, all: string[]) {
  const file = join(WORDS, `${tag}.json`), have: Record<string, string> = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}, left = all.filter((k) => !have[k]), lots: string[][] = []; for (let i = 0; i < left.length; i += 130) lots.push(left.slice(i, i + 130));
  await Promise.all(lots.map(async (lot) => {
    const said = await ask(`Translate the words of a computer program into ${NAMES[tag]}. The program is Trellis: a person gets long work done by several AI agents. An agent does a "step" of a "plan", another checks it, and the person approves the result. A "sheet" is an open page, a "brainstorm" proposes ideas, the "coordinator" is the AI the person talks to, "sources" are literature, "allowance" is how much of a paid AI plan is left.

Write as a careful native writer of software would: short, plain and polite, the same word for the same thing everywhere. Many texts are pieces of a sentence; keep their role, spaces and punctuation at the ends. {0}, {1} are gaps that are filled in later, with names or numbers: keep every one exactly once, in the order your grammar needs. Do not translate Trellis, Claude, Codex, Gemini, LaTeX, PDF, Slurm, ssh, file names or code. A text that is not for a person stays as it is.

Answer only with a JSON array of ${lot.length} strings, in the same order.

${JSON.stringify(lot, null, 0)}`).catch((e) => { console.error(tag, String(e).slice(0, 200)); return ''; });
    let got: unknown; try { got = JSON.parse(said.slice(said.indexOf('['), said.lastIndexOf(']') + 1)); } catch { console.error(`${tag}: one part could not be read, run it again`); return; }
    if (!Array.isArray(got) || got.length !== lot.length) { console.error(`${tag}: one part had ${Array.isArray(got) ? got.length : 'no'} of ${lot.length} texts, run it again`); return; }
    lot.forEach((k, i) => { const x = (got as unknown[])[i]; if (typeof x === 'string' && x.trim() && gaps(x) === gaps(k)) have[k] = FIXED[k] ?? x; });
  }));
  writeFileSync(file, `${JSON.stringify(Object.fromEntries(all.filter((k) => have[k]).map((k) => [k, have[k]])), null, 1)}\n`); console.log(`${tag}: ${all.filter((k) => have[k]).length} of ${all.length}`);
}
if (process.argv[1] === import.meta.filename) {
  const all = texts(), tags = process.argv.slice(2).filter((x) => NAMES[x]);
  if (process.argv.includes('--list')) console.log(JSON.stringify(all, null, 1)); else for (const t of [tags.length ? tags : Object.keys(NAMES)].flat().reduce<string[][]>((a, x, i) => { (a[Math.floor(i / 3)] ??= []).push(x); return a; }, [])) await Promise.all(t.map((x) => fill(x, all)));
}
