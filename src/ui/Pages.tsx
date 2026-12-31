// Each kind of work has a page of its own. Which one a step gets follows from what it does, so it is the same in every plan.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { opened, readCode, readResults, readStages, RESULTS } from '../shared/code.ts';
import { COVERED, DESCRIBED, heading, modelsOf, near, RECOMPUTED, rounds, STAGED, verdict } from '../shared/plan.ts';
import { parse } from '../shared/sources.ts';
import { isTex, type Job, type RegionBox, type Result, type RevisionTarget, type Section, type Step, type There } from '../shared/types.ts';
import { describeRegion } from '../shared/revision.ts';
import { REGION_PRESETS } from './DeckEditor.tsx';
import { app, away, list } from './bridge.ts';
import { mostVisibleSlide, standalonePythonNote } from './review.ts';
import { Words } from './Sheet.tsx';
import { colorOf } from './Weave.tsx';

export type Kind = 'library' | 'review' | 'plan' | 'program' | 'running' | 'coding' | 'results' | 'choice' | 'ideas' | 'reviews' | 'paper' | 'slides' | 'text' | 'given';
export function kindOf(s: Step, steps: Step[], text = ''): Kind {
  const opens = (what: 'finds' | 'runs') => steps.some((x) => x[what] && s.needs.includes(x.id));
  return s.finds ? 'library' : s.codes ? 'program' : s.runs ? (steps.some((x) => x.codes && s.needs.includes(x.id)) ? 'running' : 'coding') : s.ideas ? 'ideas' : s.reviews ? 'reviews' : s.picks ? 'choice' : s.kind === 'you' ? 'given' : s.slides || /\\documentclass(\[[^\]]*\])?\{beamer\}/.test(text) ? 'slides' : isTex(s.file) ? 'paper' : opens('runs') ? 'results' : s.lock ? 'plan' : opens('finds') ? 'review' : 'text';
}

type Draw = 'lines' | 'code' | 'table' | 'chart' | 'list' | 'cards' | 'page' | 'slide' | 'lock' | 'timeline';
type Part = [Draw, string, string];
/** What is on each page: the name of its tab, the main part, and what stands beside it. {worker} and {checker} are the models. */
export const PAGES: Record<Kind, { tab: string; main: Part[]; side: Part[] }> = {
  library: { tab: 'Sources', main: [['list', 'The sources it found', 'Each with authors, year, how often it is cited and why it was chosen. You keep the ones you want.']], side: [['lines', 'The source you select', 'Its abstract, its page on the web, and a free copy if there is one.']] },
  review: { tab: 'Review', main: [['lines', 'The text', 'Beside each paragraph you see what it rests on.']], side: [['list', 'Sources it uses', 'How often each one is cited, and which are not used at all.']] },
  plan: { tab: 'Plan', main: [['cards', 'The plan, part by part', 'For example the question, the data, the method, the main measure, and what would speak against the idea.']], side: [['lock', 'Locked once you approve', 'Results that come later cannot change the plan. Only you can unlock it, and the reason is kept.']] },
  program: { tab: 'Program', main: [['lines', 'How it works', 'Stage by stage, in plain words, with the part of the plan that each one carries out. {checker} compares the words with the code. Nothing runs until you approve it.'], ['list', 'What comes out', 'Every number and figure, with its meaning.']], side: [['code', 'The program', 'Written by {worker}. You can open the code of each stage, or read all of it.'], ['list', 'Where it runs', 'In Trellis on this Mac, or on your own hardware, and what has to be installed there.']] },
  running: { tab: 'Run', main: [['chart', 'Figures', 'Drawn by the approved program. It is run exactly as it is.'], ['lines', 'The report', 'Written from the results only. A program compares every number in it.']], side: [['table', 'Numbers', 'If the program runs here, {checker} writes one of its own and both must agree. If it needs your own hardware, you run it there and bring the results back.']] },
  coding: { tab: 'Results', main: [['code', 'The program', 'Written by {worker}. {checker} writes a second one without seeing it, and you can read both.'], ['lines', 'What it printed', 'Remarks about the data, as the program ran.']], side: [['table', 'Numbers, calculated twice', 'Each number from both programs, side by side. A difference is marked.'], ['chart', 'Figures', 'Drawn by the program.']] },
  results: { tab: 'Results', main: [['lines', 'The findings', 'Beside each paragraph you see which calculation it rests on.']], side: [['table', 'Numbers it can use', 'All numbers of the program. Those in the text are marked.'], ['chart', 'Figures', 'The figures of the program.']] },
  choice: { tab: 'Options', main: [['cards', 'Two to four options', 'Each with what speaks for it and its risk. You choose one with a click.']], side: [['lines', 'What the agents would choose', '{worker} and {checker} each say what they would choose, without seeing the other’s answer first.']] },
  ideas: { tab: 'Ideas', main: [['cards', 'Three ideas from each model', '{models} do not see each other’s ideas. Each idea says what it would add and what could go wrong. You choose one with a click.']], side: [['lines', 'What they would choose', 'Each then names the best one, without being told who proposed it.']] },
  reviews: { tab: 'Reviews', main: [['cards', 'One review from each model', '{models} review the same files, and none sees what the others say. Each says what is good, what must be fixed and how, and what it recommends.']], side: [['list', 'Reviewers', 'All reviews are kept, under the name of their model.']] },
  paper: { tab: 'Paper', main: [['page', 'The finished pages', 'You can switch to the evidence for each paragraph.']], side: [['list', 'Contents', 'Jump to a section in the current view.'], ['list', 'References', 'A program looks each one up in your files.']] },
  slides: { tab: 'Slides', main: [['slide', 'One slide at a time', 'Go through them with the arrow keys.']], side: [['list', 'All slides', 'The titles in order, so you can see the thread of the talk.']] },
  text: { tab: 'Document', main: [['lines', 'The text', 'Beside each paragraph you see what it rests on.']], side: [] },
  given: { tab: 'Document', main: [['page', 'What you provide', 'A file, or something you write here.']], side: [] },
};

/** The same where no second agent checks the step. */
const ALONE: Partial<Record<Kind, { tab: string; main: Part[]; side: Part[] }>> = {
  program: { ...PAGES.program, main: [['lines', 'How it works', 'Stage by stage, in plain words, with the part of the plan that each one carries out. Nothing runs until you approve it.'], PAGES.program.main[1]!] },
  running: { ...PAGES.running, side: [['table', 'Numbers', 'From the approved program. If it runs here, it runs twice and must give the same numbers. If it needs your own hardware, you run it there and bring the results back.']] },
  coding: { ...PAGES.coding, main: [['code', 'The program', 'Written by {worker}. You can read it.'], PAGES.coding.main[1]!], side: [['table', 'Numbers', 'Each number that the program calculated.'], PAGES.coding.side[1]!] },
  choice: { ...PAGES.choice, side: [['lines', 'What the agent would choose', '{worker} says what it would choose, and why.']] },
};

type Box = [number, number, number, number, 1?];
const rows = (list: [number, number, 1?][], gap = 13): Box[] => list.map(([x, w, on], i) => [x, 8 + i * gap, w, 5, on]);
const DRAWN: Record<Draw, Box[]> = {
  lines: rows([[11, 150], [11, 178], [11, 166], [11, 120], [11, 172], [11, 90]]), code: rows([[36, 60, 1], [36, 92], [36, 74, 1], [50, 110], [50, 84], [64, 70, 1]]),
  table: [0, 1, 2, 3, 4].flatMap((r): Box[] => [[14, 8 + r * 16, 70, 5], [110, 8 + r * 16, 30, 5, 1], [156, 8 + r * 16, 30, 5, 1]]), chart: [[14, 6, 2, 74], [14, 78, 172, 2], [34, 44, 22, 34, 1], [72, 26, 22, 52, 1], [110, 36, 22, 42, 1], [148, 14, 22, 64, 1]],
  list: [0, 1, 2, 3].flatMap((r): Box[] => [[26, 8 + r * 20, 9, 9, 1], [44, 7 + r * 20, 130 - r * 14, 5], [44, 15 + r * 20, 70, 3]]), cards: [[8, 6, 86, 36], [106, 6, 86, 36], [8, 50, 86, 36], [106, 50, 86, 36], [16, 13, 40, 4, 1], [114, 13, 40, 4, 1], [16, 57, 40, 4, 1], [114, 57, 40, 4, 1]],
  page: [[62, 2, 76, 88], [76, 12, 48, 4, 1], [70, 24, 60, 3], [70, 31, 60, 3], [70, 38, 44, 3], [70, 50, 60, 22, 1], [70, 78, 52, 3]], slide: [[22, 4, 156, 84], [36, 16, 84, 6, 1], [36, 34, 62, 4], [36, 46, 70, 4], [36, 58, 54, 4], [122, 34, 42, 40, 1]], timeline: [[29, 8, 1.5, 76], ...[0, 1, 2, 3].flatMap((r): Box[] => [[25, 7 + r * 21, 9, 9, 1], [44, 6 + r * 21, 36, 5, 1], [44, 14 + r * 21, 130 - r * 16, 4]])], lock: [[84, 38, 32, 26, 1], [90, 20, 4, 18], [106, 20, 4, 18], [90, 18, 20, 4]],
};
const FRAME = new Set<Draw>(['cards', 'page', 'slide']);
export const Sketch = ({ d }: { d: Draw }) => <svg className="sketch" viewBox="0 0 200 92" preserveAspectRatio="xMidYMid meet" aria-hidden="true">{DRAWN[d].map(([x, y, w, h, on], i) => <rect key={i} x={x} y={y} width={w} height={h} rx={h > 20 ? 4 : 1.500} className={h > 30 && FRAME.has(d) && !on ? 'fr' : on ? 'on' : ''} />)}</svg>;

const AS: Record<Section['show'], Draw> = { text: 'lines', list: 'list', table: 'table', cards: 'cards', timeline: 'timeline' };
/** The page of a step that has made nothing yet: what it will do, and how the page will look. */
function Instructions({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  if (text.length <= 400) return <p className="todo">{text}</p>;
  const chunks = text.match(/[\s\S]{1,380}(?:\s+|$)|[\s\S]{380}/g) ?? [text];
  return <div className="todo"><p style={{ whiteSpace: 'pre-wrap' }}>{expanded ? chunks.map((part, i) => <span key={i}>{part}</span>) : chunks[0]!.trimEnd() + '…'}</p>
    <button className="lk" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? 'Collapse instructions' : 'Show full instructions'}</button></div>;
}

export function Blank({ s, kind, steps, head, says, limits, onOpen, onAdd }: { /** Pages that its files allow for each part. */ limits?: string | undefined; s: Step; kind: Kind; steps: Step[]; head: string; says: string; /** Missing while the step is not in the plan. */ onOpen?: (id: string) => void; /** Adds a file that this step can open. */ onAdd?: () => void }) {
  const fill = (t: string) => t.replaceAll('{models}', list(modelsOf(s).map((c) => c.name))).replaceAll('{worker}', s.worker?.name ?? 'One agent').replaceAll('{checker}', s.checker?.name ?? 'Another'), own = (beside: boolean) => s.page!.filter((p) => p.beside === beside).map((p): Part => [AS[p.show], p.title, p.what]), { main, side } = s.page ? { main: own(false), side: own(true) } : (!s.checker && ALONE[kind]) || PAGES[kind];
  const pane = ([d, title, what]: Part) => <section key={title} className="pane"><h3>{title}</h3><p className="g">{fill(what)}</p><Sketch d={d} /></section>;
  return <div className="blank">{head && <h2>{head}</h2>}<Instructions text={says} key={says} />{limits && <p className="g">Page limits from {limits}</p>}
    {onAdd && <div className="row"><span className="g">Inputs</span>{steps.filter((x) => s.needs.includes(x.id)).map((x) => (onOpen ? <button key={x.id} className="chip" onClick={() => onOpen(x.id)}><i className="dot" style={{ background: colorOf(x) }} />{x.name}</button> : <span key={x.id} className="chip"><i className="dot" style={{ background: colorOf(x) }} />{x.name}</span>))}<button className="b sm" title="Select one or more files for this step" onClick={onAdd}>Add a file</button></div>}
    <h2>How this page will look</h2><div className={side.length && main.length ? 'desk' : 'alone'}><div>{main.map(pane)}</div>{side.length > 0 && <aside>{side.map(pane)}</aside>}</div></div>;
}

/** The files of a program step: its programs, numbers and figures. */
export function useMade(id: string | undefined, which: number | 'draft' | undefined, sha = '') {
  const [files, setFiles] = useState<Record<string, Uint8Array>>({}), [figures, setFigures] = useState<Record<string, string>>({});
  useEffect(() => { let live = true; setFiles({}); if (id && which !== undefined) void app.files(id, which).then((f) => live && setFiles(f), () => {}); return () => { live = false; }; }, [id, which, sha]);
  useEffect(() => { const made = Object.fromEntries(Object.entries(files).filter(([n]) => n.endsWith('.png')).map(([n, d]) => [n, URL.createObjectURL(new Blob([d as Uint8Array<ArrayBuffer>], { type: 'image/png' }))])); setFigures(made); return () => Object.values(made).forEach((u) => URL.revokeObjectURL(u)); }, [files]);
  const text = (n: string) => (files[n] ? new TextDecoder().decode(files[n]) : '');
  return { figures, text, ...useMemo(() => { const read = (n: string) => { try { return JSON.parse(text(n)) as Made; } catch { return null; } }; return { first: read('results.json'), second: read('second-results.json') }; }, [files]) };
}
type Made = { on?: string; rules?: string; values: { name: string; value: number; meaning: string }[]; figures?: { name: string; caption: string }[] };
const short = (n: number) => String(Number(n.toPrecision(6)));
const Figures = ({ made, urls }: { made: Made | null; urls: Record<string, string> }) => made?.figures?.length ? <section className="pane"><h3>{made.figures.length > 1 ? 'Figures' : 'Figure'}</h3>{made.figures.map((f) => urls[`${f.name}.png`] && <span key={f.name} className="fig"><img src={urls[`${f.name}.png`]} alt={f.caption} /><small>{f.caption}</small></span>)}</section> : null;

const PY = /(#[^\n]*)|("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|\b(and|as|assert|break|class|continue|def|del|elif|else|except|False|finally|for|from|global|if|import|in|is|lambda|None|not|or|pass|raise|return|True|try|while|with|yield)\b/g;
/** A program with line numbers. */
export function Code({ text, from = 1 }: { text: string; /** The number of its first line. */ from?: number }) {
  const out: ReactNode[] = []; let at = 0;
  for (const m of text.matchAll(PY)) { out.push(text.slice(at, m.index), <span key={m.index} className={m[1] ? 'cm' : m[2] ? 'st' : 'kw'}>{m[0]}</span>); at = m.index + m[0].length; }
  return <div className="code"><pre className="ln" aria-hidden="true">{text.split('\n').map((_, i) => i + from).join('\n')}</pre><pre>{out}{text.slice(at)}</pre></div>;
}

const DOUBTS: Record<string, string> = { [COVERED]: 'What is missing from the plan', [DESCRIBED]: 'A description does not fit its code', [STAGED]: 'Something is not described' };
/** What goes into a program, what happens there stage by stage, and what comes out. What goes in and out is read from the program itself. */
function Works({ text, files, results, by, onFix }: { text: string; files: string[]; results: Result[]; by: string | undefined; onFix?: ((r: Result) => void) | undefined }) {
  const { stages } = readStages(text), { values, figures, rules, open } = readResults(text), uses = opened(text, files), doubts = results.filter((r) => !r.pass && DOUBTS[r.check]), judged = results.find((r) => r.check === DESCRIBED), planned = stages.some((s) => s.plan.length);
  return <>
    {doubts.map((r) => <section key={r.check} className="pane doubt"><h3>{DOUBTS[r.check]}</h3><p>{r.reason}</p>{r.quote && <p className="g">“{r.quote}”</p>}{onFix && <div className="row"><button className="b sm" onClick={() => onFix(r)}>Ask {by ?? 'author'} to fix this</button></div>}</section>)}
    <section className="pane"><h3>What goes in</h3><p>{uses.length ? list(uses) : 'The program names none of the files it was given.'}</p></section>
    {stages.length > 0 && <><ol className="stages">{stages.map((s, i) => <li key={i}><h3>{s.title}</h3><p>{s.says}</p>{planned && <p className="g">{s.plan.length ? <>From the plan: {s.plan.map((p) => `“${p}”`).join(' ')}</> : 'It names no part of the plan.'}</p>}<details><summary>Show the code</summary><Code text={s.code} from={s.from} /></details></li>)}</ol>
      <p className="g">{by ?? 'An agent'} wrote these descriptions. {!judged ? 'Nobody has compared them with the code.' : judged.pass ? `${judged.model} compared them with the code and found no difference. It can be wrong.` : `${judged.model} compared them with the code and found a difference.`}</p></>}
    <section className="pane"><h3>What comes out</h3>{rules.map((r) => <p key={r} className="g">{r}</p>)}<table className="nums"><tbody>{values.map((v) => <tr key={v.name}><td>{v.name.replaceAll('_', ' ')}<small>{v.meaning}</small></td><td className="g">Number</td></tr>)}{figures.map((v) => <tr key={v.name}><td>{v.name.replaceAll('_', ' ')}<small>{v.meaning}</small></td><td className="g">Figure</td></tr>)}{open.map((n) => <tr key={n}><td>{n.replaceAll('_', ' ')}<small>What it means is put together while the program runs.</small></td><td /></tr>)}</tbody></table>
      {!values.length && !figures.length && !open.length && <p>Its results get their names while the program runs.</p>}<p className="g">The values are in the step that runs this program.</p></section></>;
}

/** A program that has not been run: how it works or its text, and beside it where it runs. */
export function Written({ text, code, files, results, by, onSave, onFix }: { text: string; /** Its text is shown, not how it works. */ code: boolean; /** The names of the files it was given. */ files: string[]; results: Result[]; /** Who wrote it. */ by: string | undefined; /** Saves everything it needs to run somewhere else. */ onSave?: (() => void) | undefined; /** Opens Ask for a change prefilled with a failed check. */ onFix?: ((r: Result) => void) | undefined }) {
  const { says, apart, packages, hands, differs } = readCode(text), staged = readStages(text).stages.length > 0;
  return <div className="desk"><div>{!code && <Works {...{ text, files, results, by, onFix }} />}{(code || !staged) && <Code text={text} />}</div><aside>{differs.length > 0 && <section className="pane differs"><h3>Where it differs from the plan</h3><ul>{differs.map((d) => <li key={d}>{d}</li>)}</ul><p className="g">By approving the program you agree to this.</p></section>}{says && <section className="pane"><h3>What it does</h3><p className="said">{says}</p></section>}
    <section className="pane"><h3>Where it runs</h3><p>{apart ? 'On your own hardware. You run it there and bring the results back.' : 'In Trellis, on this Mac. It can open only its files, and not the internet.'}</p>{packages && <p className="g">It needs {packages}.</p>}{onSave && <><p className="g">To run it without Trellis, save a folder with the program, its files, the exact versions it needs, and how to run it.</p><button className="b" onClick={onSave}>Save the folder</button></>}</section>{code && hands.length > 0 && <section className="pane"><h3>What it hands over</h3><p>{list(hands.map((h) => h.replaceAll('_', ' ')))}</p><p className="g">A run that ends without one of these does not count.</p></section>}</aside></div>;
}

/** For a program that runs on the person's own hardware: take it there, and bring the results back. */
const PREPARE = 'python3 -m venv env\n. env/bin/activate\npython -m pip install -q -r requirements.txt';
/** Runs it on a computer the person reaches with ssh, and shows how that goes. */
function Far({ id, job, act }: { id: string; job?: Job | undefined; act: (f: () => Promise<unknown>) => Promise<boolean> }) {
  const [x, setX] = useState<There>({ host: job?.host ?? '', slurm: job?.slurm ?? false, options: job?.options || '--time=01:00:00\n--gres=gpu:1', setup: job?.setup ?? PREPARE, folder: job?.folder ?? '~/trellis-runs' }), [busy, setBusy] = useState(false), set = (y: Partial<There>) => setX((z) => ({ ...z, ...y })), wait = (f: () => Promise<unknown>) => { setBusy(true); void act(f).finally(() => setBusy(false)); };
  const area = (k: 'options' | 'setup', label: string, about: string) => <div className="fld"><label htmlFor={`far-${k}`}>{label}</label><small className="g">{about}</small><textarea id={`far-${k}`} className="inp mono" rows={3} spellCheck={false} value={x[k]} onChange={(e) => set({ [k]: e.target.value })} /></div>;
  if (job && job.state !== 'ended') return <section className="far on"><h3>{job.note.replace(/\.$/, '')}</h3><p className="g">Run {job.id}{job.job ? `, ${job.slurm ? `job ${job.job}` : `process ${job.job}`} on ${job.host}` : ''}.{job.seen ? ` Last looked at ${new Date(job.seen).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}.` : ''} You can close Trellis. The run goes on, and is found again.</p>
    {job.said && <pre className="printed">{job.said}</pre>}<div className="row left"><button className="b" disabled={busy} onClick={() => wait(() => app.lookJob(id))}>Look now</button><button className="b" disabled={busy} onClick={() => wait(() => app.stopJob(id))}>Stop it there</button></div></section>;
  return <section className="far">{job && <div className={job.failed ? 'why err' : 'why'}>{job.note}{job.failed && <> <button className="lk" disabled={busy} onClick={() => wait(() => app.lookJob(id))}>Look again</button></>}</div>}
    <div className="fld"><label htmlFor="far-host">Computer</label><small className="g">The name you use with ssh. It has to let you in without a password, for example with a key.</small><input id="far-host" className="inp" value={x.host} placeholder="me@cluster.example.edu" spellCheck={false} onChange={(e) => set({ host: e.target.value })} /></div>
    <label className="tick"><input type="checkbox" checked={x.slurm} onChange={(e) => set({ slurm: e.target.checked })} /> It starts jobs with Slurm</label>
    {x.slurm && area('options', 'What to ask Slurm for', 'One setting on each line, as after #SBATCH.')}
    <details><summary>Preparation and folder</summary>{area('setup', 'Before the program starts', 'These lines run there first, in the folder of the run. Use them to load modules and to install what the program needs.')}<div className="fld"><label htmlFor="far-folder">Folder there</label><small className="g">Each run gets a folder of its own in it.</small><input id="far-folder" className="inp mono" value={x.folder} spellCheck={false} onChange={(e) => set({ folder: e.target.value })} /></div></details>
    <p className="g">The program and the files it opens are copied to that computer. Trellis uses your own ssh and never sees a password.</p>
    <button className="b k" disabled={busy || !x.host.trim()} onClick={() => wait(() => app.sendJob(id, x))}>{busy ? 'Sending…' : 'Send it and start it there'}</button></section>;
}

export function Bring({ id, code, n, apart, job, act, onDone, onHere }: { id: string; code: Step; n: number; apart: boolean; job?: Job | undefined; act: (f: () => Promise<unknown>) => Promise<boolean>; onDone: () => void; onHere: () => void }) {
  const [text, setText] = useState(''); useEffect(() => { let live = true; void app.read(code.id, n).then((t) => live && setText(t), () => {}); return () => { live = false; }; }, [code.id, n]);
  const { packages } = readCode(text), still = !job || job.state === 'ended';
  return <div className="none give"><h2>Run it on your own hardware</h2><p>{apart ? `${code.name} is made for hardware that Trellis cannot use itself.` : `Trellis can run ${code.name} here. If you would rather run it yourself, this is how.`}</p>
    {still && <h3 className="or">With ssh</h3>}<Far key={job?.id ?? ''} id={id} job={job} act={act} />
    {still && <><h3 className="or">By hand</h3><ol className="steps"><li><b>Take the program there.</b> The folder holds the program, its files, and how to run it.{away ? <p className="g">Save it at the computer where Trellis runs.</p> : <div><button className="b k" onClick={() => void act(() => app.kit(id))}>Save the folder</button></div>}</li>
      <li><b>Run it.</b> In that folder, run <code>python -m pip install -r requirements.txt</code> once, and then <code>python run.py</code>{packages && <p className="g">It installs {packages}.</p>}</li>
      <li><b>Bring the results back.</b> A run that finished leaves one file, called “{RESULTS}”. If it stopped with an error, choose “run.json” in the newest folder under “runs” instead, and the program can be corrected.<div><button className="b" onClick={() => void act(() => app.give(id, null)).then((ok) => ok && onDone())}>Choose the results</button></div></li></ol></>}
    {!apart && <p><button className="lk" onClick={onHere}>Let Trellis run it here</button></p>}</div>;
}

export function Coding({ id, which, sha, s, by, results }: { /** Who wrote the program. */ by?: string; id: string; which: number | 'draft'; sha: string; s: Step; results: Result[] }) {
  const { figures, text, first, second } = useMade(id, which, sha), [other, setOther] = useState(false), printed = text('printed.txt'), agree = results.find((r) => r.check === RECOMPUTED);
  const theirs = (n: string) => second?.values.find((v) => v.name === n)?.value;
  const firstCode = text('program.py'), secondCode = text('second-program.py');
  const single = !second && (!!first?.on || !s.checker);
  const runNote = standalonePythonNote({ single, programs: single ? [firstCode] : [firstCode, secondCode] });
  return <div className="desk"><div>
      <div className="seg" role="group" aria-label="Which program" hidden={single}><button aria-pressed={!other} onClick={() => setOther(false)}>The program{by ? `, by ${by}` : ''}</button><button aria-pressed={other} onClick={() => setOther(true)}>The second{s.checker ? `, by ${s.checker.name}` : ''}</button></div>
      <Code text={(other ? secondCode : firstCode) || (other ? '# It did not finish.' : '')} />
      {!other && printed && <section className="pane"><h3>What it printed</h3><pre className="printed">{printed.trim()}</pre></section>}
      {first?.on && <p>It ran on your own hardware: {first.on}.</p>}<p className="g">{runNote}</p></div>
    <aside>{first && <section className="pane"><h3>Numbers</h3>{agree && <p className={agree.pass ? 'g' : 'err'}>{verdict(agree) === 'passed' ? 'Both programs agree.' : agree.reason}</p>}
      <table className="nums"><thead><tr><th>Name</th><th className="n">First</th>{second && <th className="n">Second</th>}</tr></thead><tbody>{first.values.map((v) => { const w = theirs(v.name), ok = w !== undefined && (near(v.value, w) || (!!agree?.pass && rounds(v.value, w))); return <tr key={v.name} className={second && !ok ? 'off' : ''}><td>{v.name.replaceAll('_', ' ')}<small>{v.meaning}</small></td><td className="n">{short(v.value)}</td>{second && <td className="n">{w === undefined ? 'missing' : short(w)}{!ok && <small>differs</small>}</td>}</tr>; })}</tbody></table>
      {first.rules && <p className="g">{first.rules}</p>}</section>}<Figures made={first} urls={figures} /></aside></div>;
}

/** Findings, beside the numbers and figures they can use. */
export function Findings({ text, run, which, onOpen, children }: { text: string; run: Step; which: number | undefined; onOpen: (id: string) => void; children: ReactNode }) {
  const { figures, first } = useMade(run.id, which), said = useMemo(() => [...text.matchAll(/\d[\d,]*(?:\.(\d+))?/g)].map((m) => ({ n: Number(m[0].replaceAll(',', '')), by: 0.5001 * 10 ** -(m[1]?.length ?? 0) })), [text]);
  const used = (v: number) => said.some(({ n, by }) => [Math.abs(v), Math.abs(v) * 100].some((x) => Math.abs(x - n) <= by));
  return <div className="desk"><div>{children}</div><aside>{first && <section className="pane"><h3>Numbers from {run.name}</h3><table className="nums"><tbody>{first.values.map((v) => <tr key={v.name} className={used(v.value) ? '' : 'un'}><td>{v.name.replaceAll('_', ' ')}<small>{v.meaning}</small></td><td className="n">{short(v.value)}<small>{used(v.value) ? 'in the text' : 'not used'}</small></td></tr>)}</tbody></table><button className="lk" onClick={() => onOpen(run.id)}>See the programs</button></section>}<Figures made={first} urls={figures} /></aside></div>;
}

/** A text about sources, beside the sources. */
export function Review({ text, list, which, act, children }: { text: string; list: Step; which: number | undefined; act: (f: () => Promise<unknown>) => Promise<boolean>; children: ReactNode }) {
  const [from, setFrom] = useState(''); useEffect(() => { let live = true; if (which) void app.read(list.id, which).then((t) => live && setFrom(t), () => {}); return () => { live = false; }; }, [list.id, which]);
  const all = useMemo(() => parse(from).list.map((f) => ({ ...f, times: text.split(new RegExp(`(?<![\\w-])${f.key.replace(/[^\w-]/g, '\\$&')}(?![\\w-])`)).length - 1 })).sort((a, b) => b.times - a.times), [from, text]), used = all.filter((f) => f.times).length;
  return <div className="desk"><div>{children}</div><aside>{all.length > 0 && <section className="pane"><h3>Sources</h3><p className="g">It uses {used} of {all.length}.</p><ul className="cites">{all.map((f) => <li key={f.key} className={f.times ? '' : 'un'}><button className="lk" disabled={!f.url} onClick={() => void act(() => app.visit(list.id, which!, f.key))}>{f.title}</button><small>{[f.authors[0] && (f.authors.length > 1 ? `${f.authors[0]} and others` : f.authors[0]), f.year].filter(Boolean).join(', ').replace(/$/, '. ').replace(/^\. $/, '')}{f.times ? `Cited ${f.times === 1 ? 'once' : `${f.times} times`}` : 'Not used'}</small></li>)}</ul></section>}</aside></div>;
}

/** The parts of a text with headings. */
export const partsOf = (text: string) => { const out: { title: string; text: string }[] = []; for (const l of text.split('\n')) { const h = /^#{1,3}\s+(.+?)\s*#*$/.exec(l); if (h) out.push({ title: h[1]!.replace(/[*_`]/g, ''), text: '' }); else if (out.length) out.at(-1)!.text += `${l}\n`; else if (l.trim()) out.push({ title: '', text: `${l}\n` }); } return out.filter((p) => p.text.trim()); };
/** A finished text, laid out in the parts this step was given. Whatever else is in it is shown too. */
function Laid({ text, page }: { text: string; page: Section[] }) {
  const [top = '', ...rest] = text.split(/^##(?=\s)/m), parts = rest.map((p) => { const i = p.search(/\n|$/), title = p.slice(0, i).replace(/[#*_`]/g, '').trim(); return { title, text: p.slice(i + 1), as: page.find((x) => heading(x.title) === heading(title)) }; });
  const one = (p: (typeof parts)[number], i: number) => { const [lead = '', ...cards] = p.as?.show === 'cards' ? p.text.split(/^###(?=\s)/m) : [p.text]; return <section key={i} className={`pane as-${p.as?.show ?? 'text'}`}><h3>{p.title}</h3>{lead.trim() && <Words text={lead} />}{cards.length > 0 && <div className="cds">{cards.map((c, j) => <Words key={j} text={`###${c}`} />)}</div>}</section>; };
  // Long tables need the width of the sheet. Keep all sections in reading
  // order so the shorter ones can share the space between full-width tables.
  const wide = (p: (typeof parts)[number]) => /^\s*\|?(?:[ \t]*:?-+:?[ \t]*\|){2,}[ \t]*:?-+:?[ \t]*\|?[ \t]*$/m.test(p.text)
    || (p.as?.show === 'cards' && /^\s*\|.+\|/m.test(p.text));
  if (parts.some(wide))
    return <>{top.trim() && <Words text={top} />}<div className="parts laid">{parts.map(one)}</div></>;
  const side = parts.filter((p) => p.as?.beside), main = parts.filter((p) => !p.as?.beside);
  return <>{top.trim() && <Words text={top} />}<div className={side.length && main.length ? 'desk' : 'alone'}><div>{main.map(one)}</div>{side.length > 0 && <aside>{side.map(one)}</aside>}</div></>;
}
export const Plan = ({ text, says, page }: { text: string; /** Empty if it is not locked. */ says: string; page?: Section[] }) => <>{says && <p className="why seal"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>{says}</p>}{page ? <Laid text={text} page={page} /> : <div className="parts">{partsOf(text).map((p, i) => <section key={i} className="pane">{p.title && <h3>{p.title}</h3>}<Words text={p.text} /></section>)}</div>}</>;

const plainTex = (t: string) => t.replace(/\\(?:emph|text\w*)\{([^{}]*)\}/g, '$1').replace(/\\([%&$#_])/g, '$1').replace(/\\[a-zA-Z]+\*?|[{}~]/g, ' ').replace(/\s+/g, ' ').trim();
/** What stands beside a paper: its parts, and the works it cites. */
export function Contents({ tex, says, onPart }: { tex: string; says: string; onPart: (title: string, occurrence: number) => void }) {
  // Percent-escapes in a URL are part of the reference, not a TeX comment.
  const body = tex.replace(/\\url\{[^{}]*\}|(?<!\\)%.*$/gm, (m) => m.startsWith('%') ? '' : m);
  const heads = [...body.matchAll(/\\(?:(sub)*section|chapter)\*?(?:\[[^\]]*\])?\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g)].map((m) => ({ sub: !!m[1], title: plainTex(m[2]!) }));
  const counts = new Map<string, number>();
  for (const cite of body.matchAll(/\\\w*cite\w*\*?(?:\[[^\]]*\])*\{([^}]+)\}/g)) {
    for (const key of new Set(cite[1]!.split(',').map((k) => k.trim()))) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const refs = [...body.matchAll(/\\bibitem\s*(?:\[(?:[^\][]|\{[^}]*\})*\])?\s*\{([^}]+)\}([\s\S]*?)(?=\\bibitem|\\end\{thebibliography\}|$)/g)].map((m) => ({
    says: m[2]!.split(/\\url\{([^{}]*)\}/g).map((p, i) => i % 2 ? p : plainTex(p)).join(' ').trim().replace(/ +([.,;])/g, '$1'),
    times: counts.get(m[1]!.trim()) ?? 0,
  }));
  return <aside><section className="pane"><h3>Contents</h3>{says && <p className="g">{says}</p>}<ol className="heads">{heads.map((h, i) => <li key={i} className={h.sub ? 'sub' : ''}><button className="lk" onClick={() => onPart(h.title, heads.slice(0, i).filter((x) => x.title === h.title).length)}>{h.title}</button></li>)}</ol></section>
    {refs.length > 0 && <section className="pane"><h3>References</h3>
      <ol className="cites">{refs.map((r, i) => <li key={i} className={r.times ? '' : 'un'}>
        {r.says}<small>{r.times ? `Cited ${r.times === 1 ? 'once' : `${r.times} times`}` : 'Listed, but not cited'}</small>
      </li>)}</ol>
    </section>}</aside>;
}

/** The titles of the slides, if the document has one page for each. */
export function titlesOf(tex: string, pages: number): string[] {
  const body = tex.replace(/(?<!\\)%.*$/gm, ''), main = plainTex(/\\title(?:\[[^\]]*\])?\{((?:[^{}]|\{[^{}]*\})*)\}/.exec(body)?.[1] ?? '') || 'Title';
  const all = [...body.matchAll(/\\maketitle|\\begin\{frame\}(?:<[^>]*>)?(?:\[[^\]]*\])*(?:\{((?:[^{}]|\{[^{}]*\})*)\})?([\s\S]*?)\\end\{frame\}/g)].map((m) => plainTex(m[1] ?? /\\frametitle\{((?:[^{}]|\{[^{}]*\})*)\}/.exec(m[2] ?? '')?.[1] ?? '') || (/^\\maketitle|\\titlepage/.test(m[0]) || /\\titlepage/.test(m[2] ?? '') ? main : ''));
  if (/\\begin\{thebibliography\}/.test(body.slice(body.lastIndexOf('\\end{frame}')))) all.push('References'); // outside a frame it becomes a page of its own
  return Array.from({ length: pages || all.length || 1 }, (_, i) => (all.length === pages || !pages ? all[i] : '') || `Slide ${i + 1}`);
}

export { mostVisibleSlide };

export function Slides({ id, which, sha, tex, pages, initialPage = 1, onPageChange, onMarkTarget, children }: { id: string; which: number | 'draft'; sha: string; tex: string; pages: number; initialPage?: number; onPageChange?: (page: number) => void; onMarkTarget?: ((target: RevisionTarget) => void) | undefined; children: (page: number) => ReactNode }) {
  const [urls, setUrls] = useState<string[] | null>(null);
  const titles = titlesOf(tex, urls?.length || pages);
  const clamp = (n: number) => Math.min(titles.length, Math.max(1, n));
  const [at, setAt] = useState(() => clamp(initialPage));
  const [marking, setMarking] = useState(false);
  const [region, setRegion] = useState<RegionBox | null>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const stageRef = useRef<HTMLDivElement>(null), lockRef = useRef<number>(0), restoredRef = useRef(false);

  useEffect(() => {
    let live = true, made: string[] = [];
    setUrls(null); restoredRef.current = false;
    void app.slideImages(id, which).then((imgs) => {
      if (!live) return;
      made = imgs.map((d) => URL.createObjectURL(new Blob([d as Uint8Array<ArrayBuffer>], { type: 'image/png' })));
      setUrls(made);
    }, () => live && setUrls([]));
    return () => { live = false; made.forEach((u) => URL.revokeObjectURL(u)); };
  }, [id, which, sha]);

  useEffect(() => { setAt(clamp(initialPage)); }, [id, which, initialPage]);
  useEffect(() => { setAt((x) => clamp(x)); }, [titles.length]);
  useEffect(() => { onPageChange?.(at); }, [at, onPageChange]);

  const scrollToSlide = (n: number, instant = false) => {
    const stage = stageRef.current; if (!stage) return;
    const el = stage.querySelector<HTMLElement>(`[data-page="${n}"]`); if (!el) return;
    lockRef.current = Date.now() + (instant ? 120 : 420);
    stage.scrollTo({ top: Math.max(0, el.offsetTop - stage.offsetTop - 8), behavior: instant ? 'auto' : 'smooth' });
  };

  useEffect(() => {
    if (!urls?.length || restoredRef.current) return;
    restoredRef.current = true;
    if (at > 1) requestAnimationFrame(() => scrollToSlide(at, true));
  }, [urls, at]);

  const jumpTo = (n: number) => {
    const next = clamp(n);
    setAt(next);
    if (urls?.length) scrollToSlide(next, false);
  };
  const go = (delta: number) => jumpTo(at + delta);

  const onScroll = () => {
    if (Date.now() < lockRef.current) return;
    const stage = stageRef.current; if (!stage) return;
    const frames = [...stage.querySelectorAll<HTMLElement>('[data-page]')];
    if (!frames.length) return;
    const vp = stage.getBoundingClientRect();
    const visible = mostVisibleSlide(frames.map((el) => el.getBoundingClientRect()), { top: vp.top, bottom: vp.bottom });
    setAt((cur) => (cur === visible ? cur : visible));
  };

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.target as Element).closest?.('input, textarea, select, [role=tablist]') || e.metaKey || e.altKey) return;
      if (e.key === 'Escape' && marking) { e.preventDefault(); setMarking(false); setRegion(null); return; }
      if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); go(1); }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(-1); }
    };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  }, [at, titles.length, urls?.length, marking]);

  const multi = !!urls?.length;
  const relPoint = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) };
  };
  const submitRegion = () => {
    if (!region || !onMarkTarget) return;
    onMarkTarget({ kind: 'region', page: at, label: titles[at - 1], region, version: which });
    setMarking(false);
    setRegion(null);
  };
  return <div className="deck">
    <ol aria-label="Slide outline">{titles.map((t, i) => <li key={i}><button aria-current={at === i + 1 ? 'page' : undefined} onClick={() => jumpTo(i + 1)}><i>{i + 1}</i>{t}</button></li>)}</ol>
    <div className="deck-main">
      {marking && multi && <div className="region-bar" role="region" aria-label="Mark slide region for revision">
        <span>Drag on Slide {at} or pick a region:</span>
        <div className="row">
          {REGION_PRESETS.map((p) => <button key={p.label} type="button" className="b sm" onClick={() => setRegion(p.box)}>{p.label}</button>)}
          {region && <button type="button" className="b sm k" onClick={submitRegion}>Revise {describeRegion(region)}</button>}
        </div>
      </div>}
      {urls === null ? <div className="slide-loading g">Preparing slides…</div>
        : multi ? <div className="slide-stage" ref={stageRef} onScroll={onScroll} tabIndex={0} aria-label="Slides preview">
          {urls.map((u, i) => <figure key={i} className={at === i + 1 ? 'slide-frame cur' : 'slide-frame'} data-page={i + 1}>
            <div className={`slide-img-wrap${marking && at === i + 1 ? ' marking' : ''}`}
              onPointerDown={(e) => { if (!marking || at !== i + 1) return; const p = relPoint(e); drag.current = p; setRegion({ x: p.x, y: p.y, w: 0.02, h: 0.02 }); e.currentTarget.setPointerCapture(e.pointerId); }}
              onPointerMove={(e) => { if (!marking || at !== i + 1 || !drag.current) return; const p = relPoint(e), a = drag.current; setRegion({ x: Math.min(a.x, p.x), y: Math.min(a.y, p.y), w: Math.max(0.02, Math.abs(p.x - a.x)), h: Math.max(0.02, Math.abs(p.y - a.y)) }); }}
              onPointerUp={() => { drag.current = null; }}>
              <img src={u} alt={`${titles[i] ?? `Slide ${i + 1}`} (${i + 1} of ${titles.length})`} draggable={false} />
              {marking && at === i + 1 && region && <div className="region-box" style={{ left: `${region.x * 100}%`, top: `${region.y * 100}%`, width: `${region.w * 100}%`, height: `${region.h * 100}%` }} />}
            </div>
            <figcaption className="g">Slide {i + 1} of {titles.length}{titles[i] && titles[i] !== `Slide ${i + 1}` ? ` · ${titles[i]}` : ''}</figcaption>
          </figure>)}
        </div> : children(at)}
      <p className="row deck-nav"><button className="b sm" disabled={at <= 1} onClick={() => go(-1)}>Back</button><span className="g" aria-live="polite">{at} of {titles.length}</span><button className="b sm" disabled={at >= titles.length} onClick={() => go(1)}>Next</button>{onMarkTarget && multi && <button type="button" className={`b sm${marking ? ' k' : ''}`} aria-pressed={marking} onClick={() => { setMarking((m) => !m); setRegion(null); }}>{marking ? 'Cancel marking' : 'Mark region to revise'}</button>}</p>
    </div>
  </div>;
}
