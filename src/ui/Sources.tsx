// The sources a step found: the list at the left, and the one you look at beside it. Everything here was looked up by a program, except the line that says why.
import { useEffect, useState } from 'react';
import type { ProjectView } from '../shared/types.ts';
import { accessSummary, bylineHint, coverWarnings, incomplete, paperId, paperLabel, parse, sourceKind } from '../shared/sources.ts';
import type { Found } from '../shared/sources.ts';
import { app } from './bridge.ts';

type Props = { text: string; id: string; which: number | 'draft'; /** Keys taken out, while you choose. */ off: string[] | null; onOff: (keys: string[]) => void; act: (f: () => Promise<unknown>) => Promise<boolean>; /** The approved list that steps use now. */ current: boolean; view: ProjectView; /** The person can add to it: it waits for them, or steps use it now. */ open: boolean; /** Copies that lie in the folder. */ kept: { of: string; file: string; cautions?: string[] }[] };
const ORDER = { found: 'As found', cited: 'Most cited', year: 'Newest' } as const;

export function Sources({ text, id, which, off, onOff, act, current, view, open, kept }: Props) {
  const [adding, setAdding] = useState(''), lacks = parse(text).list.filter(incomplete).length;
  const add = () => { setBusy('add'); void act(() => app.addSource(id, which, adding)).then((ok) => ok && setAdding('')).finally(() => setBusy('')); };
  const { head, list } = parse(text), [busy, setBusy] = useState(''), [at, setAt] = useState(''), [order, setOrder] = useState<keyof typeof ORDER>('found');
  const num = (s?: string) => Number(String(s ?? '').replace(/\D/g, '')) || 0, rows = order === 'found' ? list : list.toSorted((a, b) => (order === 'cited' ? num(b.cited) - num(a.cited) : num(b.year) - num(a.year))), f = list.find((x) => x.key === at) ?? rows[0], input = (x: Found) => view.project.steps.find((s) => s.paper && (s.paperOf ? s.paperOf === paperId(x) : s.name === paperLabel(x) && s.file === copy(x))), papers = list.filter((x) => x.kind === 'paper'), copy = (x: Found) => kept.find((k) => k.of === paperId(x))?.file, copies = papers.filter(copy).length, more = papers.some((x) => x.copies && !copy(x));
  return (<>
    {view.reviewNotes?.[id]?.map((note) => <p className="why" key={note}>{note}</p>)}
    <details className="g how"><summary>{head[0] ?? 'How it was searched'}</summary><ul>{head.slice(1).map((h) => <li key={h}>{h}</li>)}</ul></details>
    {current && papers.length > 0 && <p className="row left"><span className="g">{copies ? `Copies of ${copies} of ${papers.length} papers are in the folder “papers”.` : 'No copy of these papers is in the folder “papers” yet.'}</span>{more && <button className="lk" disabled={!!busy} onClick={() => { setBusy('all'); void act(() => app.copies(id)).finally(() => setBusy('')); }}>{busy === 'all' ? 'Looking for free copies' : 'Look for free copies of the others'}</button>}</p>}
    {open && <form className="row left by-hand" onSubmit={(e) => { e.preventDefault(); if (adding.trim() && !busy) add(); }}><input className="inp" aria-label="Add a source yourself" placeholder="Add a source yourself: its DOI, or a link" value={adding} onChange={(e) => setAdding(e.target.value)} /><button className="b sm" disabled={!adding.trim() || !!busy}>{busy === 'add' ? 'Looking it up' : 'Add source'}</button>
      {lacks > 0 && !head.some((h) => h.startsWith('Details were completed')) && <button type="button" className="lk" title="Looks up volume, issue, pages and all authors in public databases" disabled={!!busy} onClick={() => { setBusy('more'); void act(() => app.completeList(id, which)).finally(() => setBusy('')); }}>{busy === 'more' ? 'Looking up the details' : lacks === 1 ? 'Complete the details of 1 paper' : `Complete the details of ${lacks} papers`}</button>}</form>}
    <div className="srcs"><div>
      <p className="row"><span className="g">{off ? `You keep ${list.length - off.length} of ${list.length}` : `${list.length} ${list.length === 1 ? 'source' : 'sources'}`}</span><select aria-label="Order" value={order} onChange={(e) => setOrder(e.target.value as 'found')}>{Object.entries(ORDER).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></p>
      {rows.map((x) => { const out = !!off?.includes(x.key); return <article key={x.key} className={`src${out ? ' out' : ''}${x === f ? ' on' : ''}`}>
        {off && <input type="checkbox" checked={!out} aria-label={`Use ${x.title}`} onChange={() => onOff(out ? off.filter((k) => k !== x.key) : [...off, x.key])} />}
        <button aria-pressed={x === f} onClick={() => setAt(x.key)}><b>{displayTitle(x)}</b><small>{[[x.authors[0] && (x.authors.length > 1 ? `${x.authors[0]} and others` : x.authors[0]), x.year].filter(Boolean).join(', '), sourceKind(x), x.kind === 'paper' && x.cited ? `Cited ${x.cited}${x.cited === '1' ? ' time' : ' times'}` : '', accessSummary(x, !!(input(x) || copy(x)))].filter(Boolean).join('. ')}</small></button></article>; })}</div>
      {f && <section className="one-src" key={f.key + which}><h2>{displayTitle(f)}</h2>
        <p>{accessSummary(f, !!(input(f) || copy(f)))}</p>
        <p className="g">{[f.authors.length > 6 ? `${f.authors.slice(0, 6).join(', ')} and others` : f.authors.join(', '), f.year, f.venue].filter(Boolean).join('. ')}</p>
        {f.why && <><h3>Why the agent chose it</h3><p>{f.why}</p></>}
        <h3>{f.kind === 'paper' ? 'Abstract' : 'Text that was saved'}</h3>{f.text ? <p className="said">{f.text}</p> : <p className="g">No abstract was available, so agents know only the title and these details.</p>}
        <p className="g">{sourceKind(f)}, details from {f.from}</p>
        <div className="row">{f.url && <button className="b sm" onClick={() => void act(() => app.visit(id, which, f.key))}>Open the page</button>}</div>
        {(which === 'draft' ? open : current) && <Citation {...{ id, which, act, f }} />}
        {current && typeof which === 'number' && <SourceOptions key={f.key + which} {...{ id, view, f, which, act }} paper={input(f)?.id} saved={kept.find((x) => x.of === paperId(f))} />}
        {!current && f.copies && <p className="g">A free copy is listed. After you approve, Trellis can try to get it.</p>}</section>}
    </div></>
  );
}

function displayTitle(f: Found) {
  if (!/^https?:\/\//i.test(f.title)) return f.title;
  try { return new URL(f.title).host + ' · title unverified'; } catch { return f.title; }
}

function SourceOptions({ id, view, f, which, act, paper, saved }: Pick<Props, 'id' | 'view' | 'act'> & {
  f: Found; which: number; paper?: string; saved?: Props['kept'][number];
}) {
  // Earlier projects kept the PDF and extracted text without recording cover checks.
  const [cover, setCover] = useState('');
  const version = paper && view.project.versions[paper]?.at(-1)?.n;
  const readCover = saved?.cautions === undefined && !f.originalId;
  useEffect(() => {
    let active = true;
    setCover('');
    if (readCover && paper && version) void app.read(paper, version).then((text) => {
      if (active) setCover(text.slice(0, 2000));
    }, () => {});
    return () => { active = false; };
  }, [paper, version, readCover]);
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const readers = view.project.steps.filter((s) => paper && s.needs.includes(paper)).map((s) => s.name);
  const eligible = view.project.steps.filter((s) => s.kind === 'agent' && !s.lock && view.states[s.id] === 'waiting' && !view.project.versions[s.id]?.length && (!paper || !s.needs.includes(paper)));
  const targets = eligible.filter((s) => selected.includes(s.id)).map((s) => s.id);
  const add = async () => {
    setSaving(true);
    try {
      if (await act(() => app.paper(id, f.key, targets, which))) setSelected([]);
    } finally { setSaving(false); }
  };
  return <>
    {(saved?.cautions ?? (cover ? coverWarnings(f, cover) : [])).map((warning) => <p className="warn" key={warning}>{f.originalId ? 'Original record · ' : ''}{warning}</p>)}
    {(saved || f.copies || paper) && <>
      <p className="g">{saved && 'Copy kept · ' + saved.file + '. '}{paper && 'Full text added. '}{readers.length ? 'Full text available to ' + readers.join(', ') + '.' : 'Metadata and abstract only. No step can open the full text.'}</p>
      {!!eligible.length && <fieldset className="why"><legend>Allow full text for selected steps</legend>
        {eligible.map((s) => <label className="row left" key={s.id}><input type="checkbox" checked={targets.includes(s.id)} disabled={saving} onChange={(e) => setSelected(e.target.checked ? [...targets, s.id] : targets.filter((x) => x !== s.id))} /> {s.name}</label>)}
      </fieldset>}
      {(!paper || eligible.length > 0) && <button className="b sm" disabled={saving || (!!paper && !targets.length)} onClick={add}>{saving ? 'Adding full text' : targets.length ? 'Allow ' + targets.length + ' selected steps' : paper ? 'Select steps above' : saved ? 'Add full text only' : 'Get the full text'}</button>}
    </>}
  </>;
}

function Citation({ id, which, act, f }: Pick<Props, 'id' | 'which' | 'act'> & { f: Found }) {
  const hint = bylineHint(f);
  const [fields, setFields] = useState({ title: f.title, year: f.year, venue: f.venue, authors: f.authors.join('; '), doi: f.doi });
  const labels = { title: 'Title', year: 'Publication year', authors: 'Authors in order, separated by semicolons', venue: 'Published in', doi: 'DOI' };
  return <>
    {f.originalId && <p className="g">Corrected citation. {f.originalYear && 'Catalog year ' + f.originalYear + '.'} {which === 'draft' ? 'Prior metadata in search notes.' : 'Original saved in History.'}</p>}
    {hint && <p className="why">Possible byline in the saved text · {hint.name} {hint.year}. Check the original before saving.</p>}
    <details className="why"><summary>Correct citation</summary>
      {hint && <button className="lk" onClick={() => setFields({ ...fields, authors: hint.name, year: fields.year || hint.year })}>Use suggested byline in this form</button>}
      {Object.entries(labels).map(([key, label]) => <label key={key}>{label}<input className="inp" value={fields[key as keyof typeof fields]} onChange={(e) => setFields({ ...fields, [key]: e.target.value })} /></label>)}
      {which === 'draft' ? <p>Update this draft and review it before approval.</p> : <p>Save a new version. Steps using this list will need review. The downloaded file keeps its original name.</p>}
      <button className="b sm" disabled={!fields.title.trim()} onClick={() => void act(() => app.correctSource(id, which, f.key, fields))}>Save corrected citation</button>
    </details>
  </>;
}
