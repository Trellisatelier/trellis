import { origin, type ProjectView, type Step, type StepState } from '../shared/types.ts';
import { modelsOf } from '../shared/plan.ts';
import { both, weave } from './layout.ts';
import './weave.css';
import { hue } from '../shared/who.ts';

export const colorOf = (s: Step) => hue(s.link?.by ?? s.worker?.provider ?? 'you');
const LOOK: Record<StepState, string> = { accepted: 'on', waiting: 'off', working: 'work', checking: 'work', 'needs-you': 'ask', 'out-of-date': 'redo', stopped: 'redo', failed: 'redo', 'your-turn': 'ask', away: 'work' };
export const WORDS: Record<StepState, string> = { 'your-turn': 'Your turn', away: 'On your hardware', accepted: '', waiting: 'Not started', working: 'Working', checking: 'Being checked', 'needs-you': 'Needs you', 'out-of-date': 'Out of date', stopped: 'Stopped', failed: 'Not finished' };

type Props = { steps: Step[]; /** The plan as it is now, when steps shows a change that is not saved. */ before?: Step[]; queued?: string[]; /** Items that an AI decides about, and not you. */ decided?: string[]; /** Who is at work on an item now. */ busy?: Record<string, string>; offers?: ProjectView['offers']; /** Strands that a change of this item would run along are dashed. */ ripple?: string | null; states: Record<string, StepState>; outside?: ProjectView['outside']; selected?: string; band?: boolean; onOpen?: (id: string) => void };

export function Weave({ steps: after, before, states: known, outside = {}, queued = [], decided = [], busy = {}, offers = {}, ripple, selected, band, onOpen }: Props) {
  const steps = before ? both(before, after) : after, w = weave(steps, band), step = (id: string) => steps.find((s) => s.id === id)!;
  const states = Object.fromEntries(steps.map((s) => [s.id, known[s.id] ?? 'waiting'])), used = (all: Step[] | undefined, a: string, b: string) => !!all?.find((s) => s.id === b)?.needs.includes(a);
  const change = (a: string, b: string) => (!before ? '' : !used(before, a, b) ? 'new' : !used(after, a, b) ? 'cut' : ''), turned = (id: string) => (!before ? '' : !before.some((s) => s.id === id) ? ' new' : !after.some((s) => s.id === id) ? ' cut' : '');
  const lit = (from: string, to: string) => !change(from, to) && states[from] === 'accepted' && !['waiting', 'stopped', 'failed'].includes(states[to]!);
  const flowing = (from: string, to: string) => states[from] === 'accepted' && (LOOK[states[to]!] === 'work' || (to === selected && states[to] === 'accepted'));
  const spread = new Set(ripple ? [ripple] : []); if (ripple) for (const s of steps) if (s.kind === 'agent' && s.needs.some((n) => spread.has(n))) spread.add(s.id);
  const whole = !band && !before && steps.length > 1 && steps.every((s) => states[s.id] === 'accepted');
  return (
    <div className={`map${band ? ' band' : ''}${w.height > 400 ? ' many' : ''}${whole ? ' whole' : ''}`}>
      <div className="wv" style={{ '--g': w.gap, ...(band ? {} : { maxHeight: (w.height / 125) * 280 }) } as React.CSSProperties}>
        <svg viewBox={`0 0 ${w.width} ${w.height}`} preserveAspectRatio="none" fill="none" aria-hidden="true">
          <g className="base">{w.strands.map((s) => <g key={s.from + s.to} className={`${change(s.from, s.to)}${turned(s.from) || turned(s.to) ? '' : ' alone'}`} style={{ '--sp': colorOf(step(s.from)) } as React.CSSProperties}><path className="cs" d={s.casing} /><g className="th">{s.threads.map((d) => <path key={d} d={d} />)}</g></g>)}</g>
          {w.strands.map((s) => (
            <g key={s.from + s.to} className={spread.has(s.from) && step(s.to).kind === 'agent' ? 'st spread' : 'st'} data-from={s.from} data-to={s.to} data-lit={lit(s.from, s.to)} style={{ '--l': `${s.length}px`, '--sp': colorOf(step(s.from)), '--o': lit(s.from, s.to) ? '0px' : `${s.length}px` } as React.CSSProperties}>
              <path className="cs" d={s.casing} /><g className="th">{s.threads.map((d) => <path key={d} d={d} />)}</g>
              {flowing(s.from, s.to) && <path className="fl" d={s.casing} />}
            </g>
          ))}
        </svg>
        {w.nodes.map((n) => {
          const s = step(n.id), st = states[n.id]!;
          return (
            <button key={n.id} className={`nd ${decided.includes(n.id) ? 'work' : LOOK[st]}${selected === n.id ? ' sel' : ''}${turned(n.id)}`} onClick={() => onOpen?.(n.id)} disabled={!onOpen || !known[n.id]} aria-label={`Open ${s.name}`}
              style={{ left: `${n.left}%`, top: `${n.top}%`, '--s': `${n.stretch}%`, '--d': `${n.delay}s`, '--e': Math.min(n.left, 100 - n.left), '--c': colorOf(s) } as React.CSSProperties}>
              <i /><b>{s.name}</b>
              <span><em>{outside[n.id] === 'edited' ? 'Edited by you' : outside[n.id] === 'missing' ? 'File missing' : turned(n.id) === ' new' ? 'New' : turned(n.id) === ' cut' ? 'Removed' : st === 'waiting' && queued.includes(n.id) ? 'Up next' : offers[n.id] ? 'Newer version' : s.link && st === 'waiting' ? 'Not ready yet' : decided.includes(n.id) ? 'AI decides' : WORDS[st]}</em><small>{s.link ? `From ${origin(s)}` : s.kind === 'you' ? 'You' : busy[n.id] || (s.ideas || (s.reviewers?.length ?? 0) > 1 ? `${modelsOf(s).length} models` : s.worker!.name)}</small></span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
