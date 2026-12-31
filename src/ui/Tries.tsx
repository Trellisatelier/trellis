// What was tried before, what stays open although a step is done, and the project activity log.
import { dates, said } from '../shared/words.ts';
import { useEffect, useState } from 'react';
import { acceptedExceptions, flagBreakdown, partialIdeas, modelsOf, sameModel, lacking, notices, REVIEW_VERDICTS, reviewSummary, reviewVerdict, warningStepsText } from '../shared/plan.ts';
import { textChanges } from '../shared/rounds.ts';
import { changes, diff, possibleReturns, revisionPoints } from '../shared/diff.ts';
import type { Attempt, FlagCounts, Given, ProjectView, RevisionDecision, RevisionItem, Step, Try } from '../shared/types.ts';
import { hue } from '../shared/who.ts';
import { app, list, plain } from './bridge.ts';
import { usageSummary } from '../shared/usage.ts';
import { activityText } from './status.ts';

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
      {given && <p className="g"><b>Reviewer ({given.name}) files:</b> {reviewerFiles.length ? list(reviewerFiles) : 'None listed'}{given.pages ? ` · saw ${given.pages} of ${given.of} pages` : ''}{given.before ? ' · included previous version' : ''}</p>}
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

export function RevisionReview({ a, changed, text, tries, version }: { /** The inputs that an update follows. */ changed?: string[] | undefined; a: Attempt; text: string; tries: Try[]; version: number }) {
  const request = a.revised || a.items?.length ? a.target?.comment ?? a.wishes?.at(-1) ?? '' : '';
  const index = changed ? -1 : tries.findLastIndex((t) => t.why === 'replaced' && t.said === a.wishes?.at(-1) && !!t.sha);
  const [before, setBefore] = useState<string>(), [error, setError] = useState('');
  const items = a.items ?? revisionPoints(request).map((text) => ({ text, decision: 'open' as const }));
  const mark = (i: number, decision: RevisionDecision) =>
    app.markRevision(a.step, a.id, i, decision).catch((e) => setError(plain(e)));
  useEffect(() => {
    if (!request && !changed) return;
    let live = true;
    const previous = index >= 0 ? app.tried(a.step, index).then((r) => r.before) : app.read(a.step, version);
    previous.then((t) => live && setBefore(t), (e) => live && setError(plain(e)));
    return () => { live = false; };
  }, [index, a.step, version, request, !!changed]);
  const returns = request && before === undefined ? [] : possibleReturns([request, ...(a.carry ?? [])], text, before);
  const { lines, cut } = textChanges(before ?? text, text);
  const shown = <>
      {error || (before === undefined ? 'Loading changes…' : before === text ? 'No text changed.' : '')}
      {lines.map((l, i) => !l ? <p key={i}>…</p> : l.is === 'new' ? <ins key={i}>{l.text}</ins> : l.is === 'gone' ? <del key={i}>{l.text}</del> : <p key={i}>{l.text}</p>)}
      {cut && <p>Only part of the changes are shown.</p>}
  </>;
  return <section className="why revision-review">
    {returns.length > 0 && <details open><summary className="warn">Possible return of a removed claim · {returns.length} matches</summary>{returns.map((l, i) => <p key={i}>{l}</p>)}</details>}
    {a.carry?.map((c) => <p key={c}><b>Decision for later writers</b> {c}</p>)}
    {!!items.length && <details open><summary>Review requested changes · {items.filter((x) => x.decision === 'addressed').length} of {items.length} confirmed</summary>
      <div className="revision-pair"><div>{items.map(({ text, decision }, i) => <div className="revision-point" key={i}>
        <label><input type="checkbox" checked={decision === 'addressed'} onChange={(e) => void mark(i, e.target.checked ? 'addressed' : 'open')} /> {text}</label>
        <select aria-label={text} value={decision} onChange={(e) => void mark(i, e.target.value as RevisionDecision)}>
          <option value="open">Open</option><option value="addressed">Addressed</option><option value="deferred">Deferred</option><option value="rejected">Rejected</option>
        </select>
      </div>)}</div><div className="diff">
      {shown}
      </div></div></details>}
    {changed && !items.length && <details open><summary>Updated because {list(changed)} changed. See what is different</summary><div className="diff">{shown}</div></details>}
  </section>;
}

export function Decisions({ items }: { items: RevisionItem[] }) {
  return <details><summary>Review requested changes · {items.length}</summary>
    {items.map((item, i) => <p key={i}><b>{said(item.decision[0]!.toUpperCase() + item.decision.slice(1))}</b> · {item.text}</p>)}</details>;
}

export function Tries({ id, all, steps = [], step, hasReplacement = false, onRetryReview }: { id: string; all: Try[]; steps?: Step[]; step?: Step; hasReplacement?: boolean; onRetryReview?: ((tryIndex: number) => void) | undefined }) {
  const [open, setOpen] = useState<number | null>(null); if (!all.length) return null;
  return <section className="tries"><h2>Earlier tries</h2>{all.map((t, i) => ({ t, i })).toReversed().map(({ t, i }) => {
    const hasTarget = hasReplacement || all.slice(i + 1).some((x) => !!x.sha);
    const hasMissing = t.results.some((r) => reviewVerdict(r) === 'missing');
    const canRetry = !step?.reviews && !!t.sha && !!onRetryReview && (hasMissing || t.results.some((r) => !r.pass));
    return <div key={i} className="try"><div className="row"><p><b>Try {i + 1}, by {t.model}</b> <span className="g">{when(t.at)}, for version {t.to}</span><br />{WHY[t.why]}{t.said ? `: ${t.said}` : '.'} <span className="g">{reviewSummary(t.results)}</span></p>
      <div className="row">{canRetry && <button className="b sm" onClick={() => onRetryReview!(i)}>Retry review</button>}{t.sha && <button className="b sm" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>{open === i ? 'Close' : hasTarget ? 'Compare' : 'View draft'}</button>}</div></div>
      {t.items && <Decisions items={t.items} />}
      <SavedResponses a={t} />
      {step && <ReviewContext steps={steps} step={step} from={t.from} given={t.given} />}
      {t.results.some((r) => !r.pass) && <ul>{t.results.filter((r) => !r.pass).map((r) => { const v = reviewVerdict(r); return <li key={r.check}><em className={`badge ${v}`}>{said(REVIEW_VERDICTS[v])}</em> <b>{r.check}:</b> {r.reason}</li>; })}</ul>}
      {open === i && <Compare id={id} which={i} />}</div>;
  })}</section>;
}

export function SavedResponses({ a, current, retry }: { retry?: (index: number) => void; a: Pick<Attempt, 'replies' | 'panel'>; current?: string }) {
  return <>{a.replies?.map((r, i) => r.ideas.length > 0 && <details key={i}><summary>{r.choice.name} · {r.ideas.length} saved ideas</summary>
    {r.ideas.map((idea, j) => <article key={j}><h3>{idea.name}</h3>{idea.by && <small>{idea.by}</small>}<p>{idea.what}</p><p>{idea.good}</p><p>Risk — {idea.risk}</p></article>)}</details>)}
    {a.panel?.map((r, i) => <details key={i}><summary>{r.choice.name} · {current && current !== r.attempt ? 'Reused review' : 'Saved review'}</summary>
      {r.inputs && <p className="g">Text sent · {r.inputs.map((x) => <span title={x.sha} key={x.file}>{x.file} v{x.version} ({x.bytes} bytes) </span>)}</p>}
      {r.issue && <p className="warn-note">{r.issue}</p>}
      {retry && <button className="b sm" onClick={() => retry(i)}>Retry this reviewer</button>}
      <p style={{ whiteSpace: 'pre-wrap' }}>{r.report}</p></details>)}</>;
}

export function Replies({ a, step, reusable, pending }: { pending?: boolean; a: Attempt; step: Step; reusable: string[] }) {
  const [failure, fail] = useState('');
  const { there, asked } = lacking(a), over = ['failed', 'stopped', 'ready'].includes(a.state);
  const models = modelsOf(step), previous = over && a.state !== 'ready', panel = !!step.reviews;
  const reuse = models.filter((c) => reusable.includes(c.provider + '/' + c.model) && (panel || a.replies?.some((r) => (r.assigned ?? r.choice).provider === c.provider && (r.assigned ?? r.choice).model === c.model && r.ideas.length >= r.asked)));
  const fresh = models.filter((c) => !reuse.includes(c));
  return <section className="replies">
    <h2>{previous && 'Previous run · '}{panel ? (a.panel?.length ?? 0) + ' of ' + modelsOf(a).length + ' reviews saved' : there + ' of ' + asked + ' ideas are here'}</h2>
    {!over && <p>Stopping keeps completed responses. Retry reuses them with unchanged inputs, instructions and model settings.</p>}
    {previous || (over && reuse.length > 0) ? <p>{pending ? 'On retry' : 'Current plan'} · {models.length} models. {reuse.length > 0 && <>Reuse {list(reuse.map((c) => (a.panel ?? a.replies)?.find((r) => sameModel(r.assigned ?? r.choice, c))?.choice.name ?? c.name))}. </>}{fresh.length > 0 && <>Ask {list(fresh.map((c) => c.name))} for {panel ? 'reviews' : 'missing ideas'}. </>}{!panel && 'Voting runs again.'}</p> :
      panel && <p>Included in this panel · {list((a.panel ?? []).map((r) => r.choice.name)) || 'Waiting for responses'}</p>}
    {partialIdeas(step, a, reusable)?.canVote && <p>Go on uses only the responding models for voting.</p>}
    {a.panel?.some((r) => r.issue) && <p className="warn-note">{list(a.panel.filter((r) => r.issue).map((r) => r.choice.name))} · Incomplete input reported</p>}
    {failure && <p className="err">{failure}</p>}
    <SavedResponses a={a} current={a.id} retry={panel && a.state === 'ready' && a.panel?.length === models.length
      ? (i) => void app.retryPanelist(a.step, a.id, i).catch((e) => fail(plain(e))) : undefined} />
  </section>;
}

export type NoticeOpen = { tab?: 'doc' | 'checks'; how?: 'pages' | 'why' | 'text'; jumpToFlag?: boolean; fromNotices?: boolean };

/** Open warnings (with unit breakdown and one-click jump to flagged text) separated from approved exceptions. */
export function Notices({ view, onOpen, onClose }: { view: ProjectView; onOpen: (id: string, opts: NoticeOpen) => void; onClose: () => void }) {
  const openWarnings = notices(view.project, view.flags).filter((x) => x.kind === 'warning');
  const submission = view.submission && view.states[view.submission.step] === 'accepted' ? view.submission : undefined;
  // Put the final documents ahead of intermediate work without dropping any history.
  const priority = (id: string) => {
    const name = view.project.steps.find((s) => s.id === id)?.name ?? '';
    return /^(?:proposal|summary|budget justification|submission checklist)(?: \d+)?$/i.test(name) ? 0 : 1;
  };
  if (submission) openWarnings.sort((a, b) => priority(a.step) - priority(b.step));
  const related = view.project.steps.filter((s) => s.id !== submission?.step && view.reviewNotes?.[s.id]?.length && view.states[s.id] === 'accepted' && !priority(s.id));
  const exceptions = acceptedExceptions(view.project);
  const totals: FlagCounts = openWarnings.reduce<FlagCounts>((acc, x) => ({
    sentences: acc.sentences + (x.flags?.sentences ?? 0),
    numbers: acc.numbers + (x.flags?.numbers ?? 0),
    quotes: acc.quotes + (x.flags?.quotes ?? 0),
    total: acc.total + (x.flags?.total ?? 0),
    ...(acc.conflicts || x.flags?.conflicts ? { conflicts: (acc.conflicts ?? 0) + (x.flags?.conflicts ?? 0) } : {}),
    ...(acc.assumptions || x.flags?.assumptions ? { assumptions: (acc.assumptions ?? 0) + (x.flags?.assumptions ?? 0) } : {}),
  }), { sentences: 0, numbers: 0, quotes: 0, total: 0 });
  const unitText = said(flagBreakdown(totals));
  const summaryParts = [
    openWarnings.length ? `${warningStepsText(openWarnings.length)}${unitText ? ` (${unitText})` : ''}` : 'No steps with warnings',
    exceptions.length ? `${exceptions.length} approved ${exceptions.length === 1 ? 'exception' : 'exceptions'}` : '',
  ].filter(Boolean).join(' · ');

  return <main className="sheet"><div className="edge" /><div className="dh plain"><div className="r"><div><h1>Warnings & exceptions</h1><p className="g">{summaryParts}</p></div><button className="ib" aria-label="Close" onClick={onClose}>×</button></div></div>
    <div className="scr"><div className="bd">
      {submission && <section className="kind submission-review">
        <h2>{submission.blocked ? 'Submission blocked' : 'Applicant review'}</h2>
        <p><button className="lk" onClick={() => onOpen(submission.step, { tab: 'doc', fromNotices: true })}>Review checklist</button> · Version {submission.version}</p>
        {submission.blockers.length > 0 && <details>
          <summary>Blockers listed in the checklist ({submission.blockers.length})</summary>
          <ol>{submission.blockers.map(({ issue, owner, evidence }, i) => <li key={i}>
            <b>{issue}</b>{owner && <span className="g"> · {owner}</span>}
            {evidence && <div>{evidence}</div>}
          </li>)}</ol>
        </details>}
        {related.map((s) => <details key={s.id}>
          <summary>{s.name}</summary>
          {view.reviewNotes![s.id]!.map((note) => <p key={note}>{said(note)}</p>)}
          <button className="lk" onClick={() => onOpen(s.id, { tab: 'checks', fromNotices: true })}>See the checks</button>
        </details>)}
        <p className="g">Warning counts include earlier steps. The same value can appear in several steps.</p>
      </section>}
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
  const events = view.project.events.toReversed(), usage = usageSummary(events);
  return <main className="sheet"><div className="edge" /><div className="dh plain"><div className="r"><div><h1>Activity log</h1><p className="g">{events.length} {events.length === 1 ? 'event' : 'events'} recorded in {view.project.name}</p></div><button className="ib" aria-label="Close" onClick={onClose}>×</button></div></div>
    <div className="scr"><div className="bd">
      {usage.calls > 0 && <section className="kind">
        <h2>Step usage</h2>
        <p>Model calls · {usage.calls} · Automatic retry rounds · {usage.retries}</p>
        <table className="open"><thead><tr><th>Model</th><th>Calls</th><th>Model time</th><th>Reported tokens</th></tr></thead>
          <tbody>{[...usage.totals].map(([model, row]) => <tr key={model}><td>{model}</td><td>{row.calls}</td>
            <td>{row.timed ? (row.elapsedMs / 1000).toFixed(1) + ' s' : '—'}</td>
            <td>{row.reported ? row.tokens.toLocaleString(dates()) : '—'} {row.reported < row.calls && <small>({row.reported}/{row.calls})</small>}</td>
          </tr>)}</tbody></table>
        <p className="g">Step calls only. Time sums completed calls, including parallel work. Fractions show how many calls reported tokens. Provider charges may differ.</p>
      </section>}
      {!events.length ? <p className="g">No activity recorded yet.</p> : <table className="open"><thead><tr><th>When</th><th>Event</th></tr></thead><tbody>{events.map((e, i) => <tr key={e.at + i}><td className="g" style={{ whiteSpace: 'nowrap' }}>{when(e.at)}</td><td><i className="dot" style={{ background: hue(e.who) }} /> {said(activityText(e.what))}</td></tr>)}</tbody></table>}
    </div></div></main>;
}
