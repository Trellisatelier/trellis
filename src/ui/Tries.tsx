// What was tried before, what stays open although a step is done, and the project activity log.
import { dates, said } from '../shared/words.ts';
import { useEffect, useState } from 'react';
import { acceptedExceptions, flagBreakdown, lacking, notices, REVIEW_VERDICTS, reviewSummary, reviewVerdict, warningStepsText } from '../shared/plan.ts';
import { changes, diff } from '../shared/diff.ts';
import type { Attempt, FlagCounts, Given, ProjectView, Step, Try } from '../shared/types.ts';
import { hue } from '../shared/who.ts';
import { app, list, plain } from './bridge.ts';
import { pastTense } from './status.ts';

const WHY: Record<Try['why'], string> = { corrected: 'It did not pass, so it was corrected', 'set-aside': 'You set it aside', replaced: 'It was done again', failed: 'It could not be finished', stopped: 'It was stopped' };
const when = (t: string) => new Date(t).toLocaleString(dates(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** Shows which input versions were available to the writer and which files reached the reviewer. */
export function ReviewContext({ steps, step, from, given }: { steps: Step[]; step: Step; from?: Record<string, number> | undefined; given?: Given | undefined }) {
  const stepName = (id: string) => steps.find((x) => x.id === id)?.name ?? id;
  const writerInputs = from ? Object.entries(from).map(([id, n]) => `${stepName(id)} (v${n})`) : [];
  const expectedFiles = steps.filter((x) => from ? !!from[x.id] : step.needs.includes(x.id) || !!step.feedback?.[x.id]).map((x) => ({ name: x.name, file: x.file.split('/').at(-1)! }));
  const reviewerFiles = given?.files ?? [];
  const notListed = given ? expectedFiles.filter((e) => !reviewerFiles.some((f) => f === e.file || f.endsWith(`/${e.file}`))) : [];
  if (!writerInputs.length && !given) return null;
  return (
    <div className="ctx">
      {writerInputs.length > 0 && <p className="g"><b>Writer inputs:</b> {list(writerInputs)}</p>}
      {given && <p className="g"><b>Reviewer ({given.name}) files:</b> {reviewerFiles.length ? list(reviewerFiles) : 'None listed'}{given.of ? ` · saw ${given.pages} of ${given.of} pages` : ''}{given.before ? ' · included previous version' : ''}</p>}
      {notListed.length > 0 && <p className="warn-note"><b>Expected inputs not listed for reviewer:</b> {list(notListed.map((x) => `${x.name} (${x.file})`))}</p>}
    </div>
  );
}

/** An earlier try beside what took its place, or the draft alone when nothing has replaced it. */
function Compare({ id, which }: { id: string; which: number }) {
  const [x, setX] = useState<{ before: string; after: string | null; by: string } | string | null>(null);
  useEffect(() => { let live = true; app.tried(id, which).then((r) => live && setX(r), (e) => live && setX(plain(e))); return () => { live = false; }; }, [id, which]);
  if (!x) return null; if (typeof x === 'string') return <p className="err">{x}</p>;
  if (x.after === null) return <><p className="g">No approved version or newer draft has taken its place yet. Draft text:</p><pre>{x.before}</pre></>;
  const lines = changes(diff(x.before, x.after)), same = lines.every((l) => !l);
  return <><p className="g">{same ? `It is the same text as ${x.by}.` : `Compared with ${x.by}. Lines that were taken out are crossed out, and new ones are underlined.`}</p>{!same && <div className="diff">{lines.map((l, i) => (!l ? <p key={i} className="gap">…</p> : l.is === 'gone' ? <del key={i}>{l.text || ' '}</del> : l.is === 'new' ? <ins key={i}>{l.text || ' '}</ins> : <p key={i}>{l.text || ' '}</p>))}</div>}</>;
}

export function Tries({ id, all, steps = [], step, hasReplacement = false, onRetryReview }: { id: string; all: Try[]; steps?: Step[]; step?: Step; hasReplacement?: boolean; onRetryReview?: ((tryIndex: number) => void) | undefined }) {
  const [open, setOpen] = useState<number | null>(null); if (!all.length) return null;
  return <section className="tries"><h2>Earlier tries</h2>{all.map((t, i) => ({ t, i })).toReversed().map(({ t, i }) => {
    const hasTarget = hasReplacement || all.slice(i + 1).some((x) => !!x.sha);
    const hasMissing = t.results.some((r) => reviewVerdict(r) === 'missing');
    const canRetry = !!t.sha && !!onRetryReview && (hasMissing || t.results.some((r) => !r.pass));
    return <div key={i} className="try"><div className="row"><p><b>Try {i + 1}, by {t.model}</b> <span className="g">{when(t.at)}, for version {t.to}</span><br />{WHY[t.why]}{t.said ? `: ${t.said}` : '.'} <span className="g">{reviewSummary(t.results)}</span></p>
      <div className="row">{canRetry && <button className="b sm" onClick={() => onRetryReview!(i)}>Retry review</button>}{t.sha && <button className="b sm" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>{open === i ? 'Close' : hasTarget ? 'Compare' : 'View draft'}</button>}</div></div>
      {step && <ReviewContext steps={steps} step={step} from={t.from} given={t.given} />}
      {t.results.some((r) => !r.pass) && <ul>{t.results.filter((r) => !r.pass).map((r) => { const v = reviewVerdict(r); return <li key={r.check}><em className={`badge ${v}`}>{said(REVIEW_VERDICTS[v])}</em> <b>{r.check}:</b> {r.reason}</li>; })}</ul>}
      {open === i && <Compare id={id} which={i} />}</div>;
  })}</section>;
}

/** What each model gave in a brainstorm, while some ideas are still missing. */
export function Replies({ a }: { a: Attempt }) {
  const { there, asked } = lacking(a), over = a.state === 'failed' || a.state === 'stopped';
  return <section className="replies"><h2>{there} of {asked} ideas are here</h2><ul>{a.replies!.map((r) => <li key={r.choice.model}><i className="dot" style={{ background: hue(r.choice.provider) }} /><b>{r.choice.name}</b><span>{r.ideas.length} of {r.asked}</span><span className="g">{r.ideas.length >= r.asked ? 'Saved' : r.problem ?? (over ? 'It had not answered yet.' : 'Thinking')}</span></li>)}</ul></section>;
}

export type NoticeOpen = { tab?: 'doc' | 'checks'; how?: 'pages' | 'why' | 'text'; jumpToFlag?: boolean; fromNotices?: boolean };

/** Open warnings (with unit breakdown and one-click jump to flagged text) separated from approved exceptions. */
export function Notices({ view, onOpen, onClose }: { view: ProjectView; onOpen: (id: string, opts: NoticeOpen) => void; onClose: () => void }) {
  const openWarnings = notices(view.project, view.flags).filter((x) => x.kind === 'warning');
  const exceptions = acceptedExceptions(view.project);
  const totals: FlagCounts = openWarnings.reduce((acc, x) => ({
    sentences: acc.sentences + (x.flags?.sentences ?? 0),
    numbers: acc.numbers + (x.flags?.numbers ?? 0),
    quotes: acc.quotes + (x.flags?.quotes ?? 0),
    total: acc.total + (x.flags?.total ?? 0),
  }), { sentences: 0, numbers: 0, quotes: 0, total: 0 });
  const unitText = flagBreakdown(totals);
  const summaryParts = [
    openWarnings.length ? `${warningStepsText(openWarnings.length)}${unitText ? ` (${unitText})` : ''}` : 'No steps with warnings',
    exceptions.length ? `${exceptions.length} approved ${exceptions.length === 1 ? 'exception' : 'exceptions'}` : '',
  ].filter(Boolean).join(' · ');

  return <main className="sheet"><div className="edge" /><div className="dh plain"><div className="r"><div><h1>Warnings & exceptions</h1><p className="g">{summaryParts}</p></div><button className="ib" aria-label="Close" onClick={onClose}>×</button></div></div>
    <div className="scr"><div className="bd">
      <section className="kind">
        <h2>Steps with warnings{openWarnings.length ? ` (${openWarnings.length} affected ${openWarnings.length === 1 ? 'step' : 'steps'})` : ''}</h2>
        {!openWarnings.length ? <p className="g">No steps have open warnings in their approved versions.</p> : <table className="open"><thead><tr><th>Step</th><th>Flagged items</th><th>Details</th><th /></tr></thead><tbody>{openWarnings.map((x, i) => <tr key={i}><td><b>{x.name}</b><br /><small className="g">Version {x.n}, {when(x.at)}</small></td><td><b className="warn">Warning</b><br />{x.says}</td><td className="g">{x.hasFlags ? 'Highlighted in Evidence view.' : 'Partial verification in Checks.'}</td><td>{x.hasFlags ? <button className="b sm k" onClick={() => onOpen(x.step, { tab: 'doc', how: 'why', jumpToFlag: true, fromNotices: true })}>View flagged text</button> : <button className="b sm" onClick={() => onOpen(x.step, { tab: 'checks', fromNotices: true })}>See the checks</button>}</td></tr>)}</tbody></table>}
      </section>
      <section className="kind">
        <h2>Approved exceptions{exceptions.length ? ` (${exceptions.length})` : ''}</h2>
        {!exceptions.length ? <p className="g">No failed checks were accepted with an override.</p> : <table className="open"><thead><tr><th>Step</th><th>Failed check</th><th>Approved by & reason</th><th /></tr></thead><tbody>{exceptions.map((x, i) => <tr key={i}><td><b>{x.name}</b><br /><small className="g">Version {x.n}, {when(x.at)}</small></td><td><b className="err">Exception</b><br />{x.says}</td><td><b>{x.byYou ? 'Approved by you:' : `${x.by} claims:`}</b> {x.why}</td><td><button className="b sm" onClick={() => onOpen(x.step, { tab: 'checks', fromNotices: true })}>See the checks</button></td></tr>)}</tbody></table>}
      </section>
    </div></div></main>;
}

/** Full dated activity log for the project (UI-11). */
export function ActivityLog({ view, onClose }: { view: ProjectView; onClose: () => void }) {
  const events = view.project.events.toReversed();
  const busy = Object.values(view.project.attempts).some((a) => a.state === 'working' || a.state === 'checking');
  return <main className="sheet"><div className="edge" /><div className="dh plain"><div className="r"><div><h1>Activity log</h1><p className="g">{events.length} {events.length === 1 ? 'event' : 'events'} recorded in {view.project.name}</p></div><button className="ib" aria-label="Close" onClick={onClose}>×</button></div></div>
    <div className="scr"><div className="bd">
      {!events.length ? <p className="g">No activity recorded yet.</p> : <table className="open"><thead><tr><th>When</th><th>Event</th></tr></thead><tbody>{events.map((e, i) => <tr key={e.at + i}><td className="g" style={{ whiteSpace: 'nowrap' }}>{when(e.at)}</td><td><i className="dot" style={{ background: hue(e.who) }} /> {pastTense(said(e.what), busy && i === 0)}</td></tr>)}</tbody></table>}
    </div></div></main>;
}
