// What was tried before, and what stays open although a step is done. Nothing that did not pass disappears.
import { dates } from '../shared/words.ts';
import { useEffect, useState } from 'react';
import { counted, lacking, notices, tally } from '../shared/plan.ts';
import { changes, diff } from '../shared/diff.ts';
import type { Attempt, ProjectView, Try } from '../shared/types.ts';
import { hue } from '../shared/who.ts';
import { app, plain } from './bridge.ts';

const WHY: Record<Try['why'], string> = { corrected: 'It did not pass, so it was corrected', 'set-aside': 'You set it aside', replaced: 'It was done again', failed: 'It could not be finished', stopped: 'It was stopped' };
const when = (t: string) => new Date(t).toLocaleString(dates(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** An earlier try beside what took its place. */
function Compare({ id, which }: { id: string; which: number }) {
  const [x, setX] = useState<{ before: string; after: string | null; by: string } | string | null>(null);
  useEffect(() => { let live = true; app.tried(id, which).then((r) => live && setX(r), (e) => live && setX(plain(e))); return () => { live = false; }; }, [id, which]);
  if (!x) return null; if (typeof x === 'string') return <p className="err">{x}</p>;
  if (x.after === null) return <><p className="g">Nothing has taken its place yet. This is what it said:</p><pre>{x.before}</pre></>;
  const lines = changes(diff(x.before, x.after)), same = lines.every((l) => !l);
  return <><p className="g">{same ? `It is the same text as ${x.by}.` : `Compared with ${x.by}. Lines that were taken out are crossed out, and new ones are underlined.`}</p>{!same && <div className="diff">{lines.map((l, i) => (!l ? <p key={i} className="gap">…</p> : l.is === 'gone' ? <del key={i}>{l.text || ' '}</del> : l.is === 'new' ? <ins key={i}>{l.text || ' '}</ins> : <p key={i}>{l.text || ' '}</p>))}</div>}</>;
}
export function Tries({ id, all }: { id: string; all: Try[] }) {
  const [open, setOpen] = useState<number | null>(null); if (!all.length) return null;
  return <section className="tries"><h2>Earlier tries</h2>{all.map((t, i) => ({ t, i })).toReversed().map(({ t, i }) => <div key={i} className="try"><div className="row"><p><b>Try {i + 1}, by {t.model}</b> <span className="g">{when(t.at)}, for version {t.to}</span><br />{WHY[t.why]}{t.said ? `: ${t.said}` : '.'} <span className="g">{tally(t.results)}</span></p>{t.sha && <button className="b sm" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>{open === i ? 'Close' : 'Compare'}</button>}</div>
    {t.results.some((r) => !r.pass) && <ul>{t.results.filter((r) => !r.pass).map((r) => <li key={r.check}><b>{r.check}:</b> {r.reason}</li>)}</ul>}{open === i && <Compare id={id} which={i} />}</div>)}</section>;
}

/** What each model gave in a brainstorm, while some ideas are still missing. */
export function Replies({ a }: { a: Attempt }) {
  const { there, asked } = lacking(a), over = a.state === 'failed' || a.state === 'stopped';
  return <section className="replies"><h2>{there} of {asked} ideas are here</h2><ul>{a.replies!.map((r) => <li key={r.choice.model}><i className="dot" style={{ background: hue(r.choice.provider) }} /><b>{r.choice.name}</b><span>{r.ideas.length} of {r.asked}</span><span className="g">{r.ideas.length >= r.asked ? 'Saved' : r.problem ?? (over ? 'It had not answered yet.' : 'Thinking')}</span></li>)}</ul></section>;
}

/** Everything that was accepted although it did not pass, or that nobody could verify, in the versions that count now. */
export function Notices({ view, onOpen, onClose }: { view: ProjectView; onOpen: (id: string, tab: 'checks') => void; onClose: () => void }) {
  const all = notices(view.project);
  return <main className="sheet"><div className="edge" /><div className="dh plain"><div className="r"><div><h1>What stays open</h1><p className="g">{all.length ? `${counted(all)} in the approved versions` : 'Nothing. Every check of the approved versions passed.'}</p></div><button className="ib" aria-label="Close" onClick={onClose}>×</button></div></div>
    <div className="scr"><div className="bd"><table className="open"><thead><tr><th>Step</th><th>What</th><th>Why it was accepted</th><th /></tr></thead><tbody>{all.map((x, i) => <tr key={i}><td><b>{x.name}</b><br /><small className="g">Version {x.n}, {when(x.at)}</small></td><td><b className={x.kind === 'exception' ? 'err' : 'warn'}>{x.kind === 'exception' ? 'Exception' : 'Warning'}</b><br />{x.says}</td><td>{x.by && <><b>{x.by} claims:</b> </>}{x.why ?? <span className="g">{x.kind === 'exception' ? 'No reason was given.' : 'You were not asked. A warning does not stop a step that you approve.'}</span>}</td><td><button className="b sm" onClick={() => onOpen(x.step, 'checks')}>See the checks</button></td></tr>)}</tbody></table></div></div></main>;
}
