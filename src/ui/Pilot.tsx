// Approval mode: every step, key decisions or AI approval, scope, what advances automatically, and decision history (UI-10).
import { dates } from '../shared/words.ts';
import { maker } from '../shared/who.ts';
import type { Choice, Decision, ProjectView } from '../shared/types.ts';
import { app, list } from './bridge.ts';
import { hue } from '../shared/who.ts';
import { goesOn } from '../shared/plan.ts';

export const modeOf = (p: ProjectView['project']) => (p.pilot ? 'AI approval' : p.keys ? 'Key decisions' : 'Manual approval');

const when = (t: string) => new Date(t).toLocaleString(dates(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
function did(d: Decision): string {
  if (d.do === 'plan') return 'Approved the plan';
  if (d.do === 'approved') return `Approved version ${d.n}`;
  if (d.do === 'exception') return `Accepted version ${d.n}, although a check did not pass`;
  if (d.do === 'chose') return `Chose ${d.what}`;
  if (d.do === 'kept') return `Kept ${d.what} sources`;
  if (d.do === 'gave') return 'Went on with an assumption';
  if (d.do === 'change') return 'Asked for a change';
  if (d.do === 'again') return 'Started it again, because it had failed';
  return 'Left it to you';
}

/** by: who would decide, the coordinator first. */
export function Pilot({ view, by, act, onOpen, onClose }: { view: ProjectView; by: Choice[]; act: (f: () => Promise<unknown>) => Promise<boolean>; onOpen: (id: string) => void; onClose: () => void }) {
  const p = view.project, on = !!p.pilot, all = p.decisions ?? [], first = by[0], other = first && by.find((c) => maker(c) !== maker(first));
  const mode = modeOf(p), stops = p.keys ? p.steps.filter((s) => s.kind === 'agent' && !goesOn(p, s)) : [];
  const autoSteps = p.steps.filter((s) => s.kind === 'agent' && s.auto);
  return <main className="sheet"><div className="edge" /><div className="dh plain"><div className="r"><div><h1>Approval mode</h1><p className="g"><b>{mode}</b> · Applies only to <b>{p.name}</b></p></div><button className="ib" aria-label="Close" onClick={onClose}>×</button></div></div>
    <div className="scr"><div className="bd pilot">
      <div className="why"><b>Current mode: {mode}.</b> {p.keys ? <>A step goes on by itself when nothing in it is open. {stops.length > 0 && <>It always stops at {list(stops.map((s) => s.name))}.</>}</> : on ? `An AI can approve drafts, plans, choices, and source lists in ${p.name} and record its stated reason for each.` : `Every draft, plan, choice, and source list in ${p.name} waits for your approval${autoSteps.length ? ` (except ${autoSteps.length} ${autoSteps.length === 1 ? 'step' : 'steps'} with per-step auto-approve enabled)` : ''}.`}</div>
      {all.length > 0 && <><h2>Decisions made by AI</h2><table className="open"><thead><tr><th>About</th><th>Decision</th><th>The reason it claims</th><th /></tr></thead><tbody>{all.toReversed().map((d) => <tr key={d.at + d.on}><td><b>{d.name}</b><br /><small className="g">{when(d.at)}</small></td><td><b className={d.do === 'exception' ? 'err' : d.do === 'left' ? 'warn' : undefined}>{did(d)}</b>{d.what && ['change', 'gave', 'again'].includes(d.do) && <><br />{d.what}</>}<br /><small className="g"><i className="dot" style={{ background: hue(d.provider) }} /> {d.by}</small></td><td>{d.why}</td><td>{d.step && p.steps.some((s) => s.id === d.step) && <button className="b sm" onClick={() => onOpen(d.step!)}>Open</button>}</td></tr>)}</tbody></table></>}
      <h2>What can advance automatically</h2>
      <p>In <b>Manual approval</b>, work pauses before every approval unless you enable per-step auto-approve on a specific step. In <b>Key decisions</b>, a step goes on when no check failed and nothing is flagged. Choices, sources, programs, locked steps, budgets, revised documents and final documents always wait for you, and so does any change you asked for. If no second model checks a step, only programs have looked at it, and the next step that waits for you says so. In <b>AI approval</b>, the AI can advance plans, written drafts, option choices, and source lists automatically while recording why.</p>
      {!p.keys && <p className="why"><b>A reason is a claim, not a proof.</b> The AI has only read the work, and it can be wrong. Anything it approves is marked under its model name, never as approved by you.</p>}
      {first && !p.keys && <p><i className="dot" style={{ background: hue(first.provider) }} /> {first.name} decides.{other && <> Work written by a model from its own company is decided by <i className="dot" style={{ background: hue(other.provider) }} /> {other.name}.</>}</p>}
      <h2>What always waits for you</h2>
      <ul><li>What only you can provide, such as data, measurements or personal notes</li><li>A quote, number, reference or program check that failed and could not be corrected</li><li>A program made for your own hardware, because it leaves the sandbox</li><li>A file that you edited outside Trellis</li><li>Any decision the AI explicitly escalates to you, with its reason</li></ul>
    </div></div>
    <div className="ft"><p className="g">{on ? `Past AI decisions in ${p.name} stay recorded. Switching back pauses at every future approval.` : `Applies only to ${p.name}, and to drafts made from now on. You can switch at any time.`}</p>{(on || p.keys) && <button className="b" onClick={() => void act(() => app.pilot(false))}>Switch to Manual approval</button>}{!on && <button className="b" onClick={() => void act(() => app.pilot(true)).then((ok) => ok && onClose())}>Switch to AI approval</button>}{!p.keys && <button className="b k" onClick={() => void act(() => app.pilot('keys'))}>Switch to Key decisions</button>}</div></main>;
}
