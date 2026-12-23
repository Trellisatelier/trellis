// A program that runs outside Trellis. Trellis writes down exactly what is to be run, a launcher runs it there and is the
// only one that publishes results, and Trellis compares what comes back with what it wrote down.
import { createHash } from 'node:crypto';
import { RESULTS } from '../shared/code.ts';
import { Plain } from '../shared/types.ts';
import { handed, HELPER_VERSION, type Ran } from './python.ts';

const print = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
/** What is to be run: this program, with these files, and what it has to hand over. The id follows from all of it. */
export type Order = { format: 'trellis-order'; id: string; step: string; program: string; sha: string; helper: number; inputs: Record<string, string>; hands: string[] };
export function orderOf(step: string, program: { file: string; text: string }, inputs: { name: string; data: Buffer }[], hands: string[]): Order {
  const what = { step, program: program.file, sha: print(program.text), helper: HELPER_VERSION, inputs: Object.fromEntries(inputs.map((f) => [f.name, print(f.data)]).sort(([a], [b]) => (a! < b! ? -1 : 1))), hands };
  return { format: 'trellis-order', id: print(JSON.stringify(what)).slice(0, 32), ...what };
}

/** The numbers that were approved, for whoever runs the program again. */
export const EXPECTED = 'expected-results.json';

/** Each run has a folder of its own. A result is published only after the program ended without an error and handed over everything. */
export const LAUNCHER = `# Written by Trellis. Runs the program and keeps a record of how it ended: python run.py
import hashlib, json, os, platform, signal, subprocess, sys, uuid
from base64 import b64encode
from datetime import datetime, timezone
os.chdir(os.path.dirname(os.path.abspath(__file__)))
RESULT = '${RESULTS}'
now = lambda: datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
def sha(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for part in iter(lambda: f.read(1 << 20), b''): h.update(part)
    return h.hexdigest()
def write(path, what):
    with open(path + '.part', 'w', encoding='utf-8') as f: json.dump(what, f)
    os.replace(path + '.part', path)

with open('trellis-run.json', encoding='utf-8') as f: order = json.load(f)
if os.path.exists(RESULT): os.remove(RESULT) # results of an earlier run stay in the folder of that run
run = os.environ.get('TRELLIS_ID') or datetime.now().strftime('%Y%m%d-%H%M%S-') + uuid.uuid4().hex[:8]; at = os.path.abspath(os.path.join('runs', run)); os.makedirs(at)
record = {'format': 'trellis-run', 'id': run, 'order': order['id'], 'state': 'running', 'began': now(), 'python': platform.python_version(), 'on': f'{platform.system()} {platform.machine()}, {os.cpu_count()} cores'}
keep = lambda **more: (record.update(more), write(os.path.join(at, 'run.json'), record))
keep()
def stop(state, why, code=1, said=''):
    keep(state=state, ended=now(), exit=code, error=(said + '\\n' if said else '') + why)
    print(f'\\nNo results were handed over. {why}\\nWhat happened is in {os.path.relpath(at)}'); sys.exit(1)
def changed():
    for name, want in {order['program']: order['sha'], **order['inputs']}.items():
        if not os.path.exists(name): return f'{name} is missing.'
        if sha(name) != want: return f'{name} is not the file that Trellis saved.'

why = changed()
if why: stop('failed', why)
def halt(*_): raise KeyboardInterrupt
signal.signal(signal.SIGTERM, halt)
said = b''; p = subprocess.Popen([sys.executable, '-u', order['program']], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env={**os.environ, 'TRELLIS_RUN': at, 'TRELLIS_PARENT': str(os.getpid())})
try:
    with open(os.path.join(at, 'printed.txt'), 'wb') as log:
        for part in iter(lambda: p.stdout.read1(65536), b''): log.write(part); log.flush(); sys.stdout.buffer.write(part); sys.stdout.flush(); said = (said + part)[-20000:]
    code = p.wait()
except KeyboardInterrupt:
    p.terminate()
    try: p.wait(10)
    except (subprocess.TimeoutExpired, KeyboardInterrupt): p.kill()
    stop('interrupted', 'The run was stopped before it was finished.')
last = '\\n'.join(said.decode('utf-8', 'replace').strip().splitlines()[-25:])
if code: stop('failed', f'The program ended with code {code}.', code, last)
try:
    with open(os.path.join(at, 'handed-over.json'), encoding='utf-8') as f: made = json.load(f)
except (OSError, ValueError): stop('failed', 'The program ended without handing over a number.', code, last)
names = {x['name'] for x in made['values'] + made['figures']}; lost = [h for h in order['hands'] if h not in names]
if not made['values']: stop('failed', 'The program ended without handing over a number.', code, last)
if lost: stop('failed', f'The program ended without {", ".join(lost)}.', code, last)
why = changed()
if why: stop('failed', why)
read = lambda name: b64encode(open(os.path.join(at, name), 'rb').read()).decode()
with open(order['program'], encoding='utf-8') as f: program = f.read()
keep(state='complete', ended=now(), exit=0, on=made['on'], packages=made['packages'])
whole = {**record, 'program': program, 'sha': order['sha'], 'inputs': order['inputs'], 'helper': order['helper'], 'rules': made['rules'], 'values': made['values'], 'figures': [{**f, 'pdf': read(f['name'] + '.pdf'), 'png': read(f['name'] + '.png')} for f in made['figures']], 'printed': said.decode('utf-8', 'replace')}
write(os.path.join(at, RESULT), whole); write(RESULT, whole)
print(f'\\nSaved "{RESULT}". Choose this file in Trellis.')
if os.path.exists('${EXPECTED}'):
    with open('${EXPECTED}', encoding='utf-8') as f: want = json.load(f)['values']
    got = {v['name']: v['value'] for v in made['values']}; near = lambda a, b: abs(a - b) <= max(1e-9, 1e-3 * max(abs(a), abs(b)))
    off = [f"{v['name']} was {v['value']!r} and is now {got.get(v['name'])!r}" for v in want if v['name'] not in got or not near(v['value'], got[v['name']])]
    print(f'{len(want) - len(off)} of {len(want)} numbers agree with the approved ones.' + ''.join('\\n' + x for x in off))
`;

/** One run outside Trellis, as its launcher recorded it. */
export type Run = { id: string; began: string; ended: string; python: string; on: string; packages: Record<string, string> };
/** Results of a program that ran on the person's own hardware. */
export type Brought = { ran: Ran; program: string; on: string; run?: Run };
/** A run that did not finish. It brings no results, only what went wrong. */
export type Broken = { stopped: string; run: Pick<Run, 'id'> };

const NOT = `This is not a file with results. Choose the file “${RESULTS}” that was saved when the program had finished.`, START_OF = { pdf: '%PDF-', png: '\x89PNG' };
export function readBrought(data: Buffer, order: Order): Brought | Broken {
  let got: Record<string, unknown>; try { got = JSON.parse(data.toString('utf8')); } catch { throw new Plain(NOT); }
  if (got?.format === 'trellis-results') throw new Plain('This file does not say whether the program finished, because an older version of Trellis made it. Save the folder again, and start the program there with: python run.py');
  if (got?.format !== 'trellis-run') throw new Plain(NOT);
  const text = (k: string) => (typeof got[k] === 'string' ? (got[k] as string).replace(/\s+/g, ' ').trim().slice(0, 300) : ''), no = (why: string): never => { throw new Plain(`The results cannot be used. ${why}`); };
  if (!/^[\w.-]{8,80}$/.test(text('id'))) no('The record of the run has no id.');
  if (got.order !== order.id) no('They are from another program or other files than the ones that are approved now. Save the folder again and run it there.');
  const id = text('id');
  if (got.state === 'failed' || got.state === 'interrupted') return { stopped: String(got.error ?? '').trim().slice(-3000) || 'No reason was given.', run: { id } };
  if (got.state !== 'complete' || got.exit !== 0) no('The program has not finished.');
  for (const k of ['began', 'ended', 'python', 'on']) if (!text(k)) no(`The record of run ${id} does not say “${k}”.`);
  if (typeof got.program !== 'string' || print(got.program) !== order.sha || got.sha !== order.sha) no('The program that ran is not the one you approved.');
  const inputs = (got.inputs ?? {}) as Record<string, unknown>, other = Object.entries(order.inputs).find(([f, x]) => inputs[f] !== x); if (other) no(`${other[0]} was not the file of this project.`);
  const figures = Array.isArray(got.figures) ? (got.figures as Record<string, unknown>[]) : [], ran = handed(got, (f, ext) => { const x = figures.find((y) => y.name === f.name)?.[ext], d = typeof x === 'string' ? Buffer.from(x, 'base64') : null; return d && d.length <= 10_000_000 && d.subarray(0, START_OF[ext].length).toString('latin1') === START_OF[ext] ? d : null; }, typeof got.printed === 'string' ? got.printed : '', order.hands);
  if ('error' in ran) return no(ran.error);
  const packages = Object.fromEntries(Object.entries((got.packages ?? {}) as Record<string, unknown>).flatMap(([k, v]) => (typeof v === 'string' ? [[k.slice(0, 80), v.slice(0, 80)]] : [])).slice(0, 100));
  return { ran, program: got.program as string, on: text('on'), run: { id, began: text('began'), ended: text('ended'), python: text('python'), on: text('on'), packages } };
}
