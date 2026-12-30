import { useEffect, useRef, useState } from 'react';
import { apply, builtOn, redone } from '../shared/plan.ts';
import type { Change, Project, Step } from '../shared/types.ts';
import { list, plain } from './bridge.ts';
import { feedbackRoutes, type Node } from './layout.ts';

type Props = {
  steps: Step[];
  nodes: Node[];
  gap: number;
  versions: Project['versions'];
  save?: (change: Change) => Promise<void>;
};
type Point = { x: number; y: number };
type Pair = { from: string; to: string };
const point = (node: Node): Point => ({ x: node.left, y: node.top });
const position = (p: Point) => ({ left: `${p.x}%`, top: `${p.y}%` });

/** The target is picked under the pointer, even though the source still owns pointer capture. */
export function Connections({ steps, nodes, gap, versions, save }: Props) {
  const [edit, setEdit] = useState<Pair | null>(null);
  const [line, setLine] = useState<(Point & Pair) | null>(null);
  const start = useRef<(Point & { pointer: number; moved: boolean }) | null>(null);
  const cancel = () => { start.current = null; setLine(null); };
  useEffect(() => {
    const escape = (e: KeyboardEvent) => { if (start.current && e.key === 'Escape') { e.preventDefault(); cancel(); } };
    window.addEventListener('keydown', escape);
    window.addEventListener('blur', cancel);
    return () => { window.removeEventListener('keydown', escape); window.removeEventListener('blur', cancel); };
  }, []);
  const at = (id: string) => nodes.find((n) => n.id === id)!;
  const name = (id: string) => steps.find((s) => s.id === id)!.name;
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
      if (!p.moved || to) setEdit({ from, to: p.moved ? to : '' });
    },
    onLostPointerCapture: cancel, onPointerCancel: cancel,
    onClick(e: React.MouseEvent) { if (!e.detail) setEdit({ from, to: '' }); },
  });
  const returns = feedbackRoutes(steps, nodes, gap);
  const source = line && at(line.from);
  return <>
    {returns.map(({ from, to, n, a, b, x, y }) => {
      const dir = a.left > b.left ? 1 : -1;
      const label = `${name(from)} → ${name(to)} · ${n ? 'v' + n : 'First pass'}`;
      return <div key={from + ':' + to} className="return-link">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path d={`M${a.left} ${a.top} C${a.left + dir * 6} ${a.top} ${a.left + dir * 6} ${y} ${x} ${y} C${b.left - dir * 6} ${y} ${b.left - dir * 6} ${b.top} ${b.left} ${b.top}`} />
        </svg>
        <button className="feedback-pin" style={position({ x, y })} title={label} aria-label={label} disabled={!save} onClick={() => setEdit({ from, to })}>
          {a.left > b.left ? '↶' : '↷'} {n ? `v${n}` : 'First pass'}{(versions[from]?.length ?? 0) > n && ' ↑'}
        </button>
      </div>;
    })}
    {save && steps.length > 1 && steps.map(({ id, name }) =>
      <button key={id} data-port={id} className="step-port" style={position(point(at(id)))} title="Drag to another step or click to manage connections" aria-label={`Connect from ${name}`} {...handles(id)}>+</button>)}
    {line && source && <>
      <svg className="drawing-link" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <path d={`M${source.left} ${source.top} C${source.left + 7} ${source.top} ${line.x - 7} ${line.y} ${line.x} ${line.y}`} />
      </svg>
      <span className={line.to ? 'drop-ring snap' : 'drop-ring'} style={position(line)} />
    </>}
    {edit && save && steps.some((s) => s.id === edit.from) &&
      <ConnectionDialog {...{ steps, versions, save }} pair={edit} close={() => setEdit(null)} />}
  </>;
}

function ConnectionDialog({ pair, steps, versions, save, close }: Pick<Props, 'steps' | 'versions'> & { pair: Pair; save: NonNullable<Props['save']>; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const box = dialog.current!; box.showModal(); return () => box.close(); }, []);
  const [id, setId] = useState(pair.to);
  const [choice, setChoice] = useState(versions[pair.from]?.length ?? 0);
  const [saving, setSaving] = useState(false), [failure, setFailure] = useState('');
  const from = steps.find((s) => s.id === pair.from)!, to = steps.find((s) => s.id === id);
  const history = versions[from.id] ?? [], latest = history.length;
  const live = to?.needs.includes(from.id), pin = to?.feedback?.[from.id];
  const loop = !!to && (pin !== undefined || builtOn(steps, to.id).has(from.id));
  const remove = live || choice === -1, n = choice;
  let change: Change | undefined, error = '', affected: string[] = [];
  if (to?.kind === 'you' && !live && (!to.goal || versions[to.id]?.length)) {
    error = 'This is a provided input. Drag from it to a step that uses it.';
  } else if (to) {
    const feedback = { ...to.feedback, [from.id]: n };
    if (remove) delete feedback[from.id];
    const needs = live ? to.needs.filter((x) => x !== from.id) : [...to.needs, from.id];
    change = { do: 'change', id, set: loop ? { feedback } : { needs } };
    try {
      const after = apply(steps, [change]);
      affected = redone(steps, after, (x) => !!versions[x]?.length).map((s) => s.name);
    } catch (e) { error = plain(e); }
  }
  return <dialog ref={dialog} className="connection-dialog" aria-labelledby="connection-title" onCancel={(e) => saving ? e.preventDefault() : close()}>
    <h2 id="connection-title">Connect from {from.name}</h2>
    <select className="inp" aria-label="Destination step" disabled={saving} value={id} onChange={(e) => { setFailure(''); setId(e.target.value); setChoice(latest); }}>
      <option value="">Choose a step</option>
      {steps.filter((s) => s !== from).map((s) => <option key={s.id} value={s.id}>{s.name}{s.needs.includes(from.id) ? ' ✓' : s.feedback?.[from.id] !== undefined ? ' ↶' : ''}</option>)}
    </select>
    {loop && to.kind === 'agent' && <select className="inp" aria-label="Feedback version" disabled={saving} value={n} onChange={(e) => { setFailure(''); setChoice(Number(e.target.value)); }}>
      {history.toReversed().map((v) => <option key={v.n} value={v.n}>v{v.n} · {new Date(v.at).toLocaleString()}{pin === v.n ? ' ✓' : ''}</option>)}
      <option value={0}>First pass without feedback</option>
      {pin !== undefined && <option value={-1}>Disconnect</option>}
    </select>}
    {error ? <p role="alert" className="err">{error}</p> : to && <>
      <p>{remove ? `${to.name} will stop using ${from.name}.` : loop && !n ? 'Run the first pass, then click the dashed line’s label to choose an approved result.' : loop ? 'Feedback stays on the version you choose. Click the dashed line’s label to change it for another round.' : `${to.name} will use the latest approved version of ${from.name}.`}</p>
      {affected.length > 0 && <p className="g">You’ll need to run {list(affected)} again. Earlier versions stay in History.</p>}
    </>}
    {failure && <p role="alert" className="err">{failure}</p>}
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
