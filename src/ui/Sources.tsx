// The sources a step found: the list at the left, and the one you look at beside it. Everything here was looked up by a program, except the line that says why.
import { useState } from 'react';
import { paperId, paperName, parse } from '../shared/sources.ts';
import type { Found } from '../shared/sources.ts';
import { app } from './bridge.ts';

type Props = { text: string; id: string; which: number | 'draft'; /** Keys taken out, while you choose. */ off: string[] | null; onOff: (keys: string[]) => void; act: (f: () => Promise<unknown>) => Promise<boolean>; /** The approved list that steps use now. */ current: boolean; /** Names of the papers in the project. */ added: string[]; /** Copies that lie in the folder. */ kept: { of: string; file: string }[] };
const ORDER = { found: 'As found', cited: 'Most cited', year: 'Newest' } as const;

export function Sources({ text, id, which, off, onOff, act, current, added, kept }: Props) {
  const { head, list } = parse(text), [busy, setBusy] = useState(''), [at, setAt] = useState(''), [order, setOrder] = useState<keyof typeof ORDER>('found');
  const num = (s?: string) => Number(String(s ?? '').replace(/\D/g, '')) || 0, rows = order === 'found' ? list : list.toSorted((a, b) => (order === 'cited' ? num(b.cited) - num(a.cited) : num(b.year) - num(a.year))), f = list.find((x) => x.key === at) ?? rows[0], have = (key: string) => added.includes(paperName(key)), papers = list.filter((x) => x.kind === 'paper'), copy = (x: Found) => kept.find((k) => k.of === paperId(x))?.file, copies = papers.filter(copy).length, more = papers.some((x) => x.copies && !copy(x));
  return (<>
    <details className="g how"><summary>{head[0] ?? 'How it was searched'}</summary><ul>{head.slice(1).map((h) => <li key={h}>{h}</li>)}</ul></details>
    {current && papers.length > 0 && <p className="row left"><span className="g">{copies ? `Copies of ${copies} of ${papers.length} papers are in the folder “papers”.` : 'No copy of these papers is in the folder “papers” yet.'}</span>{more && <button className="lk" disabled={!!busy} onClick={() => { setBusy('all'); void act(() => app.copies(id)).finally(() => setBusy('')); }}>{busy === 'all' ? 'Looking for free copies' : 'Look for free copies of the others'}</button>}</p>}
    <div className="srcs"><div>
      <p className="row"><span className="g">{off ? `You keep ${list.length - off.length} of ${list.length}` : `${list.length} ${list.length === 1 ? 'source' : 'sources'}`}</span><select aria-label="Order" value={order} onChange={(e) => setOrder(e.target.value as 'found')}>{Object.entries(ORDER).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></p>
      {rows.map((x) => { const out = !!off?.includes(x.key); return <article key={x.key} className={`src${out ? ' out' : ''}${x === f ? ' on' : ''}`}>
        {off && <input type="checkbox" checked={!out} aria-label={`Use ${x.title}`} onChange={() => onOff(out ? off.filter((k) => k !== x.key) : [...off, x.key])} />}
        <button aria-pressed={x === f} onClick={() => setAt(x.key)}><b>{x.title}</b><small>{[[x.authors[0] && (x.authors.length > 1 ? `${x.authors[0]} and others` : x.authors[0]), x.year].filter(Boolean).join(', '), x.kind !== 'paper' ? 'Web page' : x.cited ? `Cited ${x.cited}${x.cited === '1' ? ' time' : ' times'}` : '', have(x.key) ? 'Full text added' : copy(x) && 'Copy kept'].filter(Boolean).join('. ')}</small></button></article>; })}</div>
      {f && <section className="one-src" key={f.key}><h2>{f.title}</h2>
        <p className="g">{[f.authors.length > 6 ? `${f.authors.slice(0, 6).join(', ')} and others` : f.authors.join(', '), f.year, f.venue].filter(Boolean).join('. ')}</p>
        {f.why && <><h3>Why the agent chose it</h3><p>{f.why}</p></>}
        <h3>{f.kind === 'paper' ? 'Abstract' : 'Text that was saved'}</h3>{f.text ? <p className="said">{f.text}</p> : <p className="g">No abstract was available, so agents know only the title and these details.</p>}
        <p className="g">{f.kind === 'paper' ? 'Paper' : 'Web page'}, details from {f.from}</p>
        <div className="row">{f.url && <button className="b sm" onClick={() => void act(() => app.visit(id, which, f.key))}>Open the page</button>}{current && (f.copies || copy(f)) && <button className="b sm" disabled={have(f.key) || !!busy} onClick={() => { setBusy(f.key); void act(() => app.paper(id, f.key)).finally(() => setBusy('')); }}>{have(f.key) ? 'Full text added' : busy === f.key ? 'Looking for it' : copy(f) ? 'Let agents read it' : 'Get the full text'}</button>}</div>
        {current && !have(f.key) && copy(f) && <p className="g">A copy is in the folder “papers”, as {copy(f)}. Agents know only what stands here until you let them read it.</p>}
        {current && have(f.key) && <p className="g">To use it, let a step open {paperName(f.key)}.</p>}{!current && f.copies && <p className="g">A free copy is listed. After you approve, Trellis can try to get it.</p>}</section>}
    </div></>
  );
}
