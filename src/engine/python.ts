// Runs programs that AIs wrote. They get a Python of their own, in a box with nothing else in it: only the files
// of the step, no internet, no other programs, and no way to write anywhere but one temporary folder.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { find, run } from '../agents/process.ts';
import { readCode } from '../shared/code.ts';
import { READS } from '../shared/plan.ts';
import { Plain, type Result, type Value } from '../shared/types.ts';

export const PACKAGES = ['numpy==2.5.5', 'pandas==3.1.2', 'scipy==1.18.1', 'statsmodels==0.15.0', 'matplotlib==3.11.2'], VERSION = '3.12';
/** How long a program may run: one that is written on the way, and one that you read and approved first. */
export const LONGEST = 180_000, LONG = 600_000;
const MOST_VALUES = 200, MOST_FIGURES = 20;

/** What a program can hand over: a number with its meaning, a figure, and the rules that hold for every number. It also works outside Trellis. */
export const HELPER_VERSION = 2;
const HELPER = `# Written by Trellis, helper version ${HELPER_VERSION}. rules(), value() and figure() hand results over; run your program from the folder that holds the data.
import atexit, json, math, os, re, sys, time
version = ${HELPER_VERSION}
values, figures, shared = [], [], []
inside = False
_run = os.environ.get('TRELLIS_RUN') if os.environ.get('TRELLIS_PARENT') == str(os.getppid()) else None # run.py started this very program, not one that it started itself

def _text(text): return ' '.join(str(text).split())
def _name(name, others):
    if not isinstance(name, str) or not re.fullmatch(r'[a-z][a-z0-9_-]{0,59}', name): raise ValueError(f'{name!r}: use lowercase letters, digits, _ and -')
    if any(x['name'] == name for x in others): raise ValueError(f'{name} was given twice')
    return name

def rules(text):
    shared.append(_text(text))

def value(name, number, meaning, *, metric='', unit='', condition='', baseline='', outcome=''):
    _name(name, values + figures); number = float(number)
    if not math.isfinite(number): raise ValueError(f'{name} is not a finite number')
    if not _text(meaning): raise ValueError(f'{name} has no meaning')
    about = {'metric': metric, 'unit': unit, 'condition': condition, 'baseline': baseline, 'outcome': outcome}
    values.append({'name': name, 'value': number, 'meaning': _text(meaning), **{k: _text(v) for k, v in about.items() if v is not None and _text(v)}}); print(f'{name} = {number!r}')

def figure(fig, name, caption):
    _name(name, values)
    if not _text(caption): raise ValueError(f'{name} has no caption')
    at = os.path.join(_run or '.', name)
    fig.savefig(f'{at}.pdf', bbox_inches='tight', metadata={'CreationDate': None}); fig.savefig(f'{at}.png', dpi=160, bbox_inches='tight')
    if all(f['name'] != name for f in figures): figures.append({'name': name, 'caption': _text(caption)})

def _machine():
    import platform
    found = [f'{platform.system()} {platform.machine()}, {os.cpu_count()} cores']
    try:
        gpu = sys.modules['torch'].cuda; names = [gpu.get_device_name(i) for i in range(gpu.device_count())]
        found += [f'{names.count(n)} x {n}' for n in dict.fromkeys(names)]
    except Exception: pass
    return ', '.join(found)

@atexit.register
def _save():
    """Hands everything to run.py, also after an error. Only run.py knows how the program ended, so only it publishes results."""
    if inside: return
    if not _run:
        if values and os.path.exists('trellis-run.json'): print('To take these results to Trellis, start the program with: python run.py')
        return
    used = {n: m.__version__ for n, m in list(sys.modules.items()) if '.' not in n and n not in getattr(sys, 'stdlib_module_names', ()) and isinstance(getattr(m, '__version__', None), str)}
    with open(os.path.join(_run, 'handed-over.json'), 'w', encoding='utf-8') as f: json.dump({'values': values, 'figures': figures, 'rules': ' '.join(shared), 'on': _machine(), 'packages': used}, f)
`;
/** What every agent that plans, writes or reads a program is told about the helper, so that nobody has to guess. */
export const HELPER_API = `The helper trellis.py, version ${HELPER_VERSION}, is beside the program. It has exactly these functions, and Trellis compares every call with them:
rules(text)
value(name, number, meaning, *, metric='', unit='', condition='', baseline='', outcome='')
figure(fig, name, caption)
For example:
from trellis import rules, value, figure
rules('All rows of tests.csv are used.')
value('passed_new', 90.0, 'Share of the tests that passed', metric='pass rate', unit='%', condition='new method', baseline='old method', outcome='met the target')
value('passed_old', 70.0, 'Share of the tests that passed', metric='pass rate', unit='%', condition='old method', outcome='missed the target')
figure(fig, 'pass_rates', 'Share of tests that passed, by method')`;
const START = `import json, resource, runpy, sys
resource.setrlimit(resource.RLIMIT_FSIZE, (200_000_000, 200_000_000)); resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
sys.path.append('.'); sys.dont_write_bytecode = True
import trellis
trellis.inside = True
try: runpy.run_path('trellis-program.py', run_name='__main__')
except SystemExit as e:
    if e.code not in (None, 0): raise
json.dump({'values': trellis.values, 'figures': trellis.figures, 'rules': ' '.join(trellis.shared)}, open('trellis-results.json', 'w'))
`;

const clean = (home: string) => ({ HOME: home, MPLBACKEND: 'Agg', LANG: 'en_US.UTF-8', PYTHONHASHSEED: '0', OMP_NUM_THREADS: '2', OPENBLAS_NUM_THREADS: '2', VECLIB_MAXIMUM_THREADS: '2' });

let making: Promise<string> | undefined;
/** The Python that Trellis keeps for itself. It is made once, and touches no other Python on the computer. */
export function python(note: (what: string) => void, signal: AbortSignal): Promise<string> {
  const id = createHash('sha256').update([VERSION, ...PACKAGES].join()).digest('hex').slice(0, 8), dir = process.env.TRELLIS_PYTHON ?? join(homedir(), 'Library/Application Support/Trellis', `python-${id}`);
  if (existsSync(join(dir, 'bin/python'))) return Promise.resolve(dir);
  return (making ??= (async () => {
    if (!await find('uv')) throw new Plain('Running code needs uv, a free program that sets up Python. To install it, open Terminal and run: brew install uv');
    note('Setting up Python. This happens once and can take a few minutes');
    const tmp = `${dir}.${process.pid}.making`; mkdirSync(dirname(dir), { recursive: true });
    try {
      for (const args of [['venv', '--quiet', '--clear', '--managed-python', '--python', VERSION, tmp], ['pip', 'install', '--quiet', '--compile-bytecode', '--python', join(tmp, 'bin/python'), ...PACKAGES]]) {
        const r = await run('uv', args, { signal: AbortSignal.any([signal, AbortSignal.timeout(600_000)]) }); if (r.code !== 0) throw new Plain('Python could not be set up. Check your internet connection and run the step again.');
      }
      await run(join(tmp, 'bin/python'), ['-c', 'import matplotlib.pyplot'], { only: { ...clean(tmp), MPLCONFIGDIR: join(tmp, 'fonts') }, signal }); // looks up the fonts once, for all later runs
      try { renameSync(tmp, dir); } catch (e) { if (!existsSync(join(dir, 'bin/python'))) throw e; } // another window was faster
      return dir;
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  })().finally(() => { making = undefined; }));
}

export function strictBox(dir: string, env: string, base: string, programs: string[]): string {
  const at = (list: string[]) => list.map((p) => `(subpath ${JSON.stringify(p)})`).join('');
  return `(version 1)(deny default)(allow file-read-metadata)(allow sysctl-read)
(allow file-read* (literal "/")(literal "/dev/null")(literal "/dev/urandom")(literal "/dev/random")${at(['/usr/lib', '/usr/share', '/System', '/Library/Fonts', '/private/var/db/timezone', base, env, dir])})
(allow file-write* ${at([dir])}(literal "/dev/null"))
(allow process-exec ${programs.map((p) => `(literal ${JSON.stringify(p)})`).join('')})`;
}

export type { Value };
export type Figure = { name: string; caption: string };
export type Ran = { values: Value[]; figures: Figure[]; /** What holds for every number. */ rules: string; files: Record<string, Buffer>; printed: string };
type Input = { name: string; data: Buffer };

const NAME = /^[a-z][a-z0-9_-]{0,59}$/, ABOUT = ['metric', 'unit', 'condition', 'baseline', 'outcome'] as const;
/** What a program handed over, if all of it is as it should be. Nothing is converted before it is checked. hands: what has to be there. */
export function handed(got: unknown, pictures: (f: Figure, ext: 'pdf' | 'png') => Buffer | null, printed: string, hands: string[] = []): Ran | { error: string } {
  const g = got as { values?: unknown; figures?: unknown; rules?: unknown } | null, no = (error: string) => ({ error }), word = (x: unknown): x is string => typeof x === 'string' && !!x.trim() && x !== 'undefined';
  if (!g || !Array.isArray(g.values) || !Array.isArray(g.figures)) return no('Use value() and figure() as they are.');
  if (!g.values.length) return no('The program reported no number. Use value(name, number, meaning).');
  if (g.values.length > MOST_VALUES || g.figures.length > MOST_FIGURES) return no(`Report at most ${MOST_VALUES} numbers and ${MOST_FIGURES} figures.`);
  const had = new Set<string>();
  for (const [kind, list, about] of [['Number', g.values, 'meaning'], ['Figure', g.figures, 'caption']] as const) for (const [i, y] of (list as unknown[]).entries()) {
    const x = (y && typeof y === 'object' ? y : {}) as Record<string, unknown>, at = `${kind} ${i + 1}${word(x.name) ? ` (${x.name.slice(0, 60)})` : ''}`;
    if (!word(x.name)) return no(`${at} has no name.`);
    if (!NAME.test(x.name)) return no(`${at}: its name may have only lowercase letters, digits, _ and -.`);
    if (had.has(x.name)) return no(`${at}: this name is there twice.`); had.add(x.name);
    if (!word(x[about])) return no(`${at} has no ${about}.`);
    if (kind === 'Number' && !(typeof x.value === 'number' && Number.isFinite(x.value))) return no(`${at}: its value is not a number.`);
    for (const k of ABOUT) if (x[k] !== undefined && !word(x[k])) return no(`${at}: its ${k} is not text.`);
  }
  if (g.rules !== undefined && typeof g.rules !== 'string') return no('The rules are not text.');
  const lost = hands.filter((h) => !had.has(h)); if (lost.length) return no(`It ended without ${lost.join(', ')}, although it says that it hands ${lost.length === 1 ? 'this' : 'these'} over.`);
  const values = (g.values as Value[]).map((v): Value => ({ name: v.name, value: v.value, meaning: v.meaning.slice(0, 2000), ...Object.fromEntries(ABOUT.flatMap((k) => (v[k] ? [[k, v[k].slice(0, 200)]] : []))) })), figures = (g.figures as Figure[]).map((f): Figure => ({ name: f.name, caption: f.caption.slice(0, 2000) })), files: Record<string, Buffer> = {};
  for (const f of figures) for (const ext of ['pdf', 'png'] as const) { const data = pictures(f, ext); if (!data) return no(`The figure ${f.name} is missing or larger than 10 MB.`); files[`${f.name}.${ext}`] = data; }
  return { values, figures, rules: (g.rules ?? '').slice(0, 5000), files, printed: printed.slice(0, 20_000) };
}

/** Reads a program without running it: whether it is Python, whether what it uses is there, and whether it calls the helper as it is. */
const LOOK = `import ast, importlib.util, inspect, json, sys
sys.path.append('.'); sys.dont_write_bytecode = True
import trellis
trellis.inside = True
try: tree = ast.parse(open('trellis-program.py', encoding='utf-8').read())
except SyntaxError as e: print(json.dumps({'error': f'line {e.lineno}: {e.msg}'})); raise SystemExit
all_ = list(ast.walk(tree)); FUNCTIONS = ('rules', 'value', 'figure'); local, whole, wrong, given, calls, open_ = {}, set(), [], [], 0, False
names = {a.name.split('.')[0] for n in all_ if isinstance(n, ast.Import) for a in n.names} | {n.module.split('.')[0] for n in all_ if isinstance(n, ast.ImportFrom) and n.module and not n.level}
for n in all_:
    if isinstance(n, ast.Import): whole |= {a.asname or a.name for a in n.names if a.name == 'trellis'}
    if isinstance(n, ast.ImportFrom) and n.module == 'trellis':
        for a in n.names:
            if a.name == '*': local.update({f: f for f in FUNCTIONS})
            elif a.name in FUNCTIONS: local[a.asname or a.name] = a.name
            else: wrong.append(f'line {n.lineno}: trellis has no {a.name}')
for n in all_:
    if not isinstance(n, ast.Call): continue
    f = n.func; name = local.get(f.id) if isinstance(f, ast.Name) else f.attr if isinstance(f, ast.Attribute) and isinstance(f.value, ast.Name) and f.value.id in whole else None
    if name is None: continue
    if name not in FUNCTIONS: wrong.append(f'line {n.lineno}: trellis has no {name}'); continue
    calls += 1; loose = any(isinstance(a, ast.Starred) for a in n.args) or any(k.arg is None for k in n.keywords)
    if not loose:
        try: inspect.signature(getattr(trellis, name)).bind(*n.args, **{k.arg: k.value for k in n.keywords})
        except TypeError as e: wrong.append(f'line {n.lineno}, {name}(): {e}'); continue
    if name == 'rules': continue
    at = 0 if name == 'value' else 1; which = next((k.value for k in n.keywords if k.arg == 'name'), n.args[at] if len(n.args) > at else None)
    if not loose and isinstance(which, ast.Constant) and isinstance(which.value, str): given.append(which.value)
    else: open_ = True
print(json.dumps({'hands': 'trellis' in names, 'wrong': wrong, 'calls': calls, 'given': given, 'open': open_, 'other': sorted(n for n in names - {'trellis'} if n not in sys.stdlib_module_names and importlib.util.find_spec(n) is None)}))
`;
export async function lookAtProgram(program: string, apart: boolean, note: (what: string) => void, signal: AbortSignal): Promise<Result> {
  const r = await runProgram(program, [], note, signal, 60_000, LOOK), is = (pass: boolean, reason: string): Result => ({ check: READS, by: 'program', pass, reason });
  if ('error' in r) return is(false, `It could not be read. ${r.error.split('\n').at(-1)}`);
  const { error, hands, other = [], wrong = [], calls = 0, given = [], open } = JSON.parse(r.printed) as { error?: string; hands?: boolean; other?: string[]; wrong?: string[]; calls?: number; /** Names it hands over that are written out. */ given?: string[]; /** It also makes names while it runs. */ open?: boolean };
  if (error) return is(false, `It has a mistake in ${error}.`);
  if (!hands) return is(false, 'It hands over no results. It has to use value() from trellis.');
  if (wrong.length) return is(false, `It does not call the helper as it is, in ${wrong.slice(0, 4).join('; ')}.`);
  if (other.length && !apart) return is(false, `It uses ${other.join(', ')}, which is not in the Python of Trellis.`);
  const list = readCode(program).hands, never = open ? [] : list.filter((h) => !given.includes(h)), silent = given.filter((g) => !list.includes(g));
  if (list.length && never.length) return is(false, `It says that it hands over ${never.join(', ')}, but it never does.`);
  if (list.length && silent.length) return is(false, `It hands over ${[...new Set(silent)].join(', ')}, which its list of results does not name.`);
  return is(true, `It has not been run yet. ${other.length ? `Your hardware needs ${other.join(', ')} for it.` : 'Everything it uses is there.'} ${calls === 1 ? 'Its call' : `All ${calls} calls`} to the helper fit version ${HELPER_VERSION}.${list.length ? '' : ' It does not list what it hands over, so nothing would tell you if a result were missing.'}`);
}

/** Runs one program. If it fails, says why, so that its author can correct it. */
export async function runProgram(program: string, inputs: Input[], note: (what: string) => void, signal: AbortSignal, longest = LONGEST, script = START): Promise<Ran | { error: string }> {
  const env = realpathSync(await python(note, signal)), exe = join(env, 'bin/python'), real = realpathSync(exe), dir = realpathSync(mkdtempSync(join(tmpdir(), 'trellis-run-')));
  try {
    for (const f of inputs) writeFileSync(join(dir, f.name), f.data);
    writeFileSync(join(dir, 'trellis.py'), HELPER); writeFileSync(join(dir, 'trellis-program.py'), program); if (existsSync(join(env, 'fonts'))) cpSync(join(env, 'fonts'), join(dir, '.fonts'), { recursive: true });
    const late = AbortSignal.timeout(longest); let r: Awaited<ReturnType<typeof run>>;
    // ponytail: no limit on memory, because macOS offers none for a single program; the time limit is what stops a runaway
    try { r = await run('sandbox-exec', ['-p', strictBox(dir, env, dirname(dirname(real)), [exe, real]), exe, '-I', '-c', script], { cwd: dir, only: { ...clean(dir), MPLCONFIGDIR: join(dir, '.fonts') }, signal: AbortSignal.any([signal, late]) }); }
    catch (e) { if (late.aborted && !signal.aborted) return { error: `It ran for more than ${longest / 60_000} minutes, so it was stopped.` }; throw e; }
    if (r.code !== 0) return { error: r.err.replaceAll(`${dir}/`, '').replace(/^ *File "<frozen runpy>".*\n/gm, '').trim().split('\n').slice(-25).join('\n').slice(-3000) || `It stopped with code ${r.code}.` };
    // the program could have written anything here, so nothing is taken on trust
    const own = (f: string) => { try { const i = lstatSync(join(dir, f)); return i.isFile() && i.size <= 10_000_000 ? readFileSync(join(dir, f)) : null; } catch { return null; } }, files: Record<string, Buffer> = {};
    if (script !== START) return { values: [], figures: [], rules: '', files, printed: r.out };
    let got: unknown; try { got = JSON.parse(String(own('trellis-results.json'))); } catch { return { error: 'Use value() and figure() as they are.' }; }
    return handed(got, (f, ext) => own(`${f.name}.${ext}`), r.out, readCode(program).hands);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
export const helper = HELPER;
