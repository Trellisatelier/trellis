import { useEffect, useState } from 'react';
import { reviewSummary, reviewVerdict } from '../shared/plan.ts';
import { baseline, roundRows, textChanges, type History } from '../shared/rounds.ts';
import type { RoundNote, Version } from '../shared/types.ts';
import { dates, said } from '../shared/words.ts';
import { plain } from './bridge.ts';
import './rounds.css';

type RoundDraft = { base: RoundNote | null; note: RoundNote; earlier: number };
export type RoundDrafts = Map<string, RoundDraft>;
type Props = {
  drafts: RoundDrafts;
  project: History;
  id: string;
  read: (step: string, version: number) => Promise<string>;
  save: (note: RoundNote, previous: RoundNote | null) => Promise<void>;
  expanded?: boolean;
};
const stamp = (v: Version) => new Date(v.at).toLocaleString(dates(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const versions = (ns: number[]) => ns.map((n) => 'v' + n).join(', ') || '—';

function TextDiff({ read, id, before, after }: Pick<Props, 'read' | 'id'> & { before: number; after: number }) {
  const [result, setResult] = useState<ReturnType<typeof textChanges> | string | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([read(id, before), read(id, after)]).then(([a, b]) => {
      if (live) setResult(textChanges(a, b));
    }).catch((e) => { if (live) setResult(plain(e)); });
    return () => { live = false; };
  }, [read, id, before, after]);
  if (result === null) return <progress />;
  if (typeof result === 'string') return <p className="err" role="alert">{result}</p>;
  return <ChangeLines result={result} />;
}

export function ChangeLines({ result }: { result: ReturnType<typeof textChanges> }) {
  const { lines, added, removed, cut } = result;
  if (!cut && !added && !removed) return <p className="g">The text is unchanged.</p>;
  return <>
    <div className="row"><b className="round-add">+{added}</b><b className="round-remove">−{removed}</b>
      {cut && <span className="g">Preview limited to 3,000 lines per version.</span>}
    </div>
    <div className="diff" tabIndex={0}>{lines.map((l, i) => !l ? <p key={i} className="gap">…</p>
      : l.is === 'gone' ? <del key={i}>{l.text || ' '}</del> : l.is === 'new' ? <ins key={i}>{l.text || ' '}</ins> : <p key={i}>{l.text || ' '}</p>)}</div>
  </>;
}

function Checks({ version }: { version: Version }) {
  const issues = version.results.filter((r) => reviewVerdict(r) !== 'passed');
  return <section>
    <b>v{version.n}</b> <span className="g">{version.model ?? stamp(version)}</span>
    <p>{said(reviewSummary(version.results))}</p>
    {issues.map((r, i) => <p key={i} className="round-issue">{r.check} · {r.reason}</p>)}
    {version.unsupported?.map((x, i) => <p className="round-issue" key={i}>{x}</p>)}
    {version.remarks && <p>{version.remarks}</p>}
  </section>;
}

const decisions = { open: 'Undecided', continue: 'Continue', stop: 'Stop here' };

function Reflection({ current, save, id, n, previous, name, dirty, drafts, earlier }: Pick<Props, 'save' | 'id' | 'drafts'> & { earlier: number } & { name: string; dirty: (value: boolean) => void; current: RoundNote | null; n: number; previous?: RoundNote }) {
  const [draft, setDraft] = useState(() => drafts.get(id));
  const clear = () => {
    if (drafts.get(id) === draft) drafts.delete(id);
    setDraft(undefined);
    dirty(false);
    setError('');
  };
  const [saving, setSaving] = useState(false), [error, setError] = useState('');
  const note = draft?.note ?? current ?? { step: id, version: n, decision: 'open', text: '' };
  const edit = (change: Partial<RoundNote>) => {
    setError('');
    dirty(true);
    const next = { base: draft ? draft.base : current, note: { ...note, ...change }, earlier };
    drafts.set(id, next);
    setDraft(next);
  };
  const submit = async () => {
    if (!draft) return;
    setSaving(true);
    try { await save(note, draft.base); clear(); }
    catch (e) { setError(plain(e)); }
    finally { setSaving(false); }
  };
  return <div className="reflection">
    {previous && <div className="round-past"><b>{name} v{previous.version} · {decisions[previous.decision]}</b><p>{previous.text}</p></div>}
    <label><b>What did you learn?</b> · {name} v{n}
      <textarea className="inp" rows={3} maxLength={4000} disabled={saving} value={note.text} placeholder="What would you test next, and why?" onChange={(e) => edit({ text: e.target.value })} />
    </label>
    <div className="row">
      <label>Decision <select className="inp" value={note.decision} disabled={saving} onChange={(e) => edit({ decision: e.target.value as RoundNote['decision'] })}>
        {Object.entries(decisions).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      {draft && <button className="b sm" disabled={saving} onClick={clear}>Cancel</button>}
      <button className="b sm k" disabled={!draft || saving} onClick={submit}>{!draft && current ? 'Saved' : 'Save'}</button>
    </div>
    <p className="g">Saving a decision does not start or stop work.</p>
    {error && <p className="err" role="alert">{error}</p>}
  </div>;
}

export function Rounds({ project, id, read, save, drafts, expanded = false }: Props) {
  const history = project.versions[id] ?? [];
  const [pending] = useState(() => drafts.get(id));
  const [open, setOpen] = useState(expanded || !!pending);
  const [pair, setPair] = useState(pending && { base: pending.earlier, target: pending.note.version });
  const [key, setKey] = useState(''), [editing, setEditing] = useState(!!pending);
  if (!history.length) return null;
  const target = pair?.target ?? history.length;
  const base = pair?.base ?? (open || editing ? baseline(project, id, target) : 0);
  const rows = (open || editing) && base ? roundRows(project, id, base, target) : [];
  const selected = rows.find((x) => x.key === key && x.active && x.first && x.last) ?? rows[0];
  const a = selected?.first, b = selected?.last;
  const name = project.steps.find((s) => s.id === id)!.name;
  const note = (n: number) => project.roundNotes?.find((x) => x.step === id && x.version === n);
  return <section className="rounds">
    <button className="round-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span>{history.length > 1 ? 'Compare rounds' : 'Round notes'}</span><span aria-hidden="true">{open ? '−' : '+'}</span>
    </button>
    {(open || editing) && <div className="round-body" hidden={!open}>
      {history.length > 1 && <div className="round-pair">
        <select className="inp" aria-label="Earlier version" disabled={editing || !base} value={base} onChange={(e) => { setPair({ base: Number(e.target.value), target }); setKey(''); }}>
          {history.slice(0, target - 1).toReversed().map((v) => <option key={v.n} value={v.n}>v{v.n} · {stamp(v)}</option>)}
        </select><span>→</span>
        <select className="inp" aria-label="Newer version" disabled={editing} value={target} onChange={(e) => {
          const n = Number(e.target.value); setPair({ target: n, base: baseline(project, id, n) }); setKey('');
        }}>
          {history.toReversed().map((v) => <option key={v.n} value={v.n}>v{v.n} · {stamp(v)}</option>)}
        </select>
      </div>}
      {rows.length > 1 && <div className="row round-inputs">{rows.map((r) =>
        <button className="b sm" key={r.key} aria-pressed={selected === r} disabled={!r.active || !r.first || !r.last} onClick={() => setKey(r.key)}>
          {r.feedback && '↶ '}{r.name} <span>{versions(r.left)} → {versions(r.right)}</span>
        </button>)}</div>}
      {selected && a && b && <>
        <div className="round-checks"><Checks version={a} /><Checks version={b} /></div>
        {(b.unsupported?.length || b.results.some((r) => reviewVerdict(r) !== 'passed')) ?
          <p className="round-issue">Review the remaining issues before deciding.</p> :
          a.sha === b.sha && a.n !== b.n && a.pdf === b.pdf && JSON.stringify(a.files) === JSON.stringify(b.files) ? <p className="g">The result repeated. What new evidence would change it?</p> : null}
        <TextDiff key={JSON.stringify([selected.step, a.n, b.n])} read={read} id={selected.step} before={a.n} after={b.n} />
      </>}
      <Reflection key={target} drafts={drafts} earlier={base} name={name} dirty={(value) => {
        // Keep a newly approved result from taking over a note being written.
        if (value && !pair) setPair({ target, base });
        setEditing(value);
      }} current={note(target) ?? null} previous={note(base)} id={id} n={target} save={save} />
    </div>}
  </section>;
}
