// Every project on one loom, one row each. A strand between two rows is a result that one project uses from another.
import { useEffect, useRef, useState } from 'react';
import { draftHistory, progress, sharing, sourceOf } from '../shared/plan.ts';
import type { Card, ProjectView, Step, Talk } from '../shared/types.ts';
import { app, away as elsewhere, list as listed, place } from './bridge.ts';
import { ChatBox, Conversation, Say, ShareCard } from './Chat.tsx';
import { again } from './Editor.tsx';
import { weave } from './layout.ts';
import { Knot } from './Logo.tsx';
import { Menu, type Entry } from './Menu.tsx';
import { filterProjectsByName, projectRowSummary, type RowSummary, type RowTarget } from './review.ts';
import type { Action } from './status.ts';
import type { Leaving } from './Leave.tsx';
import { colorOf, WORDS } from './Weave.tsx';

export { filterProjectsByName, projectRowSummary, type RowSummary, type RowTarget };

type Act = (f: () => Promise<unknown>) => Promise<boolean>;
const HIGH = 178, PAD = 34, WIDTH = 1400;

/** A row leaves out what came from another project, because its strand comes straight from there. Only linked rows share their columns, so unrelated projects keep their scale. */
function rows(all: Card[]) {
  const key = (c: Card, id: string) => `${c.folder} ${id}`, start = (s: Step) => { const c = s.link && sourceOf(all, s); return c?.view!.project.steps.some((x) => x.id === s.link!.step) ? key(c, s.link!.step) : ''; };
  const passed = new Set(all.flatMap((c) => c.view?.project.steps.map(start) ?? [])), uses = new Map<string, string[]>(), cols = new Map<string, number>();
  const neighbors = new Map(all.map((card) => [card, new Set<Card>()]));
  const plans = all.map((card, row) => {
    const every = card.view?.project.steps ?? [], hidden = every.filter((s) => start(s) && !passed.has(key(card, s.id)) && every.some((u) => u.needs.includes(s.id)));
    const steps = every.filter((s) => !hidden.includes(s)).map((s) => ({ ...s, needs: s.needs.filter((n) => !hidden.some((h) => h.id === n)) }));
    const links = every.filter(start).flatMap((s) => (hidden.includes(s) ? every.filter((u) => u.needs.includes(s.id)) : [s]).map((to) => ({ from: start(s), to: key(card, to.id), item: s })));
    for (const { item } of links) {
      const source = sourceOf(all, item)!;
      neighbors.get(card)!.add(source);
      neighbors.get(source)!.add(card);
    }
    for (const s of steps) uses.set(key(card, s.id), [...s.needs.map((n) => key(card, n)), ...links.filter((l) => l.to === key(card, s.id)).map((l) => l.from)]);
    return { card, row, steps, links };
  });
  const col = (k: string): number => { if (!cols.has(k)) { cols.set(k, 0); cols.set(k, Math.max(-1, ...(uses.get(k) ?? []).map(col)) + 1); } return cols.get(k)!; };
  const last = new Map<Card, number>();
  for (const { card } of plans) {
    if (last.has(card)) continue;
    const group = new Set([card]);
    let width = 1;
    for (const member of group) {
      for (const other of neighbors.get(member)!) group.add(other);
      for (const s of member.view?.project.steps ?? []) width = Math.max(width, col(key(member, s.id)));
    }
    for (const member of group) last.set(member, width);
  }
  return plans.map((p) => { const w = p.steps.length ? weave(p.steps, true, { col: (id) => col(key(p.card, id)), cols: last.get(p.card)! }) : null; return { ...p, w, nodes: (w?.nodes ?? []).map((n) => ({ ...n, key: key(p.card, n.id), y: p.row * HIGH + PAD + (n.top / 100) * (HIGH - 2 * PAD) })) }; });
}

/** What is only suggested is dashed. Labels cross-project links and key milestones (UI-08). */
function Loom({ all, before }: { all: Card[]; before: Card[] }) {
  const real = all === before ? null : new Set(rows(before).flatMap((r) => r.links.map((l) => l.from + l.to)));
  const drawn = rows(all), spot = new Map<string, { x: number; y: number }>(drawn.flatMap((r) => r.nodes.map((n) => [n.key, { x: (n.left / 100) * WIDTH, y: n.y }] as const))), named = new Set<string>(drawn.flatMap((r) => r.links.flatMap((l) => [l.from, l.to])));
  // Also label the last milestone (deliverable / pending step) of each row so miniatures are readable without clicking
  for (const r of drawn) {
    const last = r.nodes.at(-1);
    if (last) named.add(last.key);
    const activeNode = r.nodes.find((n) => {
      const st = r.card.view?.states[n.id];
      return st === 'needs-you' || st === 'working' || st === 'checking' || (r.card.view && !!draftHistory(r.card.view.project, n.id));
    });
    if (activeNode) named.add(activeNode.key);
  }
  return (
    <div className="mini" aria-hidden="true">
      <svg viewBox={`0 0 ${WIDTH} ${all.length * HIGH}`} preserveAspectRatio="none" fill="none">
        {drawn.map(({ card, row, steps, w }) => {
          if (!w) return null;
          const k = (HIGH - 2 * PAD) / w.height, of = (id: string) => steps.find((s) => s.id === id)!, st = card.view!.states;
          const bySource = [...Map.groupBy(w.strands, (s) => s.from).entries()];
          return (
            <g key={card.folder} transform={`translate(0 ${row * HIGH + PAD}) scale(1 ${k})`}>
              {bySource.map(([fromId, group]) => {
                const ordered = [...group].sort((a, b) => Number(st[a.from] === 'accepted' && !['waiting', 'stopped', 'failed'].includes(st[a.to]!)) - Number(st[b.from] === 'accepted' && !['waiting', 'stopped', 'failed'].includes(st[b.to]!)));
                return (
                  <g key={fromId}>
                    {ordered.map((s) => <path key={`c-${s.from}-${s.to}`} className="cs" d={s.casing} />)}
                    {ordered.map((s) => {
                      const lit = st[s.from] === 'accepted' && !['waiting', 'stopped', 'failed'].includes(st[s.to]!);
                      return <path key={`s-${s.from}-${s.to}`} className="mini-line" d={s.casing} style={{ stroke: lit ? colorOf(of(s.from)) : 'var(--faint)' }} />;
                    })}
                  </g>
                );
              })}
            </g>
          );
        })}
        {drawn.flatMap(({ card, links }) => links.map((l) => { const a = spot.get(l.from), b = spot.get(l.to); if (!a || !b) return null;
          const linePath = between(a, b, [...spot.values()].filter((p) => p !== a && p !== b));
          return <g key={l.from + l.to + l.item.id} className={`between${real && !real.has(l.from + l.to) ? ' new' : ''}`} data-from={l.from.split('/').at(-1)} data-to={l.to.split('/').at(-1)} style={{ stroke: card.view!.states[l.item.id] === 'accepted' ? colorOf(l.item) : 'var(--faint)' }}><path className="cs" d={linePath(0)} /><path className="mini-line" d={linePath(0)} /></g>; }))}
      </svg>
      {drawn.flatMap(({ card, steps, nodes }) => nodes.map((n) => { const s = steps.find((q) => q.id === n.id)!, state = card.view!.states[n.id]!, hist = card.view && draftHistory(card.view.project, n.id); return <i key={n.key} className={`mn ${state === 'accepted' ? 'on' : state === 'needs-you' ? 'ask' : state === 'working' || state === 'checking' ? 'work' : hist ? 'redo' : ''}`} style={{ left: `${n.left}%`, top: n.y, '--c': colorOf(s) } as React.CSSProperties}>{named.has(n.key) && <b>{s.name}</b>}</i>; }))}
    </div>
  );
}

type Point = { x: number; y: number };
/** A line between two rows that touches no other item, because a line through an item would look like a connection. */
function between(a: Point, b: Point, others: Point[]): (o: number) => string {
  const curve = (p: Point[]) => Array.from({ length: 41 }, (_, i) => { const t = i / 40, u = 1 - t, k = [u ** 3, 3 * u * u * t, 3 * u * t * t, t ** 3]; return { x: p.reduce((n, q, j) => n + q.x * k[j]!, 0), y: p.reduce((n, q, j) => n + q.y * k[j]!, 0) }; });
  const down = Math.sign(b.y - a.y), tries: Point[][][] = [];
  for (const f of [0.5, 0.25, 0.75, 0.1, 0.9]) { const m = a.x + (b.x - a.x) * f; tries.push([[a, { x: m, y: a.y }, { x: m, y: b.y }, b]]); }
  for (const row of [Math.round(b.y / HIGH - down / 2), Math.round(a.y / HIGH + down / 2)]) for (const r of [90, 50, 30]) { const y = row * HIGH, p = { x: a.x + r, y }, q = { x: b.x - r, y }, m = a.x + r / 2, n = b.x - r / 2; if (q.x > p.x) tries.push([[a, { x: m, y: a.y }, { x: m, y }, p], [p, p, q, q], [q, { x: n, y }, { x: n, y: b.y }, b]]); }
  const hits = (t: Point[][]) => t.flatMap(curve).filter((p) => others.some((o) => Math.abs(o.x - p.x) < 20 && Math.abs(o.y - p.y) < 14)).length, best = tries.reduce((x, y) => (hits(y) < hits(x) ? y : x));
  return (o) => `M${a.x} ${a.y + o}` + best.map(([, p, q, r]) => `C${p!.x} ${p!.y + o} ${q!.x} ${q!.y + o} ${r!.x} ${r!.y + o}`).join('');
}

type AllProps = {
  all: Card[]; talk: Talk; error: string; draft: string; onDraft: (text: string) => void; act: Act;
  onList: (all: Card[]) => void;
  onOpen: (folder: string, target?: { step?: string; tab?: 'doc' | 'checks'; notices?: boolean }) => void;
  onRename: (folder: string, name: string) => void;
  onFind: () => void; onLeave: (x: Leaving) => void;
};

export function AllProjects({ all, talk, error, draft, onDraft, act, onList, onOpen, onFind, onLeave, onRename }: AllProps) {
  const [reading, setReading] = useState(false), [since] = useState(() => new Date().toISOString());
  const [rowMenu, setRowMenu] = useState<{ x: number; y: number; card: Card } | null>(null);
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => { app.all().then(onList, () => {}); }, []); // files may have changed since

  // Consistent Escape dismissal and keyboard shortcut (`/` or Cmd/Ctrl+K) on All projects (UI-12)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (document.querySelector('dialog[open]')) return;
      if (!reading && all.length > 0 && ((e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k'))) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (e.key === '/' && (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT')) return;
        e.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (e.key !== 'Escape') return;
      if (rowMenu) { e.preventDefault(); setRowMenu(null); return; }
      if (reading) { e.preventDefault(); setReading(false); return; }
      if (query) { e.preventDefault(); setQuery(''); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [rowMenu, reading, query, all.length]);

  const summaries = all.map((c) => ({ c, sum: projectRowSummary(c) }));
  const pending = summaries.filter((x) => x.sum.category === 'needs-approval');
  const available = summaries.filter((x) => x.sum.category === 'action-available');
  const busy = summaries.filter((x) => x.sum.category === 'working').length;
  const complete = summaries.filter((x) => x.sum.badge === 'Complete').length;
  const lost = summaries.filter((x) => x.sum.category === 'lost').length;
  const first = pending[0]?.c;

  const counts = [
    pending.length && `${pending.length} pending approval`,
    busy && `${busy} working`,
    available.length && `${available.length} with available ${available.length === 1 ? 'action' : 'actions'}`,
    complete && `${complete} complete`,
    lost && `${lost} not found`,
  ].filter(Boolean).join(' · ');

  const openTarget = (c: Card, t: RowTarget) => {
    if (t.kind === 'find') { onFind(); return; }
    if (t.kind === 'notices') { onOpen(c.folder, { notices: true }); return; }
    if (t.kind === 'step') { onOpen(c.folder, { step: t.stepId, ...(t.tab ? { tab: t.tab } : {}) }); return; }
    onOpen(c.folder);
  };

  const last = talk.chat.findLast((m) => m.who !== 'you'), asked = talk.chat.findLast((m) => m.who === 'you'), open = talk.chat.findLast((m) => m.shares?.some((s) => s.state === 'open')), left = open?.shares!.filter((s) => s.state === 'open') ?? [];
  const one = left.length === 1 ? left[0]! : null, effect = one && sharing(all, one), fresh = !!last && (last === open || (last.at > since && !last.shares)), answer = fresh || !!talk.thinking, more = () => setReading(true), settle = (yes: boolean) => void act(() => app.settle(open!.id, open!.shares!.indexOf(one!), yes));
  const actions: Action[] = talk.thinking ? [] : left.length && fresh ? (one ? [{ label: 'Not now', go: () => settle(false) }, ...(effect!.problem ? [] : [{ label: 'Approve', go: () => settle(true), main: true }])] : [{ label: `See the ${left.length} suggestions`, go: more, main: true }])
    : [...(left.length ? [{ label: 'See the suggestion', go: more }] : []), ...(fresh && last!.there ? [{ label: `Open ${last!.there.item ?? last!.there.name}`, go: () => onOpen(last!.there!.folder, last!.there!.step ? { step: last!.there!.step } : undefined), main: true }] : !fresh && first ? [{ label: 'Review now', go: () => openTarget(first, pending[0]!.sum.target), main: true }] : [])];
  const after = left.reduce((cards, s) => sharing(cards, s).all, all);
  const trimmed = query.trim();
  const visibleCards = filterProjectsByName(all, query);
  const visibleSet = new Set(visibleCards.map((c) => c.folder));
  const visibleSummaries = summaries.filter(({ c }) => visibleSet.has(c.folder));
  const visibleAfter = after.filter((c) => visibleSet.has(c.folder));

  const menuFor = (c: Card): Entry[] => [
    ...(c.view ? [{ label: 'Open project', go: () => onOpen(c.folder) }] : [{ label: 'Find folder', go: onFind }]),
    ...(c.view && !elsewhere ? [{ label: 'Rename', text: c.name, hint: 'This also renames the project folder.', go: (name: string) => onRename(c.folder, name) }] : []),
    ...(c.view && !elsewhere ? [{ label: 'Show in Finder', go: () => act(() => app.showProject(c.folder)) }] : []),
    null,
    { label: 'Remove project…', go: () => onLeave(c) },
  ];

  return (<>
    {reading ? <Conversation chat={talk.chat} thinking={talk.thinking} empty="Nothing has been said yet. You can ask how your projects stand, or to use a result of one in another. Only you can approve." onClose={() => setReading(false)}>
      {(m) => <>{m.shares?.map((_, i) => <ShareCard key={i} all={all} message={m} which={i} act={act} />)}{m.there && all.some((c) => c.view && c.folder === m.there!.folder) && <button className="b sm" onClick={() => onOpen(m.there!.folder, m.there!.step ? { step: m.there!.step } : undefined)}>Open {m.there.item ?? m.there.name}</button>}</>}</Conversation>
    : <main className="page every">
      <header>
        <div><h1>All projects</h1><p className="g">{all.length ? counts : 'You have no projects yet.'}</p></div>
        {all.length > 0 && <div className="every-tools">
          <div className="every-search">
            <div className="set-search-box">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
              <input
                ref={searchRef}
                type="search"
                aria-label="Filter projects by name"
                placeholder="Filter projects…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    if (query) setQuery('');
                    else searchRef.current?.blur();
                  }
                }}
              />
              {query && <button type="button" className="x" aria-label="Clear project filter" onClick={() => { setQuery(''); searchRef.current?.focus(); }}>×</button>}
            </div>
            {trimmed && <p className="every-match g" role="status">Showing {visibleCards.length} of {all.length}</p>}
          </div>
          <div className="mini-key" aria-label="Miniature graph key">
            <span><i className="mn on" /> Approved</span>
            <span><i className="mn ask" /> Pending approval</span>
            <span><i className="mn work" /> Working</span>
            <span><i className="mn redo" /> Set aside</span>
            <span><i className="mn" /> Waiting</span>
          </div>
        </div>}
      </header>
      {all.length > 0 && visibleSummaries.length === 0 ? (
        <div className="every-empty" role="status">
          <p><b>No projects match “{trimmed}”.</b></p>
          <p className="g">Try another part of a project name, or clear the search to see all {all.length} {all.length === 1 ? 'project' : 'projects'}.</p>
          <button type="button" className="b sm" onClick={() => { setQuery(''); searchRef.current?.focus(); }}>Clear search</button>
        </div>
      ) : (
        <div className="rows">{visibleSummaries.map(({ c, sum }) => (
          <div key={c.folder} className="prow" style={{ height: HIGH }} onClick={() => (c.view ? onOpen(c.folder) : onFind())} role="button" tabIndex={0} onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (c.view) onOpen(c.folder); else onFind(); } }}>
            <div className="prow-info">
              <div className="prow-top">
                <b>{c.name}</b>
                <em className={`st-badge ${sum.badge === 'Complete' ? 'on' : sum.category === 'needs-approval' ? 'ask' : sum.category === 'working' ? 'work' : sum.category === 'lost' ? 'err' : 'redo'}`}>{sum.badge}</em>
              </div>
              <p className="prow-detail" title={sum.detail}>{sum.detail}</p>
              <div className="prow-bar">
                <button type="button" className={`b sm${sum.category === 'needs-approval' || sum.category === 'action-available' ? ' k' : ''}`} onClick={(e) => { e.stopPropagation(); openTarget(c, sum.target); }}>{sum.actionLabel}</button>
              </div>
              <small className="pth">{place(c.folder).split(' › ').slice(-3).join(' › ')}</small>
            </div>
          </div>
        ))}
          {visibleCards.length > 0 && <Loom all={visibleAfter} before={visibleCards} />}
          <div>{visibleCards.map((c, i) => <button key={c.folder} type="button" className="ib bin" style={{ top: i * HIGH + HIGH / 2 - 16 }} aria-label={`More actions for ${c.name}`} title="More actions" aria-haspopup="menu" aria-expanded={rowMenu?.card.folder === c.folder} onClick={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); setRowMenu({ x: r.right, y: r.bottom + 4, card: c }); }}>⋯</button>)}</div>
        </div>
      )}
      {rowMenu && <Menu x={rowMenu.x} y={rowMenu.y} align="right" name={rowMenu.card.name} items={menuFor(rowMenu.card)} onClose={() => setRowMenu(null)} />}
    </main>}
    <footer className="foot solo"><div className="mid">{(!reading || error) && <div className="msg"><Knot busy={busy > 0 || !!talk.thinking} /><div role="status">{!reading && answer && asked && <p className="g one">You: {asked.text}</p>}
      {!reading && (talk.thinking ? <p>{talk.thinking}…</p> : fresh ? <Say text={last!.text} short={false} onMore={more} /> : <p>{first ? <><b>{first.name}</b> has a pending approval{pending.length > 1 ? ` (${pending.length} total)` : ''}. {pending[0]!.sum.detail}</> : available.length ? <>No pending approvals. {available.length} {available.length === 1 ? 'project has an available action' : 'projects have available actions'}.</> : busy ? 'No pending approvals. Work continues in the background.' : 'No pending approvals. All projects are complete.'}</p>)}
      {!reading && fresh && one && !talk.thinking && <p className={effect!.problem ? 'err' : 'g fact'}>{effect!.problem || `Copies ${one.name} from “${one.project}” into “${one.into}”${one.used.length ? `, for ${listed(one.used)}` : ''}. ${again(effect!.again)}`}</p>}{error && <p className="err" role="alert">{error}</p>}</div>
      {!reading && actions.length > 0 && <div className="row">{actions.map((a) => <button key={a.label} className={a.main ? 'b k' : 'b'} onClick={a.go}>{a.label}</button>)}</div>}</div>}
      <ChatBox thinking={!!talk.thinking} hint="Ask about your projects, or use a result of one in another" draft={draft} onDraft={onDraft} act={act} onSend={() => app.ask(draft)} onStop={() => app.quiet()} onTalk={() => setReading(!reading)} talking={reading} /></div></footer>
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
