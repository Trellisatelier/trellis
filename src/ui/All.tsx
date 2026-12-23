// Every project on one loom, one row each. A strand between two rows is a result that one project uses from another.
import { useEffect, useState } from 'react';
import { need, progress, sharing, sourceOf } from '../shared/plan.ts';
import type { Card, ProjectView, Step, Talk } from '../shared/types.ts';
import { app, list as listed, place } from './bridge.ts';
import { ChatBox, Conversation, Say, ShareCard } from './Chat.tsx';
import { again } from './Editor.tsx';
import { weave } from './layout.ts';
import { Knot } from './Logo.tsx';
import { status, type Action } from './status.ts';
import { Bin, type Leaving } from './Leave.tsx';
import { colorOf, WORDS } from './Weave.tsx';

type Act = (f: () => Promise<unknown>) => Promise<boolean>;
const HIGH = 148, PAD = 34, WIDTH = 1400;
const working = (v: ProjectView) => !!v.thinking || Object.values(v.states).some((s) => s === 'working' || s === 'checking');
/** A row leaves out what came from another project, because its strand comes straight from there. All rows share their columns, so work always goes to the right. */
function rows(all: Card[]) {
  const key = (c: Card, id: string) => `${c.folder} ${id}`, start = (s: Step) => { const c = s.link && sourceOf(all, s); return c?.view!.project.steps.some((x) => x.id === s.link!.step) ? key(c, s.link!.step) : ''; };
  const passed = new Set(all.flatMap((c) => c.view?.project.steps.map(start) ?? [])), uses = new Map<string, string[]>(), cols = new Map<string, number>();
  const plans = all.map((card, row) => {
    const every = card.view?.project.steps ?? [], hidden = every.filter((s) => start(s) && !passed.has(key(card, s.id)) && every.some((u) => u.needs.includes(s.id)));
    const steps = every.filter((s) => !hidden.includes(s)).map((s) => ({ ...s, needs: s.needs.filter((n) => !hidden.some((h) => h.id === n)) }));
    const links = every.filter(start).flatMap((s) => (hidden.includes(s) ? every.filter((u) => u.needs.includes(s.id)) : [s]).map((to) => ({ from: start(s), to: key(card, to.id), item: s })));
    for (const s of steps) uses.set(key(card, s.id), [...s.needs.map((n) => key(card, n)), ...links.filter((l) => l.to === key(card, s.id)).map((l) => l.from)]);
    return { card, row, steps, links };
  });
  const col = (k: string): number => { if (!cols.has(k)) { cols.set(k, 0); cols.set(k, Math.max(-1, ...(uses.get(k) ?? []).map(col)) + 1); } return cols.get(k)!; };
  const last = Math.max(1, ...[...uses.keys()].map(col));
  return plans.map((p) => { const w = p.steps.length ? weave(p.steps, true, { col: (id) => col(key(p.card, id)), cols: last }) : null; return { ...p, w, nodes: (w?.nodes ?? []).map((n) => ({ ...n, key: key(p.card, n.id), y: p.row * HIGH + PAD + (n.top / 100) * (HIGH - 2 * PAD) })) }; });
}

/** What is only suggested is dashed. */
function Loom({ all, before }: { all: Card[]; before: Card[] }) {
  const real = all === before ? null : new Set(rows(before).flatMap((r) => r.links.map((l) => l.from + l.to)));
  const drawn = rows(all), spot = new Map<string, { x: number; y: number }>(drawn.flatMap((r) => r.nodes.map((n) => [n.key, { x: (n.left / 100) * WIDTH, y: n.y }] as const))), named = new Set<string>(drawn.flatMap((r) => r.links.flatMap((l) => [l.from, l.to])));
  return (
    <div className="mini" aria-hidden="true">
      <svg viewBox={`0 0 ${WIDTH} ${all.length * HIGH}`} preserveAspectRatio="none" fill="none">
        {drawn.map(({ card, row, steps, w }) => { if (!w) return null; const k = (HIGH - 2 * PAD) / w.height, of = (id: string) => steps.find((s) => s.id === id)!, st = card.view!.states;
          return <g key={card.folder} transform={`translate(0 ${row * HIGH + PAD}) scale(1 ${k})`}>{w.strands.map((s) => ({ ...s, lit: st[s.from] === 'accepted' && !['waiting', 'stopped', 'failed'].includes(st[s.to]!) })).sort((a, b) => Number(a.lit) - Number(b.lit)).map(({ lit, ...s }) => { return <g key={s.from + s.to} style={{ stroke: lit ? colorOf(of(s.from)) : 'var(--faint)' }}><path className="cs" d={s.casing} />{(k > 0.3 ? s.threads : [s.casing]).map((d) => <path key={d} d={d} />)}</g>; })}</g>; })}
        {drawn.flatMap(({ card, links }) => links.map((l) => { const a = spot.get(l.from), b = spot.get(l.to); if (!a || !b) return null;
          const line = between(a, b, [...spot.values()].filter((p) => p !== a && p !== b));
          return <g key={l.from + l.to + l.item.id} className={`between${real && !real.has(l.from + l.to) ? ' new' : ''}`} data-from={l.from.split('/').at(-1)} data-to={l.to.split('/').at(-1)} style={{ stroke: card.view!.states[l.item.id] === 'accepted' ? colorOf(l.item) : 'var(--faint)' }}><path className="cs" d={line(0)} />{[-3, -1.5, 0, 1.5, 3].map((o) => <path key={o} d={line(o)} />)}</g>; }))}
      </svg>
      {drawn.flatMap(({ card, steps, nodes }) => nodes.map((n) => { const s = steps.find((q) => q.id === n.id)!, state = card.view!.states[n.id]!; return <i key={n.key} className={`mn ${state === 'accepted' ? 'on' : state === 'needs-you' ? 'ask' : state === 'working' || state === 'checking' ? 'work' : ''}`} style={{ left: `${n.left}%`, top: n.y, '--c': colorOf(s) } as React.CSSProperties}>{named.has(n.key) && <b>{s.name}</b>}</i>; }))}
    </div>
  );
}

const nothing = () => {};
/** One sentence about a project, the same as on its own page. */
const line = (v: ProjectView) => (v.thinking ? 'The coordinator is answering.' : v.project.chat.some((m) => m.plan?.state === 'open') ? 'The coordinator proposed a plan.' : status(v, nothing, nothing, nothing).text);

type Point = { x: number; y: number };
/** A line between two rows that touches no other item, because a line through an item would look like a connection. */
function between(a: Point, b: Point, others: Point[]): (o: number) => string {
  const curve = (p: Point[]) => Array.from({ length: 41 }, (_, i) => { const t = i / 40, u = 1 - t, k = [u ** 3, 3 * u * u * t, 3 * u * t * t, t ** 3]; return { x: p.reduce((n, q, j) => n + q.x * k[j]!, 0), y: p.reduce((n, q, j) => n + q.y * k[j]!, 0) }; });
  const down = Math.sign(b.y - a.y), tries: Point[][][] = [];
  for (const f of [0.5, 0.25, 0.75, 0.1, 0.9]) { const m = a.x + (b.x - a.x) * f; tries.push([[a, { x: m, y: a.y }, { x: m, y: b.y }, b]]); }
  // or along the line between two rows
  for (const row of [Math.round(b.y / HIGH - down / 2), Math.round(a.y / HIGH + down / 2)]) for (const r of [90, 50, 30]) { const y = row * HIGH, p = { x: a.x + r, y }, q = { x: b.x - r, y }, m = a.x + r / 2, n = b.x - r / 2; if (q.x > p.x) tries.push([[a, { x: m, y: a.y }, { x: m, y }, p], [p, p, q, q], [q, { x: n, y }, { x: n, y: b.y }, b]]); }
  const hits = (t: Point[][]) => t.flatMap(curve).filter((p) => others.some((o) => Math.abs(o.x - p.x) < 20 && Math.abs(o.y - p.y) < 14)).length, best = tries.reduce((x, y) => (hits(y) < hits(x) ? y : x));
  return (o) => `M${a.x} ${a.y + o}` + best.map(([, p, q, r]) => `C${p!.x} ${p!.y + o} ${q!.x} ${q!.y + o} ${r!.x} ${r!.y + o}`).join('');
}

type AllProps = { all: Card[]; talk: Talk; error: string; draft: string; onDraft: (text: string) => void; act: Act; onList: (all: Card[]) => void; onOpen: (folder: string, step?: string) => void; onFind: () => void; onLeave: (x: Leaving) => void };
export function AllProjects({ all, talk, error, draft, onDraft, act, onList, onOpen, onFind, onLeave }: AllProps) {
  const [reading, setReading] = useState(false), [since] = useState(() => new Date().toISOString());
  useEffect(() => { app.all().then(onList, () => {}); }, []); // files may have changed since
  const asks = all.map((c) => ({ c, need: c.view ? need(c.view) : '' })).filter((x) => x.need), first = asks[0]?.c, busy = all.filter((c) => c.view && working(c.view)).length, lost = all.filter((c) => !c.view && c.note !== 'Opening it…').length, rest = all.length - lost - new Set([...asks.map((x) => x.c), ...all.filter((c) => c.view && working(c.view))]).size;
  const counts = [asks.length && `${asks.length} ${asks.length > 1 ? 'need' : 'needs'} you`, busy && `${busy} working`, lost && `${lost} not found`, rest && `${rest} waiting or finished`].filter(Boolean).join(', ');
  // an answer stays until you leave this page, and a suggestion until you decide
  const last = talk.chat.findLast((m) => m.who !== 'you'), asked = talk.chat.findLast((m) => m.who === 'you'), open = talk.chat.findLast((m) => m.shares?.some((s) => s.state === 'open')), left = open?.shares!.filter((s) => s.state === 'open') ?? [];
  const one = left.length === 1 ? left[0]! : null, effect = one && sharing(all, one), fresh = !!last && (last === open || (last.at > since && !last.shares)), answer = fresh || !!talk.thinking, more = () => setReading(true), settle = (yes: boolean) => void act(() => app.settle(open!.id, open!.shares!.indexOf(one!), yes));
  const actions: Action[] = talk.thinking ? [] : left.length && fresh ? (one ? [{ label: 'Not now', go: () => settle(false) }, ...(effect!.problem ? [] : [{ label: 'Approve', go: () => settle(true), main: true }])] : [{ label: `See the ${left.length} suggestions`, go: more, main: true }])
    : [...(left.length ? [{ label: 'See the suggestion', go: more }] : []), ...(fresh && last!.there ? [{ label: `Open ${last!.there.item ?? last!.there.name}`, go: () => onOpen(last!.there!.folder, last!.there!.step), main: true }] : !fresh && first ? [{ label: 'Go there', go: () => onOpen(first.folder), main: true }] : [])];
  const after = left.reduce((cards, s) => sharing(cards, s).all, all);
  return (<>
    {reading ? <Conversation chat={talk.chat} thinking={talk.thinking} empty="Nothing has been said yet. You can ask how your projects stand, or to use a result of one in another. Only you can approve." onClose={() => setReading(false)}>
      {(m) => <>{m.shares?.map((_, i) => <ShareCard key={i} all={all} message={m} which={i} act={act} />)}{m.there && all.some((c) => c.view && c.folder === m.there!.folder) && <button className="b sm" onClick={() => onOpen(m.there!.folder, m.there!.step)}>Open {m.there.item ?? m.there.name}</button>}</>}</Conversation>
    : <main className="page every"><header><h1>All projects</h1><p className="g">{all.length ? counts : 'You have no projects yet.'}</p><span className="sp" /><button className="b" onClick={more}>Conversation</button></header>
      <div className="rows">{all.map((c) => <button key={c.folder} className="prow" style={{ height: HIGH }} onClick={() => (c.view ? onOpen(c.folder) : onFind())}>
        <span>{(c.view ? need(c.view) : c.note !== 'Opening it…') && <em>{c.view ? need(c.view) : 'Not found'}</em>}<b>{c.name}</b><small>{c.view ? line(c.view) : `${c.note}${c.note === 'Opening it…' ? '' : ' Click to look for it.'}`}</small><small className="pth">{place(c.folder).split(' › ').slice(-3).join(' › ')}</small></span></button>)}
        <Loom all={after} before={all} /><div>{all.map((c, i) => <button key={c.folder} className="ib bin" style={{ top: i * HIGH + HIGH / 2 - 16 }} aria-label={`Remove ${c.name}`} title="Remove project" onClick={() => onLeave(c)}><Bin /></button>)}</div></div></main>}
    <footer className="foot solo"><div className="mid">{(!reading || error) && <div className="msg"><Knot busy={busy > 0 || !!talk.thinking} /><div role="status">{!reading && answer && asked && <p className="g one">You: {asked.text}</p>}
      {!reading && (talk.thinking ? <p>{talk.thinking}…</p> : fresh ? <Say text={last!.text} short={false} onMore={more} /> : <p>{first ? <><b>{first.name}</b> needs you{asks.length > 1 ? ' first' : ''}. {line(first.view!)}</> : busy ? 'Nothing needs you now. Work goes on in every project, whichever you look at.' : 'Nothing needs you now.'}</p>)}
      {!reading && fresh && one && !talk.thinking && <p className={effect!.problem ? 'err' : 'g fact'}>{effect!.problem || `Copies ${one.name} from “${one.project}” into “${one.into}”${one.used.length ? `, for ${listed(one.used)}` : ''}. ${again(effect!.again)}`}</p>}{error && <p className="err" role="alert">{error}</p>}</div>
      {!reading && actions.length > 0 && <div className="row">{actions.map((a) => <button key={a.label} className={a.main ? 'b k' : 'b'} onClick={a.go}>{a.label}</button>)}</div>}</div>}
      <ChatBox thinking={!!talk.thinking} hint="Ask about your projects, or use a result of one in another" draft={draft} onDraft={onDraft} act={act} onSend={() => app.ask(draft)} onStop={() => app.quiet()} /></div></footer>
  </>);
}

/** Choosing a result of another project. */
export function Bring({ all, view, act, onClose }: { all: Card[]; view: ProjectView; act: Act; onClose: (id?: string) => void }) {
  const here = new Set(view.project.steps.map((s) => s.link && `${s.link.project} ${s.link.step}`)), others = all.filter((c) => c.view && c.view.project.id !== view.project.id && c.view.project.steps.length);
  return (
    <main className="sheet"><div className="edge" /><div className="dh plain"><div className="r"><h1>Bring in a result</h1><button className="ib" aria-label="Close" onClick={() => onClose()}>×</button></div><p className="g">It is copied into this project. If it changes there later, you decide whether to take the newer version.</p></div>
      <div className="scr"><div className="bd bring">{!others.length && <p>You have no other project yet.</p>}{others.map((c, i) => { const v = c.view!, done = v.project.steps.filter((s) => v.states[s.id] === 'accepted'), made = done.filter((s) => s.kind === 'agent'), given = done.filter((s) => s.kind !== 'agent'), rest = v.project.steps.filter((s) => !done.includes(s));
        const rows = (steps: Step[]) => <ul className="tst">{steps.map((s) => <li key={s.id}><i className="dot" style={{ background: colorOf(s) }} /><span><b>{s.name}</b><br /><small>{done.includes(s) ? `Ready, version ${v.project.versions[s.id]?.length}` : `${WORDS[v.states[s.id]!]}. It comes in when it is finished there.`}</small></span>{here.has(`${v.project.id} ${s.id}`) ? <small>Already here</small> : <button className="b sm" aria-label={`Bring in ${s.name} from ${c.name}`} onClick={() => void act(() => app.bringIn(c.folder, s.id)).then((ok) => ok && onClose())}>Bring in</button>}</li>)}</ul>;
        return <details key={c.folder} open={i < 3}><summary><b>{c.name}</b>{progress(v.project.steps, v.states)}</summary>
          {([['Finished steps', made], ['What you provided or brought in', given], ['Not finished yet', rest]] as const).map(([title, steps], n) => steps.length > 0 && <details key={title} open={n === (made.length ? 0 : 1)}><summary><b>{title}</b>{steps.length}</summary>{rows(steps)}</details>)}</details>; })}</div></div></main>
  );
}
