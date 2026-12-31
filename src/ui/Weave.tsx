import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useGraphZoom, type GraphPosition } from './GraphZoom.tsx';
import { useConnections, type ConnectMode } from './Connections.tsx';
import { Menu, type Entry } from './Menu.tsx';
import { origin, type Change, type Places, type Project, type ProjectView, type Step, type StepState } from '../shared/types.ts';
import { draftHistory, modelsOf, notices } from '../shared/plan.ts';
import { both, implied, scatter, weave } from './layout.ts';
import { connectedSteps, LOOK, nodeBadge, phoneSteps, WORDS } from './review.ts';
import './weave.css';
import { hue, nameOf } from '../shared/who.ts';

export const colorOf = (s: Step) => hue(s.link?.by ?? s.worker?.provider ?? 'you');
export { nodeBadge, WORDS };

type Props = {
  steps: Step[];
  /** The plan as it is now, when steps shows a change that is not saved. */ before?: Step[];
  queued?: string[];
  /** Items that an AI decides about, and not you. */ decided?: string[];
  /** Who is at work on an item now. */ busy?: Record<string, string>;
  offers?: ProjectView['offers'];
  /** Strands that a change of this item would run along are dashed. */ ripple?: string | null;
  states: Record<string, StepState>;
  outside?: ProjectView['outside'];
  /** Project versions/attempts/tries for unified set-aside / attempt status (UI-02). */
  versions?: Project['versions'];
  attempts?: Project['attempts'];
  tries?: Project['tries'];
  selected?: string;
  band?: boolean;
  onOpen?: (id: string) => void;
  /** Where the person put the steps. */ places?: Places | undefined;
  workflowLoops?: boolean;
  graphPosition?: React.RefObject<GraphPosition | null>;
  connectMode?: ConnectMode;
  onConnect?: (change: Change) => Promise<void>;
  /** Steps can be dragged. Resolves once the new places are in the project. */ onMove?: ((places: Places | null) => Promise<unknown>) | undefined;
  /** What a right click offers, on a step or beside them (null). */ menu?: ((id: string | null, home?: Home) => Entry[]) | undefined;
};
export type Home = { one?: (() => void) | undefined; all?: (() => void) | undefined };

/** More connections than this cross so often that they cannot be followed. */
const MANY = 18;
/** Everywhere on the map, but never so near its side that the name is lost. */
const spot = (x: number, y: number) => ({ x: Math.min(0.97, Math.max(0.03, x)), y: Math.min(1, Math.max(0, y)) });

/** You added it, and there are steps, but none of them opens it. */
const unused = (steps: Step[], s: Step) => s.kind === 'you' && s.id !== 'question' && steps.some((x) => x.kind === 'agent') && !steps.some((x) => x.needs.includes(s.id));

export function Weave({ steps: after, before, states: known, outside = {}, queued = [], decided = [], busy = {}, offers = {}, versions, attempts, tries, ripple, selected, band, onOpen, places, onMove, onConnect, workflowLoops = true, graphPosition, connectMode, menu }: Props) {
  const [asked, setAsked] = useState<{ x: number; y: number; id: string | null; items: Entry[] } | null>(null), shut = useCallback(() => setAsked(null), []);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [trial, setTrial] = useState<Places | null>(null), drag = useRef<{ x: number; y: number; from: Places; wide: number; tall: number; to?: Places } | null>(null), dragged = useRef(false), wvRef = useRef<HTMLDivElement>(null), kept = trial ?? places;
  // The SVG fills the canvas non-uniformly. Uniform zoom leaves this ratio unchanged.
  const [aspect, setAspect] = useState<number>();
  const hasReturns = !!kept || after.some((s) => s.feedback);
  const zoomable = !band && !!onOpen;
  useLayoutEffect(() => {
    if (!hasReturns) return;
    const canvas = wvRef.current!;
    const update = ({ width, height }: DOMRectReadOnly) => {
      if (width && height) setAspect(height / width);
    };
    update(canvas.getBoundingClientRect());
    const observer = new ResizeObserver(([entry]) => update(entry!.contentRect));
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [hasReturns, zoomable]);
  const steps = before ? both(before, after) : after, w = kept ? scatter(steps, kept, band, aspect) : weave(steps, band), step = (id: string) => steps.find((s) => s.id === id)!;
  // Align labels across the row, but keep stacked inputs close to their own ports.
  const rowHeight = new Map<number, number>(), stacked = new Set<number>();
  let minHeight = 0;
  if (!kept) for (const n of w.nodes) {
    rowHeight.set(n.top, Math.max(n.stretch, rowHeight.get(n.top) ?? 0));
    for (const other of w.nodes) if (other.left === n.left && other.top > n.top) {
      stacked.add(n.left);
      const gap = other.top - n.top - (other.stretch + n.stretch) / 2;
      if (gap > 0) minHeight = Math.max(minHeight, (w.height > 400 ? 94 : 124) * 100 / gap);
    }
  }
  const states = Object.fromEntries(steps.map((s) => [s.id, known[s.id] ?? 'waiting'])), used = (all: Step[] | undefined, a: string, b: string) => !!all?.find((s) => s.id === b)?.needs.includes(a);
  const change = (a: string, b: string) => (!before ? '' : !used(before, a, b) ? 'new' : !used(after, a, b) ? 'cut' : ''), turned = (id: string) => (!before ? '' : !before.some((s) => s.id === id) ? ' new' : !after.some((s) => s.id === id) ? ' cut' : '');
  const lit = (from: string, to: string) => !change(from, to) && states[from] === 'accepted' && !['waiting', 'stopped', 'failed'].includes(states[to]!);
  const flowing = (from: string, to: string) => states[from] === 'accepted' && (LOOK[states[to]!] === 'work' || (to === selected && states[to] === 'accepted'));
  const spread = new Set(ripple ? [ripple] : []); if (ripple) for (const s of steps) if (s.kind === 'agent' && s.needs.some((n) => spread.has(n))) spread.add(s.id);
  const many = kept ? !!kept.many : w.height > 400, whole = !band && !before && steps.length > 1 && steps.every((s) => states[s.id] === 'accepted');

  const zoom = useGraphZoom(zoomable, graphPosition);
  const editable = !band && !!onConnect && after.length > 1;
  const links = useConnections({ steps: after, layout: w, aspect, workflowLoops, states, versions: versions ?? {}, save: editable ? onConnect : undefined, mode: connectMode });

  // Highlight focused, hovered, or selected path while gently de-emphasizing unrelated strands/nodes.
  const activeId = links.source || connectMode ? null : focusId ?? selected;
  const related = connectedSteps(steps, activeId);
  const strandHi = (from: string, to: string) => !!activeId && (from === activeId || to === activeId);
  /** In a big plan, a connection that others already show is drawn only while you look at one of its ends. */
  const spare = w.strands.length > MANY && !connectMode && !links.source ? implied(steps) : new Set<string>();
  const strandOff = (from: string, to: string) => spare.has(`${from}>${to}`) && !strandHi(from, to) && change(from, to) !== 'cut' && !(ripple && spread.has(from));
  const strandDim = (from: string, to: string) => !!activeId && related.size > 0 && !strandHi(from, to);
  const nodeHi = (id: string) => !!activeId && id !== activeId && related.has(id);
  const nodeDim = (id: string) => !!activeId && related.size > 0 && !related.has(id);

  // Deduplicated legend by provider/color so identical dots never repeat in the legend (UI-08).
  // Multi-model brainstorm/review steps already display "N models" on their node, so exclude them from single-writer checks.
  const providerModels = new Map<string, Set<string>>();
  for (const s of steps) {
    if (s.kind === 'agent' && s.worker && !s.ideas && !(s.reviewers?.length && s.reviewers.length > 1)) {
      const set = providerModels.get(s.worker.provider) ?? new Set<string>();
      set.add(s.worker.name);
      providerModels.set(s.worker.provider, set);
    }
  }
  const legendModels = new Map<string, { name: string; color: string }>();
  for (const s of steps) {
    if (s.kind === 'you') legendModels.set('you', { name: 'Your input', color: colorOf(s) });
    else if (s.worker) {
      const names = providerModels.get(s.worker.provider);
      const label = names && names.size === 1 ? [...names][0]! : nameOf(s.worker.provider);
      legendModels.set(s.worker.provider, { name: label, color: colorOf(s) });
    }
  }
  const strands = w.strands.filter((s) => !strandOff(s.from, s.to)), look = (from: string, to: string) => (strandHi(from, to) ? ' hi' : strandOff(from, to) ? ' off' : strandDim(from, to) ? ' dim' : '');
  const bySource = [...Map.groupBy(w.strands, (s) => s.from).entries()];
  const orderedIds = [...w.nodes].sort((a, b) => a.left - b.left || a.top - b.top).map((n) => n.id);
  const focusNode = (id: string) => wvRef.current?.querySelector<HTMLButtonElement>(`button.nd[data-node-id="${CSS.escape(id)}"]:enabled`)?.focus();
  useEffect(() => {
    if (!band || !selected) return;
    wvRef.current?.querySelector<HTMLButtonElement>(`button.nd[data-node-id="${CSS.escape(selected)}"]`)?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [band, selected]);

  const put = (to: Places | null) => { setTrial(to); void onMove!(to).then(() => setTrial(null)); }, stop = () => { drag.current = null; setTrial(null); };
  /** Where everything stands in the window now, so that nothing else moves when the first step is moved. */
  const measure = (node: HTMLElement) => {
    const wv = node.parentElement!, map = wv.parentElement!, css = getComputedStyle(map), box = map.getBoundingClientRect(), r = wv.getBoundingClientRect(), scale = box.height / map.offsetHeight, top = box.top + parseFloat(css.paddingTop) * scale;
    if (kept) return { wide: r.width, tall: r.height, from: { ...kept, at: Object.fromEntries(w.nodes.map((n) => [n.id, spot(n.left / 100, n.top / 100)])) } };
    const tall = box.height - (parseFloat(css.paddingTop) + parseFloat(css.paddingBottom)) * scale;
    return { wide: r.width, tall, from: { h: Math.min(10_000, Math.max(50, (tall * w.height) / r.height)), ...(many ? { many: true as const } : {}), at: Object.fromEntries(w.nodes.map((n) => [n.id, spot(n.left / 100, (r.top + (n.top / 100) * r.height - top) / tall)])) } };
  };
  const shift = (from: Places, id: string, dx: number, dy: number): Places => { const p = from.at[id]!; return { ...from, at: { ...from.at, [id]: spot(p.x + dx, p.y + dy) } }; };
  /** The place Trellis would give a step, in the same measure. Once every step is there, nothing is kept. */
  const home = (node: HTMLElement | null, id: string): Home => {
    if (!kept) return {}; const all = () => put(null); if (!node) return { all };
    const { from, tall } = measure(node), own = weave(steps), high = Math.min(tall, (own.height / 125) * 280 * zoom.scale), usual = Object.fromEntries(own.nodes.map((n) => [n.id, spot(n.left / 100, ((tall - high) / 2 + (n.top / 100) * high) / tall)])), there = (x: string) => Math.hypot(from.at[x]!.x - usual[x]!.x, from.at[x]!.y - usual[x]!.y) < 0.004;
    return { all, one: there(id) ? undefined : () => put(steps.every((s) => s.id === id || there(s.id)) ? null : { ...from, at: { ...from.at, [id]: usual[id]! } }) };
  };
  const ask = (e: React.SyntheticEvent<HTMLElement>, x: number, y: number, id: string | null) => { e.preventDefault(); e.stopPropagation(); if (drag.current) stop(); setAsked({ x, y, id, items: menu!(id, onMove && home(id ? e.currentTarget : null, id ?? '')) }); };
  /** A step follows the pointer, and its strands follow the step. Plain arrows move focus between steps; Shift+arrows move a step. */
  const onNodeKey = (id: string) => (e: React.KeyboardEvent<HTMLElement>) => {
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (e.key === 'Escape' && drag.current) { stop(); return; }
    if ((e.key === 'F10' && e.shiftKey || e.key === 'ContextMenu') && menu) { const r = e.currentTarget.getBoundingClientRect(); ask(e, r.right, r.bottom, id); return; }
    if (by && e.shiftKey && onMove && !trial) { e.preventDefault(); const { from, wide, tall } = measure(e.currentTarget); put(shift(from, id, (by[0]! * 24) / wide, (by[1]! * 24) / tall)); return; }
    if (!e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
      const i = orderedIds.indexOf(id);
      if (i < 0) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); focusNode(orderedIds[(i + 1) % orderedIds.length]!); }
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); focusNode(orderedIds[(i - 1 + orderedIds.length) % orderedIds.length]!); }
      else if (e.key === 'Home') { e.preventDefault(); focusNode(orderedIds[0]!); }
      else if (e.key === 'End') { e.preventDefault(); focusNode(orderedIds[orderedIds.length - 1]!); }
    }
  };
  const hold = (id: string) => ({
    onKeyDown: onNodeKey(id),
    title: onMove ? `${step(id).name} — Drag to move. Right-click for more` : step(id).name,
    ...(connectMode ? links.handles(id) : {
      onClick: () => {
        if (!dragged.current) onOpen?.(id);
        dragged.current = false;
      },
    }),
    ...(!onMove ? {} : {
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => { dragged.current = false; if (e.button || e.ctrlKey || e.pointerType === 'touch' || trial) return; drag.current = { x: e.clientX, y: e.clientY, ...measure(e.currentTarget) }; e.currentTarget.setPointerCapture(e.pointerId); },
      onPointerMove: (e: React.PointerEvent) => { const d = drag.current; if (!d || (!d.to && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4)) return; dragged.current = true; setTrial((d.to = shift(d.from, id, (e.clientX - d.x) / d.wide, (e.clientY - d.y) / d.tall))); },
      onPointerUp: () => { const to = drag.current?.to; drag.current = null; if (to) put(to); }, onPointerCancel: stop,
    }),
  });
  const legend = !band && (zoomable || legendModels.size > 0) && <div className="weave-legend" aria-label="Graph legend">
    <div className="row">{[...legendModels.values()].map((m) => <span key={m.name} className="leg-item"><i className="dot" style={{ background: m.color }} />{m.name}</span>)}</div>
    {!editable && <span className="g leg-note">Taller bars connect more inputs</span>}
    {strands.length < w.strands.length && <span className="g leg-note">Point at a step to see all its connections</span>}
    {zoom.controls}
  </div>;
  const drawing = (
      <div ref={wvRef} className="wv" data-editable={editable || undefined} data-connecting={!!connectMode || undefined} style={{ '--g': w.gap, '--lanes': w.height / 125, ...(band || kept ? {} : { maxHeight: (w.height / 125) * 280 }) } as React.CSSProperties}>
        <svg viewBox={`0 0 ${w.width} ${w.height}`} preserveAspectRatio="none" fill="none" aria-hidden="true">
          {bySource.map(([fromId, group]) => (
            <g key={fromId} className="src-grp">
              <g className="casings">{group.map((s) => <path key={s.from + s.to} className={`cs${look(s.from, s.to).replace(' hi', '')}`} d={s.casing} />)}</g>
              <g className="base">{group.map((s) => <g key={s.from + s.to} className={`${change(s.from, s.to)}${turned(s.from) || turned(s.to) ? '' : ' alone'}${look(s.from, s.to)}`} style={{ '--sp': colorOf(step(s.from)) } as React.CSSProperties}><g className="th">{s.threads.map((d, i) => <path key={i} d={d} />)}</g></g>)}</g>
              {group.map((s) => (
                <g key={s.from + s.to} className={`${spread.has(s.from) && step(s.to).kind === 'agent' ? 'st spread' : 'st'}${look(s.from, s.to)}`} data-from={s.from} data-to={s.to} data-lit={lit(s.from, s.to)} style={{ '--l': `${s.length}px`, '--sp': colorOf(step(s.from)), '--o': lit(s.from, s.to) ? '0px' : `${s.length}px` } as React.CSSProperties}>
                  <g className="th">{s.threads.map((d, i) => <path key={i} d={d} />)}</g>
                  {flowing(s.from, s.to) && <path className="fl" d={s.casing} />}
                </g>
              ))}
            </g>
          ))}
          {editable && strands.map(({ from, to, casing }) => used(after, from, to) &&
            <path key={from + ':' + to} className="link-hit" d={casing} {...links.route(from, to)}>
              <title>{step(from).name} → {step(to).name}</title>
            </path>)}
        </svg>
        {!band && links.overlay}
        {w.nodes.map((n) => {
          const s = step(n.id), st = states[n.id]!;
          const hist = versions && attempts ? draftHistory({ versions, attempts, tries }, n.id) : null;
          const { label, look } = nodeBadge(s, st, { outside, queued, decided, offers, turned: turned(n.id), histLabel: hist?.label, unused: unused(after, s) });
          const badgeKind = s.kind === 'you' && st === 'accepted' && !outside[n.id] && !offers[n.id] ? 'in' : look;
          const multiForProvider = s.kind === 'agent' && !!s.worker && (providerModels.get(s.worker.provider)?.size ?? 0) > 1;
          const sub = hist ? `${hist.attempts} ${hist.attempts === 1 ? 'attempt' : 'attempts'}`
            : s.link ? `From ${origin(s)}`
            : busy[n.id] ? busy[n.id]
            : s.kind === 'you' ? ''
            : s.ideas || (s.reviewers?.length ?? 0) > 1 ? `${modelsOf(s).length} models`
            : multiForProvider ? s.worker!.name : '';
          return (
            <Fragment key={n.id}>
              <button data-node-id={n.id} data-stack={stacked.has(n.left) ? (n.left === w.nodes[0]?.left ? 'inputs' : 'branch') : undefined}
                data-link={links.source === n.id ? 'source' : links.targets.has(n.id) ? 'target' : undefined}
                aria-pressed={connectMode ? links.source === n.id : undefined}
                className={`nd ${look}${selected === n.id ? ' sel' : ''}${nodeHi(n.id) ? ' hi' : ''}${nodeDim(n.id) ? ' dim' : ''}${turned(n.id)}`} {...hold(n.id)}
                onMouseEnter={() => setFocusId(n.id)} onMouseLeave={() => setFocusId((cur) => (cur === n.id ? null : cur))}
                onFocus={() => setFocusId(n.id)} onBlur={() => setFocusId((cur) => (cur === n.id ? null : cur))}
                onContextMenu={menu && ((e) => ask(e, e.clientX, e.clientY, n.id))}
                disabled={!onOpen || !known[n.id] || (!!connectMode && !after.some((x) => x.id === n.id))}
                aria-label={connectMode ? s.name : `Open ${s.name} (${sub ? `${label}, ${sub}` : label})`}
                aria-keyshortcuts={onMove ? 'ArrowLeft ArrowRight Home End Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown Shift+F10' : 'ArrowLeft ArrowRight Home End'}
                style={{ left: `${n.left}%`, top: `${n.top}%`, '--s': `${n.stretch}%`, '--label-gap': (stacked.has(n.left) ? 0 : (rowHeight.get(n.top) ?? n.stretch) - n.stretch) / 2 + 'cqh', '--d': `${n.delay}s`, ...(n.room ? { '--g': n.room } : {}), '--e': Math.min(n.left, 100 - n.left), '--c': colorOf(s) } as React.CSSProperties}>
                <i /><b title={s.name}>{s.name}</b>
                <span><em className={`st-badge ${badgeKind}`}>{label}</em>{sub && <small>{sub}</small>}</span>
              </button>
              {links.port(n, s)}
            </Fragment>
          );
        })}
      </div>
  );
  return (
    <>
      {links.guide}
      <div ref={zoom.viewport} onKeyDown={zoom.key} className={`map${zoomable ? ' zoomable' : ''}${trial ? ' moving' : ''}${band ? ' band' : ''}${band && w.height > 250 ? ' tight' : ''}${many ? ' many' : ''}${whole ? ' whole' : ''}`} role="region" aria-label="Project pipeline graph" onContextMenu={menu && ((e) => ask(e, e.clientX, e.clientY, null))}>
        {asked && <Menu x={asked.x} y={asked.y} name={asked.id ? step(asked.id).name : 'Steps'} items={asked.items} onClose={shut} />}
        {zoomable ? (
          <div ref={zoom.canvas} {...zoom.background} className="map-canvas" data-enlarged={zoom.scale > 1 || undefined} data-editable={editable || undefined} style={{ '--g': w.gap, zoom: zoom.scale, ...(minHeight ? { minHeight: Math.ceil(minHeight) + 104 } : {}) } as React.CSSProperties}>
            {drawing}
          </div>
        ) : drawing}
        {!zoomable && legend}
      </div>
      {zoomable && legend}
    </>
  );
}

/** Compact scannable list view of all steps in a project (UI-08). */
export function StepList({ phone, view, onOpen }: { phone?: boolean; view: ProjectView; onOpen: (id: string) => void }) {
  const p = view.project, openWarnings = notices(p, view.flags).filter((n) => n.kind === 'warning');
  const steps = phone ? phoneSteps(view) : p.steps;
  const stepName = (id: string) => p.steps.find((x) => x.id === id)?.name ?? id;
  return (
    <div className="step-list-wrap">
      <table className="step-list">
        <thead><tr><th>Step</th><th>Status</th>{!phone && <><th>Inputs</th><th>Models</th></>}<th /></tr></thead>
        <tbody>
          {steps.map((s) => {
            const st = view.states[s.id]!, hist = draftHistory(p, s.id);
            const { label, look } = nodeBadge(s, st, { outside: view.outside, queued: view.queued, offers: view.offers, histLabel: hist?.label });
            const badgeKind = s.kind === 'you' && st === 'accepted' && !view.outside[s.id] && !view.offers[s.id] ? 'in' : look;
            const warn = openWarnings.find((w) => w.step === s.id);
            const ver = p.versions[s.id]?.at(-1);
            return (
              <tr key={s.id}>
                <td><i className="dot" style={{ background: colorOf(s) }} /> <b>{s.name}</b>{ver && <small className="g"> v{ver.n}</small>}</td>
                <td><span className={`st-badge ${badgeKind}`}>{hist ? hist.summary : label}</span>{view.reviewNotes?.[s.id]?.length && <small className="warn"> · {view.reviewNotes[s.id]![0]}</small>}{warn && <small className="warn"> · {warn.says}</small>}</td>
                {!phone && <><td className="g">{s.needs.length ? [...s.needs.map(stepName), ...Object.entries(s.feedback ?? {}).map(([x, n]) => `↶ ${stepName(x)} ${n ? 'v' + n : '—'}`)].join(', ') : s.kind === 'you' ? 'Provided input' : 'None'}</td>
                <td className="g">{s.kind === 'you' ? 'You' : modelsOf(s).map((m) => m.name).join(' / ')}</td></>}
                <td><button className="b sm" aria-label={`Open ${s.name}`} onClick={() => onOpen(s.id)}>Open</button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
