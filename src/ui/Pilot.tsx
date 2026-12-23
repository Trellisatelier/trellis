// Letting an AI make every decision: what that means, who decides, and everything that was decided with the reason it claims.
import { dates } from '../shared/words.ts';
import { maker } from '../shared/who.ts';
import type { Choice, Decision, ProjectView } from '../shared/types.ts';
import { app } from './bridge.ts';
import { hue } from '../shared/who.ts';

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
  return <main className="sheet"><div className="edge" /><div className="dh plain"><div className="r"><div><h1>Let AI decide</h1><p className="g">{on ? 'It is on. An AI makes every decision in this project.' : 'It is off. You make every decision in this project.'}</p></div><button className="ib" aria-label="Close" onClick={onClose}>×</button></div></div>
    <div className="scr"><div className="bd pilot">
      {all.length > 0 && <><h2>What was decided for you</h2><table className="open"><thead><tr><th>About</th><th>Decision</th><th>The reason it claims</th><th /></tr></thead><tbody>{all.toReversed().map((d) => <tr key={d.at + d.on}><td><b>{d.name}</b><br /><small className="g">{when(d.at)}</small></td><td><b className={d.do === 'exception' ? 'err' : d.do === 'left' ? 'warn' : undefined}>{did(d)}</b>{d.what && ['change', 'gave', 'again'].includes(d.do) && <><br />{d.what}</>}<br /><small className="g"><i className="dot" style={{ background: hue(d.provider) }} /> {d.by}</small></td><td>{d.why}</td><td>{d.step && p.steps.some((s) => s.id === d.step) && <button className="b sm" onClick={() => onOpen(d.step!)}>Open</button>}</td></tr>)}</tbody></table><h2>How it works</h2></>}
      <p>Trellis stops at every draft, every choice and every list of sources, so that you decide. If you let an AI decide, the work goes on without you, from the plan to the last step. For each decision the AI has to say why.</p>
      <p className="why"><b>A reason is a claim, not a proof.</b> The AI has only read the work, and it can be wrong. What it decides is shown under its name, never as approved by you.</p>
      {first && <p><i className="dot" style={{ background: hue(first.provider) }} /> {first.name} decides.{other && <> What a model of its own company wrote is decided by <i className="dot" style={{ background: hue(other.provider) }} /> {other.name}.</>}</p>}
      <h2>What still waits for you</h2>
      <ul><li>What only you can have, such as data, measurements or what somebody said</li><li>A quote, a number, a reference or a program that a check found to be wrong and its author could not correct</li><li>A program made for other hardware, because it leaves the closed box</li><li>A file that you changed yourself</li><li>A decision that the AI leaves to you, with its reason</li></ul>
    </div></div>
    <div className="ft"><p className="g">{on ? 'What was decided stays. From then on, the work stops wherever you decide.' : 'You can take the decisions back at any time.'}</p>{on ? <button className="b" onClick={() => void act(() => app.pilot(false))}>I decide again</button> : <button className="b k" onClick={() => void act(() => app.pilot(true)).then((ok) => ok && onClose())}>Let AI decide, and start</button>}</div></main>;
}
