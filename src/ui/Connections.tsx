import { createPortal } from 'react-dom';
import { useEffect, useMemo, useRef, useState } from 'react';
import { apply, builtOn, redone } from '../shared/plan.ts';
import type { Change, Project, Step } from '../shared/types.ts';
import { dates, said } from '../shared/words.ts';
import { list, plain } from './bridge.ts';
import { feedbackRoutes, type Node, type Weave } from './layout.ts';

export type ConnectMode = { from?: string; pick: (id?: string) => void };
type Props = {
  steps: Step[];
  layout: Weave;
  workflowLoops: boolean;
  versions: Project['versions'];
  save?: (change: Change) => Promise<void>;
  mode?: ConnectMode;
};
type Point = { x: number; y: number };
type Pair = { from: string; to: string };
const point = (node: Node): Point => ({ x: node.left, y: node.top });
const position = (p: Point) => ({ left: `${p.x}%`, top: `${p.y}%` });

/** Preview the same change for a highlighted destination and for the confirmation dialog. */
function preview(steps: Step[], versions: Project['versions'], from: Step, to: Step, n: number, workflowLoops: boolean) {
  const live = to.needs.includes(from.id), pin = to.feedback?.[from.id];
  const loop = pin !== undefined || builtOn(steps, to.id).has(from.id);
  const remove = live || n === -1;
  let change: Change | undefined, error = '', after: Step[] | undefined;
  if (to.kind === 'you' && !live && (!to.goal || versions[to.id]?.length)) {
    error = 'This is a provided input. Drag from it to a step that uses it.';
  } else if (loop && !workflowLoops) {
    error = 'Update Trellis on your Mac to use feedback and round notes.';
  } else if (live && to.kind === 'agent' && to.needs.length === 1) {
    error = `Connect another input to ${to.name} before disconnecting this one.`;
  } else {
    const feedback = { ...to.feedback, [from.id]: n };
    if (remove) delete feedback[from.id];
    const needs = live ? to.needs.filter((x) => x !== from.id) : [...to.needs, from.id];
    change = { do: 'change', id: to.id, set: loop ? { feedback } : { needs } };
    try { after = apply(steps, [change]); } catch (e) { error = plain(e); }
  }
  return { change, error, after, loop, remove, pin };
}

/** Both direct manipulation and two-step selection use the same confirmation. */
export function useConnections({ steps, layout, workflowLoops, versions, save, mode }: Props) {
  const [edit, setEdit] = useState<Pair | null>(null);
  const [line, setLine] = useState<(Point & Pair) | null>(null);
  const start = useRef<(Point & { pointer: number; moved: boolean }) | null>(null);
  const cancel = () => { start.current = null; setLine(null); };
  const graph = JSON.stringify(steps.map((s) => [s.id, s.name, s.needs, s.feedback]));
  useEffect(() => { cancel(); setEdit(null); }, [graph]);
  const open = (pair: Pair) => { mode?.pick(); setEdit(pair); };
  const pick = (id: string) => {
    if (!mode) return;
    if (!mode.from) mode.pick(id);
    else if (mode.from === id) mode.pick();
    else open({ from: mode.from, to: id });
  };
  useEffect(() => {
    const escape = (e: KeyboardEvent) => { if (start.current && e.key === 'Escape') { e.preventDefault(); cancel(); } };
    window.addEventListener('keydown', escape);
    window.addEventListener('blur', cancel);
    return () => { window.removeEventListener('keydown', escape); window.removeEventListener('blur', cancel); };
  }, []);
  const at = (id: string) => layout.nodes.find((n) => n.id === id)!;
  const name = (id: string) => steps.find((s) => s.id === id)!.name;
  // The source owns pointer capture, so find the destination under the pointer.
  const aim = (e: React.PointerEvent<HTMLButtonElement>, from: string) => {
    const map = e.currentTarget.parentElement!, box = map.getBoundingClientRect();
    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-node-id], [data-port]');
    const to = hit && map.contains(hit) ? hit.dataset.nodeId ?? hit.dataset.port : '';
    if (to && to !== from && steps.some((s) => s.id === to)) return { from, to, ...point(at(to)) };
    return { from, to: '', x: 100 * (e.clientX - box.left) / box.width, y: 100 * (e.clientY - box.top) / box.height };
  };
  const handles = (from: string) => ({
    onPointerDown(e: React.PointerEvent<HTMLButtonElement>) {
      if (e.button || e.ctrlKey || !e.isPrimary) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      start.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    },
    onPointerMove(e: React.PointerEvent<HTMLButtonElement>) {
      const p = start.current;
      if (!p || p.pointer !== e.pointerId || (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 4)) return;
      p.moved = true;
      setLine(aim(e, from));
    },
    onPointerUp(e: React.PointerEvent<HTMLButtonElement>) {
      const p = start.current;
      if (!p || p.pointer !== e.pointerId) return;
      const { to } = aim(e, from);
      cancel();
      if (!p.moved || to) open({ from, to: p.moved ? to : '' });
    },
    onLostPointerCapture: cancel, onPointerCancel: cancel,
    onClick(e: React.MouseEvent) { if (!e.detail) open({ from, to: '' }); },
  });
  const returns = feedbackRoutes(steps, layout);
  const source = line?.from ?? mode?.from;
  const targets = useMemo(() => {
    const from = source && steps.find((s) => s.id === source);
    if (!from) return new Set<string>();
    const latest = versions[from.id]?.length ?? 0;
    return new Set(steps.filter((to) => to !== from && !preview(steps, versions, from, to, latest, workflowLoops).error).map((to) => to.id));
  }, [steps, versions, source, workflowLoops]);
  const port = (node: Node, step: Step) => save && !mode && steps.some((s) => s.id === step.id) &&
    <button data-port={step.id} className="step-port" style={position(point(node))} title="Drag to another step or click to manage connections" aria-label={`Connect from ${step.name}`} {...handles(step.id)}>
      <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="11" strokeWidth="1.5" />
        <path d="M7 12H17M12 7V17" strokeWidth="2" strokeLinecap="round" />
      </svg>
    </button>;
  const origin = line && at(line.from);
  const overlay = <>
    {returns.map(({ from, to, n, dir, threads, casing, x, y }) => {
      const label = `${name(from)} → ${name(to)} · ${n ? 'v' + n : 'First pass'}`;
      return <div key={from + ':' + to} className="return-link">
        <svg viewBox={`0 0 ${layout.width} ${layout.height}`} preserveAspectRatio="none" aria-hidden="true">
          <g className="th">{threads.map((d, i) => <path key={i} d={d} />)}</g>
          {save && <path className="link-hit" d={casing} onClick={() => open({ from, to })}><title>{label}</title></path>}
        </svg>
        <button className="feedback-pin" style={position({ x, y })} title={label} aria-label={label} disabled={!save} onClick={() => open({ from, to })}>
          {dir > 0 ? '↶' : '↷'} {n ? `v${n}` : 'First pass'}{(versions[from]?.length ?? 0) > n && ' ↑'}
        </button>
      </div>;
    })}
    {line && origin && <>
      <svg className="drawing-link" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <path d={`M${origin.left} ${origin.top} C${origin.left + 7} ${origin.top} ${line.x - 7} ${line.y} ${line.x} ${line.y}`} />
      </svg>
      <span className={targets.has(line.to) ? 'drop-ring snap' : 'drop-ring'} style={position(line)} />
    </>}
    {edit && save && steps.some((s) => s.id === edit.from) &&
      createPortal(<ConnectionDialog {...{ steps, versions, save, workflowLoops }} pair={edit} close={() => setEdit(null)} />, document.body)}
  </>;
  return { port, overlay, source, targets, open, pick };
}

function ConnectionDialog({ pair, steps, versions, save, workflowLoops, close }: Pick<Props, 'steps' | 'versions' | 'workflowLoops'> & { pair: Pair; save: NonNullable<Props['save']>; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const box = dialog.current!; box.showModal(); return () => box.close(); }, []);
  const [id, setId] = useState(pair.to);
  const [choice, setChoice] = useState(versions[pair.from]?.length ?? 0);
  const [saving, setSaving] = useState(false), [failure, setFailure] = useState('');
  const from = steps.find((s) => s.id === pair.from)!, to = steps.find((s) => s.id === id);
  const history = versions[from.id] ?? [], latest = history.length;
  const n = choice;
  const { change, error, after, loop, remove, pin } = to ? preview(steps, versions, from, to, n, workflowLoops) : {};
  const affected = after ? redone(steps, after, (x) => !!versions[x]?.length).map((s) => s.name) : [];
  return <dialog ref={dialog} className="connection-dialog" aria-labelledby="connection-title" onCancel={(e) => saving ? e.preventDefault() : close()}>
    <h2 id="connection-title">Connect from {from.name}</h2>
    <select className="inp" aria-label="Destination step" disabled={saving} value={id} onChange={(e) => { setFailure(''); setId(e.target.value); setChoice(latest); }}>
      <option value="">Choose a step</option>
      {steps.filter((s) => s !== from).map((s) => <option key={s.id} value={s.id}>{s.name}{s.needs.includes(from.id) ? ' ✓' : s.feedback?.[from.id] !== undefined ? ' ↶' : ''}</option>)}
    </select>
    {workflowLoops && loop && to?.kind === 'agent' && <select className="inp" aria-label="Feedback version" disabled={saving} value={n} onChange={(e) => { setFailure(''); setChoice(Number(e.target.value)); }}>
      {/* Isolate the date so its first number cannot join the version in RTL text. */}
      {history.toReversed().map((v) => <option key={v.n} value={v.n}>v{v.n} · {`\u2068${new Date(v.at).toLocaleString(dates())}\u2069`}{pin === v.n ? ' ✓' : ''}</option>)}
      <option value={0}>First pass without feedback</option>
      {pin !== undefined && <option value={-1}>Disconnect</option>}
    </select>}
    {error ? <p role="alert" className="err">{error}</p> : to && <>
      <p>{remove ? `${to.name} will stop using ${from.name}.` : loop && !n ? 'Run the first pass, then click the dashed line’s label to choose an approved result.' : loop ? 'Feedback stays on the version you choose. Click the dashed line’s label to change it for another round.' : `${to.name} will use the latest approved version of ${from.name}.`}</p>
      {affected.length > 0 && <p className="g">You’ll need to run {list(affected)} again. Earlier versions stay in History.</p>}
    </>}
    {failure && <p role="alert" className="err">{said(failure)}</p>}
    <div className="row">
      <button className="b" disabled={saving} onClick={close}>Cancel</button>
      <button className="b k" disabled={saving || !change || !!error || (loop && n === pin)} onClick={async () => {
        setSaving(true);
        setFailure('');
        try { await save(change!); close(); }
        catch (e) { setFailure(plain(e)); setSaving(false); }
      }}>{remove ? 'Disconnect' : loop ? 'Save feedback' : 'Connect steps'}</button>
    </div>
  </dialog>;
}
