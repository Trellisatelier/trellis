import { useEffect, useRef, useState } from 'react';
import { builtOn, modelsOf } from '../shared/plan.ts';
import { roundOptions } from '../shared/rounds.ts';
import type { ProjectView, Step } from '../shared/types.ts';
import { app, list, plain } from './bridge.ts';

export function StartRound({ view, doc, version, onOpen }: {
  view: ProjectView; doc: Step; version: number; onOpen: (id: string) => void;
}) {
  const p = view.project;
  const panels = p.steps.filter((s) => s.reviews && !s.lock && builtOn(p.steps, s.id).has(doc.id));
  const [id, setId] = useState(''), [selected, select] = useState<string[]>([]);
  const [saving, save] = useState(false), [error, fail] = useState('');
  const dialog = useRef<HTMLDialogElement>(null), panel = panels.find((s) => s.id === id);
  useEffect(() => { if (id && !dialog.current?.open) dialog.current?.showModal(); }, [id]);
  if (!panels.length) return null;
  const allowed = roundOptions(p, id, doc.id, selected);
  const options = roundOptions(p, id, doc.id, p.steps.map((s) => s.id));
  const choose = (next: string) => { setId(next); select([]); fail(''); };
  const close = () => { dialog.current?.close(); choose(''); };
  return <>
    <button className="b sm" onClick={() => choose(panels[0]!.id)}>Review this version</button>
    {panel && <dialog className="connection-dialog round-start" ref={dialog} aria-labelledby="start-title" onCancel={(e) => saving ? e.preventDefault() : close()}>
      <h2 id="start-title">Start revision round</h2>
      <strong>{doc.name} · v{version}</strong>
      <select className="inp" aria-label="Review step" disabled={saving} value={id} onChange={(e) => choose(e.target.value)}>
        {panels.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      <p>{list(modelsOf(panel).map((m) => m.name))}</p>
      <p className="g">Other inputs are background only. Each new version waits for your approval.</p>
      {options.size > 0 && <strong>After review</strong>}
      {p.steps.filter((s) => options.has(s.id)).map((s) => <label key={s.id}>
        <input type="checkbox" checked={selected.includes(s.id)} disabled={saving || !allowed.has(s.id)} onChange={(e) => {
          const next = e.target.checked ? [...selected, s.id] : selected.filter((x) => x !== s.id);
          const valid = roundOptions(p, id, doc.id, next);
          select(next.filter((x) => valid.has(x)));
        }} /> {s === doc ? 'Revise' : 'Update'} {s.name} · {list(modelsOf(s).map((m) => m.name))}
      </label>)}
      {[panel, ...p.steps.filter((s) => selected.includes(s.id))].map((s) => p.wishes?.[s.id]?.length ?
        <details key={s.id} open><summary>{s.name} · Saved instructions</summary>{p.wishes[s.id]!.map((w, i) => <p key={i}>{w}</p>)}</details> : null)}
      {error && <p role="alert" className="err">{error}</p>}
      <div className="row"><button className="b" disabled={saving} onClick={close}>Cancel</button>
        <button className="b k" disabled={saving} onClick={async () => {
          save(true);
          try { await app.startRound(id, doc.id, version, selected); close(); onOpen(id); }
          catch (e) { fail(plain(e)); } finally { save(false); }
        }}>Start review</button></div>
    </dialog>}
  </>;
}
