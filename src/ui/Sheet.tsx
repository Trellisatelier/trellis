import { addInputs } from './InputPicker.tsx';
import { FolderChanges } from './FolderChanges.tsx';
import { StartRound } from './StartRound.tsx';
import { Rounds, type RoundDrafts } from './Rounds.tsx';
import { dates, said } from '../shared/words.ts';
import { Fragment, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import gfm from 'remark-gfm';
import { ARITHMETIC, builtOn, draftVerdict, earlier, byProgram, draftHistory, forYou, lacking, leftToYou, partialIdeas, limitOf, long, modelsOf, PROPOSED, RAN, RECOMPUTED, REVIEW_VERDICTS, reviewSummary, reviewVerdict, settingsOf, stale, wentOn } from '../shared/plan.ts';
import { extractUrls, unfetchedUrls } from '../shared/links.ts';
import { hasTitle, parse } from '../shared/sources.ts';
import { isPdf, isPicture, isSlideDeck, isTex, isYours, origin, type AgentInfo, type StepSettings, type Change, type Decider, type ExportSummary, type FlagCounts, type Given, type ProjectView, type Result, type RevisionTarget, type Step } from '../shared/types.ts';
import { resolveTargetSpan, type DocKind } from '../shared/revision.ts';
import { checkDisplayTitle, checkScopeNote, stepOverflowActions } from './review.ts';
import { DeckEditor } from './DeckEditor.tsx';
import { app, away as device, list, plain } from './bridge.ts';
import { again, outcome } from './Editor.tsx';
import { Sources } from './Sources.tsx';
import { readStages } from '../shared/code.ts';
import { Blank, Bring, Coding, Contents, Findings, kindOf, PAGES, partsOf, Plan, Review, Slides, useMade, Written } from './Pages.tsx';
import { readChoice } from '../shared/choice.ts';
import { Choice, Rulings } from './Choice.tsx';
import { MISSING } from '../shared/templates.ts';
import { Evidence, type MarkResult } from './Evidence.tsx';
import { ZoomButtons } from './GraphZoom.tsx';
import { Menu, type Entry } from './Menu.tsx';
import { ios } from './ios.ts';
import { SavedResponses, Decisions, RevisionReview, Replies, ReviewContext, Tries } from './Tries.tsx';
import { Icon, TextBox, Workers } from './fields.tsx';
import { active, KEPT, nowDoing, quiet, SEARCHED, timeOf, traffic, troubles } from './status.ts';
import { cells } from './table.ts';
import { colorOf, WORDS } from './Weave.tsx';
import { hue, judgeOf } from '../shared/who.ts';

/** Text an AI wrote. It is formatted, but it can load nothing and lead nowhere. */
export const Words = ({ text, figures }: { text: string; /** Pictures the app itself made, by name. Nothing else is shown. */ figures?: Record<string, string> }) => <div className="doc"><Markdown remarkPlugins={[gfm]} disallowedElements={figures ? [] : ['img']} components={{ a: ({ children }) => <u>{children}</u>, img: ({ src, alt }) => { const url = figures?.[decodeURIComponent(String(src).split('/').at(-1)!)]; return url ? <span className="fig"><img src={url} alt={alt} /><small>{alt}</small></span> : null; } }}>{text}</Markdown></div>;
/** The report about a program, with its figures. */
function Report({ id, which, sha, children }: { id: string; which: number | 'draft'; sha: string; children: (figures: Record<string, string>) => React.ReactNode }) { return children(useMade(id, which, sha).figures); }
const LONG = 200;
const PaperPdf = lazy(() => import('./PaperPdf.tsx'));
/** A data file as a table. The file itself is never changed. */
function Table({ file, text }: { file: string; text: string }) {
  const [head, ...rows] = cells(text, /\.tsv$/i.test(file) ? '\t' : ',', LONG + 1); if (!head) return <pre>{text}</pre>;
  const num = (c = '') => /^[-+]?[\d.,]+%?$/.test(c), side = head.map((_, i) => (rows.some((r) => num(r[i])) && rows.every((r) => !r[i] || num(r[i])) ? 'n' : undefined));
  return <><div className="data"><table><thead><tr>{head.map((c, i) => <th key={i} className={side[i]}>{c}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{head.map((_, j) => <td key={j} className={side[j]}>{r[j]}</td>)}</tr>)}</tbody></table></div>{rows.length === LONG && <p className="g">These are the first {LONG} rows.</p>}</>;
}
const Doc = ({ file, text }: { file: string; text: string }) => /\.(md|txt)$/i.test(file) ? <Words text={text} /> : /\.(csv|tsv)$/i.test(file) ? <Table file={file} text={text} /> : <pre>{text}</pre>;
/** Keep Chromium in fit-width mode. Resizing the live viewer lets it render
 * sharp text at the new scale without reloading the PDF or losing the page. */
function PdfViewport({ percent, children }: { percent: number; children: React.ReactNode }) {
  // Center small enlargements, then keep the start of each line visible.
  // Once the reader pans, follow their horizontal position on further changes.
  const box = useRef<HTMLDivElement>(null), position = useRef<number | null>(null);
  const initialLeft = (el: HTMLDivElement) => Math.min((el.scrollWidth - el.clientWidth) / 2, el.scrollWidth * 0.05);
  useLayoutEffect(() => {
    const el = box.current!;
    const overflow = el.scrollWidth - el.clientWidth;
    el.scrollLeft = position.current === null ? initialLeft(el) : position.current * overflow;
  }, [percent]);
  return <div className="pdf-viewport" ref={box} dir="ltr" onScroll={({ currentTarget: el }) => {
    const overflow = el.scrollWidth - el.clientWidth;
    position.current = overflow > 0 && Math.abs(el.scrollLeft - initialLeft(el)) > 1 ? el.scrollLeft / overflow : null;
  }}><div style={{ width: percent + '%' }}>{children}</div></div>;
}

/** The pages themselves, in the viewer that is part of the app. Links in them lead nowhere. */
function Pages({ id, which, sha, name, picture, page, zoom, change, jump }: { zoom?: number; change?: (n: number) => void; jump?: number; id: string; which: number | 'draft'; sha: string; name: string; picture: boolean; /** Only this one, as large as it fits. */ page?: number }) {
  const [preview, setPreview] = useState<{ url: string; file: Blob }>();
  const [failed, setFailed] = useState(false);
  const fallback = useCallback(() => setFailed(true), []);
  useEffect(() => {
    let made = '', live = true;
    setPreview(undefined);
    setFailed(false);
    void app.pages(id, which).then((d) => {
      if (!d || !live) return;
      const file = new Blob([d as Uint8Array<ArrayBuffer>], picture ? {} : { type: 'application/pdf' });
      made = URL.createObjectURL(file);
      setPreview({ url: made, file });
    }, () => {});
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [id, which, sha, picture]);
  if (!preview) return null;
  const { url, file } = preview;
  const open = ios && <button className="b sm" onClick={() => void ios?.preview(file, picture)}>{picture ? 'Open and share image' : 'Open and share PDF'}</button>;
  if (picture) return <>{open}<div className="photo"><img src={url} alt={name} /></div></>;
  const view = zoom === undefined && page ? 'Fit' : 'FitH';
  const frame = <iframe key={jump ?? page} className="pages" title={`Pages of ${name}`} src={`${url}#toolbar=0&navpanes=0&view=${view}${page ? '&page=' + page : ''}`} />;
  const external = !ios && device && <p className="why">If you see only the first page here, <a className="lk" href={url} target="_blank" rel="noopener">open the whole document</a>.</p>;
  if (zoom === undefined || !change) return <>{open}{external}{frame}</>;
  const selectable = jump !== undefined && !failed;
  return <div className="pdf-reader">
    <div className="pdf-tools">
      <div className="zoom-controls pdf-zoom" role="group" aria-label="PDF zoom" dir="ltr">
        <ZoomButtons percent={zoom} change={change} />
      </div>
      {open}
    </div>
    {selectable ? <Suspense fallback={null}><PaperPdf key={url} file={file} name={name} percent={zoom} change={change} page={page} jump={jump} onFailure={fallback} /></Suspense> : <>
      {failed && <p className="why">Select a passage in Evidence to revise it.</p>}
      {external}
      <PdfViewport percent={zoom}>{frame}</PdfViewport>
    </>}
  </div>;
}
/** Three different things, never mixed: what a program compared, what a model judged, and what you decided. */
const Checks = ({ results, steps, step, from, given, you, mine, decided, flags, onRetryReview, onFix, onShowEvidence }: { results: Result[]; steps: Step[]; step: Step; from?: Record<string, number> | undefined; decided?: Decider | undefined; given?: Given | undefined; flags?: FlagCounts | undefined; you: string; /** What no agent judged, so it is for you. */ mine: string[]; onRetryReview?: (() => void) | undefined; onFix?: ((r: Result) => void) | undefined; onShowEvidence?: (() => void) | undefined }) => {
  const programs = results.filter((r) => r.by === 'program'), judged = results.filter((r) => r.by !== 'program');
  const comparison = programs.find((r) => r.check === RECOMPUTED);
  const hasMissing = judged.some((r) => reviewVerdict(r) === 'missing');
  return <>
    <ReviewContext steps={steps} step={step} from={from} given={given} />
    {step.runs && <p className="why"><b>Independent calculation</b> · {comparison ? REVIEW_VERDICTS[reviewVerdict(comparison)] : 'No second program was run.'} {comparison && reviewVerdict(comparison) === 'passed' && 'Agreement checks the reported values. Review the method and input data separately.'}</p>}
    {hasMissing && onRetryReview && <div className="why status-banner"><div><b>Some checks could not verify required inputs.</b> <span className="g">Retry review to check this draft again without regenerating it.</span></div><button className="b sm k" onClick={onRetryReview}>Retry review</button></div>}
    {programs.length > 0 && <section className="kind"><h2>Checked by programs</h2><p className="g">{reviewSummary(programs)} A program gives the same answer every time, but it only sees what it was made to compare.</p><Results results={programs} flags={flags} onFix={onFix} onShowEvidence={onShowEvidence} /></section>}
    {judged.length > 0 && <section className="kind"><h2>Judged by a model</h2><p className="g">{reviewSummary(judged)} A judgment can be wrong.{given ? ` ${given.name} was given ${given.files.length ? list(given.files) : 'no other files'}${given.pages ? `, and saw ${given.pages} of ${given.of} pages` : ''}${given.before ? ', and the version before' : ''}.` : ''}</p><Results results={judged} onFix={onFix} /></section>}
    <section className="kind"><h2>{decided ? 'Decided in your place' : 'Your approval'}</h2><p>{you}</p>{decided && <p className="why"><b>The reason it claims:</b> {decided.why}</p>}{mine.length > 0 && <><p className="g">No second agent checks this step. This is for you to judge:</p><ul>{mine.map((c) => <li key={c}>{c}</li>)}</ul></>}</section></>;
};
const Results = ({ results, flags, onFix, onShowEvidence }: { results: Result[]; flags?: FlagCounts | undefined; onFix?: ((r: Result) => void) | undefined; onShowEvidence?: (() => void) | undefined }) => (
  <ul className="res">{results.map((r) => { const v = reviewVerdict(r), scope = checkScopeNote(r, flags); return <li key={r.check} className={v}><b>{said(checkDisplayTitle(r))}</b><em>{said(REVIEW_VERDICTS[v])}{r.seen && r.seen.of > 0 ? `, ${r.seen.compared} of ${r.seen.of} ${r.check === PROPOSED ? 'received' : 'compared'}` : ''}</em><p>{r.reason}</p>{r.references && <div><p>{r.references.filter((ref) => ref.scope === 'Title only').length} title only · {r.references.filter((ref) => ref.scope === 'Title and year' || ref.scope === 'Title and first author').length} with one additional field · {r.references.filter((ref) => ref.scope === 'Title, first author and year').length} with first author and year. Lookup does not verify claims.</p><p>Matching does not establish NSF citation completeness. Check all authors in order and publication details.</p>
      {r.references.map((ref, i) => <details key={i}><summary>{ref.key} · {ref.scope} · View bibliography entry</summary><p style={{ overflowWrap: 'anywhere' }}>{ref.entry}</p></details>)}</div>}{scope && <p className="scope-note">{scope}{onShowEvidence && <> <button type="button" className="lk" onClick={onShowEvidence}>View in Evidence</button></>}</p>}{r.quote && <blockquote>{r.quote}</blockquote>}{r.by !== 'program' && <small>Judged by {judgeOf(r)}</small>}{onFix && v === 'failed' && <div className="row"><button className="b sm" onClick={() => onFix(r)}>Ask author to fix this</button></div>}</li>; })}</ul>
);
const readVersion = (id: string, version: number) => app.read(id, version);
const when = (t: string) => new Date(t).toLocaleString(dates(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export type Tab = 'doc' | 'checks' | 'links' | 'if' | 'history';
export type How = 'pages' | 'why' | 'text';
/** What a person wants first: of an analysis what was found, and only then the code. */
const opensOn = (s: Step): How => (s.runs ? 'why' : 'pages');
type Props = {
  /** Where it opens, if not at the document. */ at?: Tab | undefined;
  /** Initial view mode inside the Document tab (pages, evidence, raw text). */ initialHow?: How | undefined;
  /** Initial slide page (1-indexed) to restore. */ initialSlide?: number | undefined;
  /** Initial scroll offset for the sheet body. */ initialScroll?: number | undefined;
  /** Jump to the first unverified highlight in Evidence view. */ jumpToFlag?: boolean | undefined;
  /** Opened from Warnings & exceptions, so show a return link. */ fromNotices?: boolean | undefined;
  onBackToNotices?: (() => void) | undefined;
  /** Reports UI state changes so project place can be remembered (UI-06). */
  onStateChange?: ((state: { tab: Tab; how: How; slide?: number; scroll?: number }) => void) | undefined;
  /** Asks at once whether to remove it. */ remove?: boolean;
  phone: boolean; onTalk: () => void;
  view: ProjectView; agents: AgentInfo[]; id: string; roundDrafts?: RoundDrafts;
  act: (f: () => Promise<unknown>) => Promise<boolean>;
  onPreview: (steps: Step[] | null) => void;
  /** Shows which strands a change here would run along. */ onRipple: (from: string | null) => void;
  onOpen: (id: string) => void; onEdit: () => void; onUse: () => void; onClose: () => void;
  /** Opens the step creator pre-filled with an AI-designed editable slides alternative to this LaTeX Slides step. */
  onMakeEditableSlides?: (() => void) | undefined;
  /** Makes a change to the plan. */ change: (changes: Change[]) => Promise<void>;
  /** The step is only proposed. */ proposed?: boolean;
};

/** The start of a long note, for the bar at the bottom. All of it is under Checks. */
const brief = (t: string) => (t.length > 170 ? `${t.slice(0, t.lastIndexOf(' ', 160)).replace(/[,;.]$/, '')}…` : t);
export function Sheet({ roundDrafts, phone, onTalk, at, initialHow, initialSlide, initialScroll, jumpToFlag, fromNotices, onBackToNotices, onStateChange, remove, view, agents, id, act, onPreview, onRipple, onOpen, onEdit, onUse, onClose, onMakeEditableSlides, change, proposed }: Props) {
  const p = view.project, s = p.steps.find((x) => x.id === id)!, state = view.states[id]!, a = p.attempts[id], versions = p.versions[id] ?? [], now = versions.at(-1), away = view.outside[id], draft = a?.state === 'ready';
  const hist = draftHistory(p, id);
  const edits = !device && !proposed && view.folderEdits?.[id];
  const [tab, setTab] = useState<Tab>(at ?? 'doc'), [older, setOlder] = useState<number | null>(null), [text, setText] = useState<string | null>(null), [mine, setMine] = useState(''), [reason, setReason] = useState(''), [removing, setRemoving] = useState(false), [how, setHow] = useState<How>(initialHow ?? opensOn(s)), [picked, setPicked] = useState<{ quote: string; page?: number }>(), [large, setLarge] = useState(false), [excluded, setExcluded] = useState<{ draft: string; keys: string[] }>(), [saying, setSaying] = useState<'' | 'change' | 'aside' | 'unlock' | 'write' | 'models'>(''), [models, setModels] = useState<StepSettings | null>(null), [words, setWords] = useState('');
  // The keyboard can leave less height than the step header and revision controls combined.
  useEffect(() => {
    if (!ios || !phone || !saying) return;
    const form = document.getElementById('wish')?.closest('.say-it');
    if (!form) return;
    const reveal = () => form.scrollIntoView({ block: 'nearest' });
    const observer = new ResizeObserver(reveal);
    observer.observe(form);
    window.addEventListener('resize', reveal);
    return () => { observer.disconnect(); window.removeEventListener('resize', reveal); };
  }, [phone, saying]);
  const [part, setPart] = useState<{ title: string; occurrence?: number } | undefined>(), [apart, setApart] = useState(false);
  const [viewingLast, setViewingLast] = useState(false), [lastDraft, setLastDraft] = useState<string | null>(null);
  const [fetchingLinks, setFetchingLinks] = useState(false);
  const [stepMenu, setStepMenu] = useState<{ x: number; y: number } | null>(null);
  const [marked, setMarked] = useState<{ target: RevisionTarget; scopeLabel: string } | null>(null);
  const [markError, setMarkError] = useState('');
  const [exportNote, setExportNote] = useState<ExportSummary | null>(null);
  const [exporting, setExporting] = useState(false);
  const [compact, setCompact] = useState<boolean>(() => typeof matchMedia !== 'undefined' && matchMedia('(max-width: 860px)').matches);
  const [evidencePage, setEvidencePage] = useState<number>();
  const [slidePage, setSlidePage] = useState<number>(initialSlide ?? 1);
  const scrRef = useRef<HTMLDivElement>(null), scrollTimer = useRef<number | undefined>(undefined), scrollRestored = useRef(false);

  useEffect(() => {
    if (typeof matchMedia === 'undefined') return;
    const mq = matchMedia('(max-width: 860px)');
    const sync = () => setCompact(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const which = older ?? (draft ? 'draft' : now?.n);
  useEffect(() => { setOlder(null); setRemoving(!!remove); setReason(''); setTab(at ?? 'doc'); setHow(initialHow ?? opensOn(s)); setLarge(false); setSaying(''); setWords(s.starts ?? ''); setPart(undefined); setApart(false); setViewingLast(false); setLastDraft(null); setStepMenu(null); setMarked(null); setMarkError(''); setExportNote(null); setSlidePage(initialSlide ?? 1); scrollRestored.current = false; }, [id, remove, at, initialHow, initialSlide]);
  useEffect(() => { onRipple(tab === 'if' ? id : null); return () => onRipple(null); }, [id, tab]);
  useEffect(() => { let live = true; setText(null); if (which !== undefined) app.read(id, which).then((t) => live && setText(t), (e) => live && setText(plain(e))); return () => { live = false; }; }, [id, which, a?.sha]);
  useEffect(() => { let live = true; if (viewingLast && hist?.lastTry.sha) { setLastDraft(null); app.tried(id, hist.lastIndex).then((r) => live && setLastDraft(r.before), (e) => live && setLastDraft(plain(e))); } return () => { live = false; }; }, [id, viewingLast, hist?.lastIndex, hist?.lastTry.sha]);
  useEffect(() => { let live = true; if (away === 'edited') app.read(id, 'folder').then((t) => live && setMine(t), (e) => live && setMine(plain(e))); return () => { live = false; }; }, [id, away, view]);

  // Report current tab / view mode / slide / scroll for UI-06 place persistence
  useEffect(() => { onStateChange?.({ tab, how, slide: slidePage, scroll: scrRef.current?.scrollTop ?? 0 }); }, [tab, how, slidePage]);
  useEffect(() => {
    if (scrollRestored.current || !initialScroll || !scrRef.current) return;
    if (which !== undefined && text === null) return;
    scrollRestored.current = true;
    requestAnimationFrame(() => { if (scrRef.current) scrRef.current.scrollTop = initialScroll; });
  }, [initialScroll, text, which, tab, how]);

  useEffect(() => {
    setPicked(undefined);
    setMarkError('');
    if (tab !== 'doc' || saying) return;
    const select = () => {
      const selection = getSelection();
      if (!selection?.rangeCount || selection.isCollapsed) return setPicked(undefined);
      const range = selection.getRangeAt(0);
      const element = (node: Node) => node instanceof Element ? node : node.parentElement;
      const start = element(range.startContainer), end = element(range.endContainer);
      const pdf = start?.closest('.sheet .pdf-scroll');
      if (pdf && pdf.contains(end ?? null)) {
        // PDF.js uses separate spans for font changes and explicit line breaks.
        // Joining every span with spaces would split words in typeset documents.
        const fragment = range.cloneContents();
        fragment.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
        const quote = fragment.textContent?.trim();
        const page = Number(start?.closest<HTMLElement>('.pdf-page')?.dataset.page);
        return setPicked(quote ? { quote, page } : undefined);
      }
      const doc = start?.closest('.sheet .doc, .sheet pre');
      const quote = doc?.contains(end ?? null) && selection.toString().trim();
      setPicked(quote ? { quote } : undefined);
    };
    document.addEventListener('selectionchange', select);
    return () => document.removeEventListener('selectionchange', select);
  }, [id, which, tab, how, a?.sha, saying]);
  const inputFiles = (from?: Record<string, number>) => [...p.steps, ...p.removed]
    .filter((x) => !x.codes && (from ? from[x.id] : s.needs.includes(x.id) || s.feedback?.[x.id]))
    .map((x) => x.file.split('/').at(-1)!);
  const prices = older ? undefined : view.budgets?.[id];
  const notes = older ? [] : view.reviewNotes?.[id] ?? [];
  const claimCounts = older ? undefined : (draft ? view.draftFlags : view.flags)?.[id];
  const shown = older ? versions[older - 1] : draft ? undefined : now, results = older || !draft ? shown?.results ?? [] : a!.results, failed = draft ? a!.results.filter((r) => !r.pass) : [], working = state === 'working' || state === 'checking', time = timeOf(a), kept = view.kept.includes(id);
  const reviewed = !older && a?.subject ? a : shown;
  const [starting, setStarting] = useState(false), startingRef = useRef(false);
  const startOnce = async (task: () => Promise<unknown>) => {
    if (startingRef.current) return;
    startingRef.current = true;
    setStarting(true);
    try { await act(task); } finally { startingRef.current = false; setStarting(false); }
  };
  const [forward, setForward] = useState<string | null>(null);
  const [standing, setStanding] = useState(false);
  const [back, setBack] = useState<string[] | null>(null); // the documents before this one that take the change instead
  useEffect(() => { setStanding(false); setForward(null); setBack(null); }, [id, saying]);
  const [jump, setJump] = useState(0);
  const showFlags = () => { setPart(undefined); setTab('doc'); setHow('why'); setJump((n) => n + 1); };
  const name = (n: string) => p.steps.find((x) => x.id === n)?.name ?? p.removed.find((x) => x.id === n)?.name ?? n, run = () => startOnce(() => app.go([id])), gone = removing ? outcome(view, [{ do: 'remove', id }]) : null, users = p.steps.filter((x) => x.needs.includes(id)), queued = view.queued.includes(id), newer = view.offers[id];
  const [fresh, setFresh] = useState(''), built = new Set([id]); for (const x of p.steps) if (x.kind === 'agent' && x.needs.some((n) => built.has(n))) built.add(x.id);
  const redo = p.steps.filter((x) => x.id !== id && built.has(x.id) && p.versions[x.id]?.length).map((x) => x.name);
  useEffect(() => { let live = true; if (newer) app.read(id, 'newer').then((t) => live && setFresh(t), (e) => live && setFresh(plain(e))); return () => { live = false; }; }, [id, newer]);

  useEffect(() => setEvidencePage(undefined), [id, which, a?.sha]);
  const found = s.finds && text ? parse(text).list : [];
  const selection = p.id + '/' + id + '/' + a?.id;
  const off = excluded?.draft === selection ? excluded.keys : found.filter((f) => !hasTitle(f)).map((f) => f.key);
  const setOff = (keys: string[]) => setExcluded({ draft: selection, keys });
  const rulings = s.reviews && excluded?.draft === selection ? excluded.keys : [];
  const keep = found.filter((f) => !off.includes(f.key)).map((f) => f.key);
  const choosing = saying === 'models' && !older && !away && !working && !queued ? models : null;
  // another checker can read the same text: only who writes it has to stay
  const canCheckAgain = !!choosing?.checker && !s.reviews && !s.picks && !s.finds && !s.runs && JSON.stringify(choosing.worker) === JSON.stringify(settingsOf(s).worker) && (draft || (state === 'accepted' && !a));
  const deck = isSlideDeck(s.file);
  const paged = tab === 'doc' && !choosing && away !== 'edited' && !(newer && !older) && which !== undefined && (isPdf(s.file) || isPicture(s.file) || deck || !!(older ? versions[older - 1]! : draft ? a! : now!).pdf), print = (older ? versions[older - 1]! : draft ? a! : now)?.sha ?? '';
  const choice = s.picks && text ? readChoice(text) : null, yours = s.kind === 'you' && !!s.goal && !now, open = state === 'your-turn', writing = saying === 'write' && !older && !away;
  const code = s.runs ? p.steps.find((x) => x.codes && s.needs.includes(x.id)) : undefined, there = view.apart.includes(id), bringing = !!code && !proposed && !working && !older && view.states[code.id] === 'accepted' && (apart || (there && which === undefined)), broken = !!code && state === 'failed' && a!.results.some((r) => r.check === RAN && !r.pass);
  const reusable = view.reusable?.[id] ?? [], retryPanel = !!(s.reviews && reusable.length && reusable.length < modelsOf(s).length);
  const missing = s.ideas && a?.replies && !draft ? lacking(a) : null, short = partialIdeas(s, a, reusable);
  /** What was made from an older version of what the person gave. */
  const old = s.kind === 'you' && now && !older && !proposed ? stale(p, id).filter((x) => !view.queued.includes(x.id)) : [], shut = old.filter((x) => x.lock && p.versions[x.id]?.length).map((x) => x.name),
    edited = isYours(s) && !!now && !older && !proposed && now.n > 1 && now.at > (p.chat.findLast((m) => m.plan?.state === 'approved')?.at ?? p.createdAt), after = builtOn(p.steps, id), todo = isYours(s) && now && !older && !proposed ? p.steps.filter((x) => x.kind === 'agent' && after.has(x.id) && !view.queued.includes(x.id) && ['waiting', 'out-of-date', 'stopped', 'failed'].includes(view.states[x.id]!)) : [];
  const kind = kindOf(s, p.steps, text ?? lastDraft ?? ''), page = PAGES[kind], from = shown?.from ?? a?.from ?? {}, source = (what: 'runs' | 'finds') => p.steps.find((x) => x[what] && from[x.id]), run_ = source('runs'), list_ = source('finds');
  const made = /It has (\d+) page/.exec(results.map((r) => r.reason).join(' ')), planned = !!text && s.kind === 'agent' && (!!s.page || (kind === 'plan' && partsOf(text).length > 1)), staged = !!(text || lastDraft) && !!s.codes && readStages(text ?? lastDraft ?? '').stages.length > 0;
  /** Execution status for code-generation steps (UI-02). */
  const runnerStep = s.codes ? p.steps.find((x) => x.runs && x.needs.includes(id)) : undefined;
  const math = results.find((r) => r.check === ARITHMETIC);
  const execStatus = !s.codes ? '' : !now ? 'Not run yet — code must be approved before execution.' : runnerStep && p.versions[runnerStep.id]?.length ? `Executed in ${runnerStep.name} (version ${p.versions[runnerStep.id]!.at(-1)!.n}).` : runnerStep ? `Approved — ready to run in ${runnerStep.name}.` : 'Approved — not executed yet.';
  const retryReview = (tryIndex?: number) => void act(() => app.retryReview(id, tryIndex)).then((ok) => { if (ok) setViewingLast(false); });
  const before = earlier(p, (x) => view.states[x], id).filter((x) => !view.queued.includes(x.id));
  const fits = view.fitting?.includes(id) && <button className="b" title="The approved version stays as it is" onClick={() => act(() => app.stillFits(id))}>It still fits</button>;
  const canRetryCurrent = !s.reviews && draft && !older && !working && !queued && a!.results.some((r) => !r.pass || reviewVerdict(r) === 'missing');
  const add = async (bring: () => Promise<string[]> = addInputs) => {
    const more = await bring();
    if (!more.length) return;
    await change([s, ...p.steps.filter((x) => (x.runs || x.codes) && x.id !== id && built.has(x.id))].map((x) => ({ do: 'change', id: x.id, set: { needs: [...x.needs, ...more] } })));
  };
  const [brought, setBrought] = useState<string[]>([]), absent = s.kind === 'agent' && text ? extractUrls(partsOf(text).find((x) => x.title === MISSING)?.text ?? '').filter((x) => !brought.includes(x)) : [];
  const draftUrls = extractUrls(words), savedUrls = text ? extractUrls(text) : [], savedUnfetched = text ? unfetchedUrls(text) : [];
  const fetchDraftLinks = () => {
    if (!draftUrls.length || fetchingLinks) return;
    setFetchingLinks(true);
    void act(async () => {
      const res = await app.fetchLinks(id, words);
      setWords(res.text);
    }).finally(() => setFetchingLinks(false));
  };
  const enhanceSavedStep = () => {
    if (!savedUrls.length || fetchingLinks) return;
    setFetchingLinks(true);
    void act(() => app.enhanceStep(id)).finally(() => setFetchingLinks(false));
  };
  const gaveBack = draft && view.flying ? leftToYou(p, a!.id) : undefined;
  const told = [...(p.wishes?.[id] ?? []), ...(p.lessons?.[id] ?? [])], own = now?.by === 'you';
  const contentOnly = kind === 'paper' && /^(draft|proposal)(?: \d+)?$/i.test(s.name);
  const asText = how === 'why' || (how === 'text' && !contentOnly);
  const reword = (words: string, issue: string, passage: string) => {
    const at = Math.max(0, passage.indexOf(words) - 140);
    const excerpt = passage.slice(at, at + 480).trim();
    setMarked(null);
    setWords([`Reword this so that it says only what the files support: “${words}”`, said(issue), excerpt].join('\n\n'));
    setSaying('change');
  };
  const canFixCheck = !older && !working && !away && !queued && (draft || (!!now && !(s.lock && now)));
  const fixCheck = (r: Result) => {
    setWords(`Fix the issue flagged by the check “${r.check}”: ${r.reason}${r.quote ? ` (specifically around: “${r.quote}”)` : ''}`);
    setSaying('change');
  };
  const canMark = !older && !working && !away && !queued && !proposed && s.kind === 'agent' && (kind === 'paper' || kind === 'slides') && (draft || (!!now && !(s.lock && now)));
  const canExport = !device && !away && !proposed && which !== undefined && (isTex(s.file) || deck);
  const [boundary, setBoundary] = useState(''), [preview, setPreview] = useState(0);
  useEffect(() => { setBoundary(''); setPreview(0); setExportNote(null); setEvidencePage(undefined); }, [id, which, print]);
  const exportZip = (firstReference?: number) => {
    if (!canExport || exporting || which === undefined) return;
    setExporting(true);
    void act(async () => {
      const res = await app.exportFiles(id, which, firstReference);
      if (!res.canceled) setExportNote(res);
    }).finally(() => setExporting(false));
  };
  const conflicts = draft && !older ? a?.conflicts ?? [] : [];
  const verdict = draft && a ? draftVerdict(s, a, claimCounts, notes) : undefined, passedBy = draft && !older ? wentOn(p) : [];
  const docKind: DocKind = deck ? 'slides-deck' : kind === 'slides' ? 'slides-tex' : 'paper';
  const beginMark = (target: RevisionTarget): MarkResult => {
    setMarkError('');
    const resolved = resolveTargetSpan(text ?? '', target, docKind);
    if (!resolved.ok) { setMarked(null); setMarkError(resolved.reason); return { ok: false, reason: resolved.reason }; }
    setMarked({ target, scopeLabel: resolved.scopeLabel });
    setPicked(undefined);
    setBack(null);
    setWords('');
    setSaying('change');
    requestAnimationFrame(() => document.getElementById('wish')?.focus());
    return { ok: true, scopeLabel: resolved.scopeLabel };
  };
  const markPassage = (quote: string, label?: string, rawQuote?: string): MarkResult => {
    if (!which) return { ok: false, reason: 'No version or draft is available to mark yet.' };
    return beginMark({ kind: 'passage', quote, ...(rawQuote ? { rawQuote } : {}), ...(label ? { label } : {}), ...(kind === 'slides' ? { page: slidePage } : {}), version: which });
  };
  const navigation = useRef(0);
  const [pdfJump, setPdfJump] = useState(0);
  const [pdfZoom, setPdfZoom] = useState(100);
  useEffect(() => {
    setPdfZoom(100);
    if (marked) { setMarked(null); setSaying(''); setWords(''); }
  }, [id, which, print]);
  const askForChange = <button className="b" onMouseDown={(e) => e.preventDefault()} onClick={() => {
    if (picked && canMark && which) {
      if (picked.page) beginMark({ kind: 'passage', quote: picked.quote, page: picked.page, version: which });
      else markPassage(picked.quote);
      return;
    }
    setMarked(null);
    setWords(picked ? `About “${picked.quote.slice(0, 600)}”: ` : '');
    setSaying('change');
  }}>{picked ? (canMark ? 'Revise selected passage' : 'Change the selected words') : 'Ask for a change'}</button>;
  const [pageNotice, setPageNotice] = useState('');
  useEffect(() => { navigation.current++; setPageNotice(''); }, [print, which, how]);
  const navigate = async (title: string, occurrence: number) => {
    if (asText) { setPart({ title, occurrence }); setHow('why'); return; }
    if (which === undefined) return;
    const request = ++navigation.current;
    const key = (x: string) => x.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const match = (x: { title: string }) => key(x.title) === key(title);
    const compiled = results.find((r) => r.headings || r.parts);
    let page = compiled?.headings?.filter(match)[occurrence]?.page ?? compiled?.parts?.filter(match)[occurrence]?.from;
    if (!page) {
      setPageNotice('Locating section…');
      const report = await app.evidence(id, which).catch(() => null);
      if (request !== navigation.current) return;
      page = report?.blocks.filter((b) => /^###\s/.test(b.text) && key(b.text.split('\n')[0]!) === key(title))[occurrence]?.page;
    }
    setPageNotice(page ? '' : 'Could not locate this heading in the PDF.');
    if (page) { setEvidencePage(page); setPdfJump((n) => n + 1); }
  };
  const contents = text !== null && <Contents tex={text} says={pageNotice || (made?.[0] ? made[0] + (made[1] === '1' ? '.' : 's.') : '')} onPart={navigate} />;
  const why = (figures?: Record<string, string>) => <Evidence project={p.id} onPage={kind === 'paper' ? (n) => { setEvidencePage(n); setTab('doc'); setHow('pages'); } : undefined} id={id} which={which!} sha={print} figures={figures} to={part} key={jump} jumpToFlag={jumpToFlag || jump > 0} markedQuote={marked?.target.quote ?? null} onOpen={onOpen} onReword={saying || older || working || away || queued ? undefined : reword} onMarkPassage={canMark && !saying ? markPassage : undefined} />;
  useEffect(() => { onPreview(gone?.steps ?? null); return () => onPreview(null); }, [removing]);

  // Dismiss inner sheet menus / confirmations on Escape before App closes the sheet (UI-12)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (stepMenu) { e.preventDefault(); setStepMenu(null); return; }
      if (exportNote) { e.preventDefault(); setExportNote(null); return; }
      if (markError) { e.preventDefault(); setMarkError(''); return; }
      if (marked) { e.preventDefault(); setMarked(null); setSaying(''); setWords(''); return; }
      if (removing) { e.preventDefault(); setRemoving(false); return; }
      if (saying) { e.preventDefault(); setSaying(''); return; }
      if (viewingLast) { e.preventDefault(); setViewingLast(false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stepMenu, exportNote, markError, marked, removing, saying, viewingLast]);

  // Step header actions and overflow menu: avoid repeating inline buttons at wide widths while keeping every action accessible at compact widths and via keyboard.
  const canShowFolder = !!now && !away && !device;
  const canEditStep = !proposed && (s.kind === 'agent' || (!!s.goal && !now));
  const canChangeModels = !saying && s.kind === 'agent' && !!(now || a || hist) && !(s.lock && now && !draft) && !proposed && !older && !away && !working && !queued && !choosing && !bringing;
  const overflowKinds = stepOverflowActions({ compact: phone || compact, canShow: canShowFolder, canEdit: canEditStep, canModels: canChangeModels });
  const stepMenuItems: Entry[] = [
    ...(ios && text !== null && !isPdf(s.file) && !isPicture(s.file) ? [{ label: 'Share file…', go: () => ios?.share(s.file, text) }] : []),
    ...(phone && !proposed && !saying && !removing ? [{ label: 'Conversation', go: onTalk }] : []),
    ...(phone && draft && !saying && !removing && !proposed && !older && !away && !newer && !bringing && !working ? [
      { label: 'Set aside', go: () => setSaying('aside') },
      { label: 'Run again', go: run },
      null,
    ] : []),
    ...(overflowKinds.includes('show') ? [{ label: 'Show in folder', go: () => act(() => app.show(id, older ?? undefined)) }] : []),
    ...(overflowKinds.includes('edit') ? [{ label: 'Edit instructions', off: working, go: onEdit }] : []),
    ...(overflowKinds.includes('models') ? [{ label: 'Change models', go: () => { setModels(settingsOf(s)); setTab('doc'); setSaying('models'); } }] : []),
    ...(overflowKinds.length > 1 ? [null] : []),
    { label: 'Remove step from plan…', off: working, go: () => setRemoving(true) },
  ];

  // Specific generate/start label (UI-02 / UI-09)
  const startLabel = retryPanel ? 'Retry unfinished reviews' : short ? `Ask ${list(short.short.map((r) => r.choice.name))} again`
    : kept ? 'Continue'
    : hist ? (s.codes ? 'Generate code draft' : 'Generate new draft')
    : now || a ? 'Run again'
    : s.codes ? 'Generate code draft'
    : s.finds ? 'Search sources'
    : s.picks ? 'Generate options'
    : s.runs ? 'Run experiment'
    : s.reviews ? 'Generate reviews'
    : 'Generate draft';

  return (
    <main className={large && tab === 'doc' ? 'sheet large' : 'sheet'}>
      <div className="edge" style={{ background: `linear-gradient(90deg, ${[...s.needs.map((n) => colorOf(p.steps.find((x) => x.id === n)!)), colorOf(s)].map((c, i, z) => `${c} ${(i / z.length) * 100}% ${((i + 1) / z.length) * 100}%`).join(',')})` }} />
      <div className="dh">
        {fromNotices && onBackToNotices && <p className="back-bar"><button className="lk" onClick={onBackToNotices}>← Back to warnings & exceptions</button></p>}
        <div className="r"><h1>{s.name}</h1>
          <div className="row">
            {!proposed && !draft && !older && !away && !queued && state === 'accepted' && now && s.kind === 'agent' && !s.reviews && <StartRound key={id} view={view} doc={s} version={now.n} onOpen={onOpen} />}{!phone && !compact && canShowFolder && <button className="b sm here" onClick={() => act(() => app.show(id, older ?? undefined))}>Show in folder</button>}{!phone && !compact && canEditStep && <button className="b sm" disabled={working} onClick={onEdit}>Edit instructions</button>}{!phone && !compact && canChangeModels && <button className="b sm" onClick={() => { setModels(settingsOf(s)); setTab('doc'); setSaying('models'); }}>Change models</button>}{!proposed && now && !older && !away && !writing && isYours(s) && savedUrls.length > 0 && savedUnfetched.length === 0 && <button className="b sm" disabled={fetchingLinks} onClick={enhanceSavedStep}>{fetchingLinks ? 'Fetching from link…' : 'Refresh from link'}</button>}{!proposed && now && !older && !away && !writing && isYours(s) && <button className="b sm" disabled={text === null} onClick={() => { setWords(text!.trim()); setTab('doc'); setSaying('write'); }}>{`Edit ${s.name}`}</button>}
            <span className="ibs">
              <button className="ib" aria-label={`More actions for ${s.name}`} title="More actions" aria-haspopup="menu" aria-expanded={!!stepMenu} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setStepMenu({ x: r.right, y: r.bottom + 4 }); }}>⋯</button>
              {!phone && tab === 'doc' && !yours && <button className="ib" aria-label={large ? 'Smaller' : 'Larger'} title={large ? 'Smaller' : 'Larger'} onClick={() => setLarge(!large)}><Icon d={large ? 'M20 10h-6V4M14 10l6.500-6.500M4 14h6v6M10 14l-6.500 6.500' : 'M14 4h6v6M20 4l-6.500 6.500M10 20H4v-6M4 20l6.500-6.500'} /></button>}
              <button className="ib" aria-label="Close" title="Close" onClick={onClose}>×</button>
            </span>
          </div></div>
        {stepMenu && <Menu {...stepMenu} align="right" name={s.name} items={stepMenuItems} onClose={() => setStepMenu(null)} />}
        {s.reviews && reviewed?.subject && <p className="g">{reviewed === a ? 'Review target' : 'Reviewed'} · {name(reviewed.subject)} v{reviewed.from[reviewed.subject]}</p>}
        <p className="who"><span className="g">{s.file}{draft && !older ? ', draft' : shown ? `, version ${shown.n}` : hist ? `, ${hist.summary}` : ''}</span>{s.kind === 'agent' && <>{modelsOf(s).map((c, i) => <Fragment key={i}>{i > 0 && <span className="g">{s.ideas || s.reviews ? 'and' : 'checked by'}</span>}<span className="mname"><i className="dot" style={{ background: hue(c.provider) }} />{c.name}</span></Fragment>)}{s.skill && <span className="g">with the skill {s.skill.name}</span>}</>}</p>
        <div className="r"><div className="tabs" role="tablist" onKeyDown={(e) => {
          const all = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
          const i = all.indexOf(document.activeElement as HTMLButtonElement);
          if (i < 0) return;
          const next = e.key === 'ArrowRight' ? (i + 1) % all.length : e.key === 'ArrowLeft' ? (i - 1 + all.length) % all.length : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : -1;
          if (next >= 0) { e.preventDefault(); all[next]!.focus(); all[next]!.click(); }
        }}>{([['doc', page.tab], ...(s.kind === 'agent' || s.link ? [['checks', 'Checks']] : []), ['links', 'Connections'], ...(proposed ? [] : [['if', 'If changed'], ['history', 'History']])] as [Tab, string][]).map(([t, l]) => <button key={t} role="tab" data-name={t} aria-selected={tab === t} onClick={() => { setTab(t); if (t === 'doc' && s.picks) setHow('pages'); }}>{l}</button>)}</div>
          {paged && <div className="row flip"><div className="seg" role="group" aria-label="How to show it"><button aria-pressed={!asText} onClick={() => setHow('pages')}>{isPicture(s.file) ? 'Picture' : kind === 'slides' ? 'Slides' : 'Pages'}</button>{s.kind === 'agent' && <button aria-pressed={how === 'why'} onClick={() => setHow('why')}>Evidence</button>}{!contentOnly && <button aria-pressed={how === 'text'} onClick={() => setHow('text')}>{isPdf(s.file) || isPicture(s.file) ? 'Text the agents read' : deck ? 'JSON' : 'LaTeX'}</button>}</div>{canExport && <button type="button" className="b sm" disabled={exporting} onClick={() => exportZip()}>{exporting ? 'Exporting ZIP…' : 'Export ZIP…'}</button>}{kind === 'slides' && !deck && !proposed && onMakeEditableSlides && <button type="button" className="b sm" title="Create an AI-designed editable slide deck step alongside these LaTeX slides" onClick={onMakeEditableSlides}>Editable AI slides…</button>}</div>}
          {!paged && !choosing && (choice || planned || staged || (s.runs && text !== null && !bringing)) && tab === 'doc' && away !== 'edited' && !(newer && !older) && <div className="row flip"><div className="seg" role="group" aria-label="How to show it">{s.runs && <button aria-pressed={how === 'why'} onClick={() => setHow('why')}>Report</button>}<button aria-pressed={!asText} onClick={() => setHow('pages')}>{choice ? 'Options' : planned ? (s.page ? 'Page' : 'Plan') : staged ? 'How it works' : 'Code and numbers'}</button>{!s.runs && <button aria-pressed={how === 'why'} onClick={() => setHow('why')}>{staged ? 'Code' : 'Evidence'}</button>}</div></div>}</div>
      </div>
      {markError && <div className="why status-banner mark-notice" role="alert"><span>{markError}</span><button type="button" className="b sm" onClick={() => setMarkError('')}>Dismiss</button></div>}
      {exportNote && <div className="why status-banner mark-notice export-notice" role="status"><div><b>Exported ZIP ({exportNote.included.length} {exportNote.included.length === 1 ? 'file' : 'files'})</b>{exportNote.path && <span className="g"> · {exportNote.path.split('/').at(-1)}</span>}<p className="g">Included: {exportNote.included.join(', ')}</p>{exportNote.missing.length > 0 && <p className="warn-note"><b>Missing dependencies:</b> {exportNote.missing.join('; ')}</p>}{exportNote.unsupported.length > 0 && <p className="g"><b>Note:</b> {exportNote.unsupported.join(' ')}</p>}
        {exportNote.unsupported.some((x) => x.includes('Could not separate')) && <div className="row">
          <label>First reference page <input type="number" min={2} max={made?.[1]} value={boundary} onChange={(e) => { setBoundary(e.target.value); setPreview(0); }} /></label>
          <button className="b sm" disabled={!Number.isInteger(+boundary) || +boundary < 2 || +boundary > Number(made?.[1])} onClick={() => { setTab('doc'); setHow('pages'); setEvidencePage(+boundary); setPreview(+boundary); }}>Preview page</button>
          {preview > 0 && <button className="b sm" disabled={exporting} onClick={() => exportZip(preview)}>Confirm standalone references on page {preview} and export ZIP</button>}
        </div>}</div><button type="button" className="b sm" onClick={() => setExportNote(null)}>Dismiss</button></div>}
      <div className="scr" ref={scrRef} onScroll={() => { clearTimeout(scrollTimer.current); scrollTimer.current = window.setTimeout(() => onStateChange?.({ tab, how, slide: slidePage, scroll: scrRef.current?.scrollTop ?? 0 }), 120); }}><div className={paged && (!asText || kind === 'paper') ? 'bd full' : 'bd'}>
        {shown?.panel && tab === 'checks' && <SavedResponses a={shown} />}
        {shown?.items && tab === 'checks' && <Decisions items={shown.items} />}
        {draft && !older && a && text != null && (a.revised || a.updates || a.items?.length || a.carry?.length) && (tab === 'doc' || tab === 'checks') ? <RevisionReview key={a.id} a={a} changed={a.updates?.map(name)} text={text} tries={p.tries?.[id] ?? []} version={now?.n ?? 0} /> : null}
        {edits && tab !== 'history' && <div className="why status-banner"><b>Version files changed</b>
          <button className="b sm" onClick={() => setTab('history')}>Compare changes</button></div>}
        {a && working && a.tryNo > 1 && <div className="why" role="status">Retrying after {p.tries?.[id]?.at(-1)?.results.filter((r) => !r.pass).map((r) => r.check + ' — ' + r.reason).join(' · ') || 'an incomplete attempt'}</div>}
        {!older && a && (tab === 'doc' || tab === 'history') && ((s.ideas && missing) || (s.reviews && (a.panel?.length || working))) ? <Replies a={a} step={choosing ? { ...s, worker: choosing.worker, checker: choosing.checker ?? undefined, third: choosing.third ?? undefined, reviewers: choosing.reviewers ?? undefined } as Step : s} reusable={reusable} pending={!!choosing} /> : null}
        {passedBy.length > 0 && (tab === 'doc' || tab === 'checks') && <details className="why"><summary>{passedBy.length === 1 ? '1 step went on without you' : `${passedBy.length} steps went on without you`} since your last approval</summary><ul>{passedBy.map((x) => <li key={x.id}><button className="lk" onClick={() => onOpen(x.id)}>{x.name}</button> · v{x.n} · {x.read ? 'Checked by a second model' : 'Checked by programs only'}</li>)}</ul></details>}
        {conflicts.length > 0 && tab === 'doc' && <div className="why conflict-banner" role="alert"><div><b>Potential inconsistencies with unchanged content ({conflicts.length})</b><p className="g">Unselected content was kept unchanged. Review these potential conflicts before approving, or mark them separately to revise.</p><ul>{conflicts.map((c, i) => <li key={i}><b>{c.location}:</b> {c.detail}{c.excerpt ? <> <span className="g">“{c.excerpt}”</span></> : null}</li>)}</ul></div></div>}
        {paged && (!asText || kind === 'paper') ? <><Older {...{ older, setOlder }} n={versions.length} />{text !== null && deck ? <DeckEditor id={id} which={which} sha={print} text={text} initialPage={slidePage} onPageChange={setSlidePage} onSave={!older && !working && !away && !(s.lock && now && !draft) ? (nextJson) => act(() => app.saveDeck(id, nextJson, print)) : undefined} onMarkTarget={canMark ? beginMark : undefined} /> : text !== null && kind === 'slides' ? <Slides id={id} which={which} sha={print} tex={text} pages={Number(made?.[1]) || 0} initialPage={slidePage} onPageChange={setSlidePage} onMarkTarget={canMark ? beginMark : undefined}>{(n) => <Pages id={id} which={which} sha={print} name={s.name} picture={false} page={n} />}</Slides> : text !== null && kind === 'paper' ? <div className="desk full"><div className={asText ? 'paper-reading' : undefined}>{asText ? (how === 'text' ? <pre>{text}</pre> : why()) : <Pages jump={pdfJump} change={setPdfZoom} zoom={pdfZoom} id={id} which={which} sha={print} name={s.name} picture={false} page={evidencePage} />}</div>{contents}</div> : <Pages change={setPdfZoom} zoom={pdfZoom} id={id} which={which} sha={print} name={s.name} picture={isPicture(s.file)} />}</> : away === 'edited' && tab === 'doc' ? <div className="two"><section><h2>Saved in Trellis</h2><p className="g">Version {now!.n}</p><Doc file={s.file} text={text ?? ''} /></section><section><h2>In your folder now</h2><p className="g">Changed outside Trellis</p><Doc file={s.file} text={mine} /></section></div>
          : newer && !older && tab === 'doc' ? <div className="two"><section><h2>In this project</h2><p className="g">Version {now!.n}</p><Doc file={s.file} text={text ?? ''} /></section><section><h2>Newer in {origin(s)}</h2><p className="g">Version {newer} there</p><Doc file={s.file} text={fresh} /></section></div>
          : tab === 'doc' ? (yours ? <div className="none give"><h2>{open ? 'This is yours to provide' : 'You will be asked for this later'}</h2><p>{s.goal}</p>{open ? <>{!s.starts && <><div><button className="b k" onClick={() => act(() => app.give(id, null))}>Choose a file</button></div><p className="g">Or write it or paste a website link here:</p></>}<p className="g">If you include a website link (such as cluster or hardware docs), Trellis can pull the relevant details from that page.</p><TextBox id="give" rows={s.starts ? Math.min(14, 2 * s.starts.split('\n').length) : 5} label={`Write ${s.name} here`} value={words} onChange={setWords} /><div className="row">{draftUrls.length > 0 && <button className="b" disabled={fetchingLinks} onClick={fetchDraftLinks}>{fetchingLinks ? 'Fetching from link…' : 'Fetch info from link'}</button>}<button className={s.starts ? 'b k' : 'b'} disabled={!words.trim() || fetchingLinks} onClick={() => { setFetchingLinks(true); void act(() => app.give(id, words)).then((ok) => ok && setWords('')).finally(() => setFetchingLinks(false)); }}>{fetchingLinks ? 'Saving…' : s.starts ? 'Save this' : 'Save what I wrote'}</button>{s.starts && <button className="b" disabled={fetchingLinks} onClick={() => act(() => app.give(id, null))}>Choose a file instead</button>}</div></> : <p className="g">{s.needs.length ? `It comes after ${list(s.needs.map(name))}.` : 'You will be asked as soon as the work starts.'}</p>}</div> : choosing ? <div className="who-does"><Workers agents={agents} value={choosing} onChange={setModels} /></div> : writing ? <TextBox id="give" rows={8} label={`Write ${s.name} here`} value={words} onChange={setWords} /> : bringing ? <Bring id={id} code={code!} n={p.versions[code!.id]!.length} apart={there} job={p.jobs?.[id]} act={act} onDone={() => setApart(false)} onHere={() => setApart(false)} /> : which === undefined ? (s.link ? <div className="none"><h2>{WORDS[state]}</h2><p>{origin(s)} has not finished it yet. It comes in by itself when you approve it there.</p></div> : viewingLast && hist ? <>
            <div className="why status-banner"><div><b>{hist.summary} · Viewing Try {hist.attempts}</b><p className="g">{hist.lastTry.model}, {when(hist.lastTry.at)}. {reviewSummary(hist.lastTry.results)}</p>{execStatus && <p className="g"><b>Execution:</b> {execStatus}</p>}</div><div className="row"><button className="b sm" onClick={() => setViewingLast(false)}>Back to overview</button>{hist.lastTry.sha && <button className="b sm k" onClick={() => retryReview(hist.lastIndex)}>Retry review</button>}</div></div>
            {lastDraft === null ? <p className="g">Loading last draft…</p> : s.codes ? <Written text={lastDraft} code={asText} files={inputFiles(hist.lastTry.from)} results={hist.lastTry.results} by={hist.lastTry.model} /> : <Doc file={s.file} text={lastDraft} />}
          </> : <>
            {hist && <div className="why status-banner"><div><b>{hist.summary}</b><p className="g">Last attempt (Try {hist.attempts}, {hist.lastTry.model}, {when(hist.lastTry.at)}): {reviewSummary(hist.lastTry.results)}{hist.lastTry.said ? ` Note: ${hist.lastTry.said}` : ''}</p>{execStatus && <p className="g"><b>Execution:</b> {execStatus}</p>}</div><div className="row">{hist.lastTry.sha && <button className="b sm" onClick={() => setViewingLast(true)}>View last draft</button>}{hist.lastTry.results.length > 0 && <button className="b sm" onClick={() => setTab('checks')}>See last review</button>}{hist.lastTry.sha && hist.lastTry.results.some((r) => !r.pass || reviewVerdict(r) === 'missing') && <button className="b sm" onClick={() => retryReview(hist.lastIndex)}>Retry review</button>}</div></div>}
            {!hist && execStatus && <p className="why"><b>Execution:</b> {execStatus}</p>}

            {(!working || (!s.reviews && !s.ideas)) && <Blank s={s} kind={kind} steps={p.steps} head={proposed || working ? '' : hist ? hist.label : WORDS[state]} says={s.goal ?? ''} limits={view.limits?.[id]} onOpen={onOpen} onAdd={working ? undefined : () => void act(() => add())} />}
          </>) : <><Older {...{ older, setOlder }} n={versions.length} />{!proposed && now && !older && !away && isYours(s) && savedUnfetched.length > 0 && <div className="why status-banner"><div><b>Website link detected.</b> <span className="g">Pull relevant details from the linked page to enhance {s.name}.</span></div><button className="b sm k" disabled={fetchingLinks} onClick={enhanceSavedStep}>{fetchingLinks ? 'Fetching from link…' : 'Enhance from link'}</button></div>}{text !== null && isYours(s) && /\.(md|txt)$/i.test(s.file) && <details className="why"><summary>Full saved text · {text.length.toLocaleString()} characters</summary><pre style={{whiteSpace: 'pre-wrap', overflowWrap: 'anywhere'}}>{text}</pre></details>}{execStatus && !older && <p className="why"><b>Execution:</b> {execStatus}</p>}{absent.length > 0 && !older && !working && !queued && <div className="why status-banner"><div><b>{absent.length === 1 ? 'A document that these rules refer to is not among your files.' : `${absent.length} documents that these rules refer to are not among your files.`}</b> <span className="g">Add what applies, and then run this step again. Later steps know only what is here.</span></div><div className="row">{absent.map((x) => <button key={x} className="b sm" disabled={starting} title={x} onClick={() => void startOnce(async () => { await add(() => app.addPage(x)); setBrought([...brought, x]); })}>{`Add ${x.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60)}`}</button>)}</div></div>}{text === null ? null : s.reviews && draft && !older && !asText ? <><Rulings text={text} value={rulings} onChange={setOff} />{why()}</> : choice && !asText ? <Choice key={print} c={choice} s={s} again={draft ? undefined : again(redo)} onPick={draft && !older ? (l, added) => void act(() => app.approve(id, a!.sha!, reason, added.trim() ? [l, added] : [l])).then((ok) => ok && onClose()) : now && !older && !proposed && !a && !queued && !s.lock && state === 'accepted' ? (l, added) => void act(() => app.repick(id, now.n, l, added)) : undefined} /> : s.runs ? (asText ? <Report id={id} which={which} sha={print}>{(figures) => why(figures)}</Report> : <Coding id={id} which={which} sha={print} s={s} by={(code ?? s).worker?.name} results={results} />) : s.codes ? <Written text={text} code={asText} files={inputFiles(shown?.from ?? a?.from)} results={results} by={(shown?.model ?? a?.worker.name)} onSave={draft || older || state !== 'accepted' || device ? undefined : () => void act(() => app.kit(id))} onFix={canFixCheck ? fixCheck : undefined} /> : planned && !asText ? <Plan text={text} page={s.page} says={!s.lock ? '' : now && !draft ? 'This plan is approved and locked. Later steps are held to it.' : 'When you approve this plan it is locked, so results that come later cannot change it.'} /> : kind === 'results' && run_ ? <Findings text={text} run={run_} which={from[run_.id]} onOpen={onOpen}>{why()}</Findings> : kind === 'review' && list_ ? <Review text={text} list={list_} which={from[list_.id]} act={act}>{why()}</Review> : kind === 'paper' ? <div className="desk"><div>{how === 'text' && !contentOnly ? <pre>{text}</pre> : why()}</div><Contents tex={text} says="" onPart={(title, occurrence) => { setPart({ title, occurrence }); setHow('why'); }} /></div> : s.finds ? <Sources text={text} id={id} which={which} open={!older && !proposed && !working && !queued && (draft || (state === 'accepted' && !a && !s.lock))} off={draft && !older ? off : null} onOff={setOff} act={act} current={!draft && !older} view={view} kept={p.papers ?? []} /> : s.kind === 'agent' && !(isTex(s.file) && how === 'text') ? why() : <Doc file={s.file} text={text} />}</>)
          : tab === 'checks' ? (results.length || notes.length || claimCounts ? <><Older {...{ older, setOlder }} n={versions.length} />{notes.map((note) => <p className="why" key={note}>{said(note)}</p>)}{!older && view.budgets?.[id] && <section className="kind"><h2>Pricing evidence</h2>
            <p>Verified means the item and price match a line in the named quote or rate sheet. Confirm its authenticity and effective date.</p>
            {view.budgets[id].rows.map(({ kind, line, source, group }, i) => <details key={i}><summary>{i + 1}. {said(kind)} · {line}</summary>
              {source ? <><blockquote>{source.excerpt}</blockquote><button className="lk" onClick={() => onOpen(source.id)}>Open {source.file} (matched version {source.version})</button></> : <p>{group === undefined ? 'Excluded from request totals.' : 'No verified line price.'}</p>}</details>)}</section>}{claimCounts?.unavailable ? <button className="lk" onClick={showFlags}>Evidence unavailable</button> : claimCounts && !draft && <p className="warn">{claimCounts.total === 1 ? '1 item to review. Matching text cannot establish relevance or compliance.' : `${claimCounts.total} items to review. Matching text cannot establish relevance or compliance.`} <button className="lk" onClick={showFlags}>View flagged text</button></p>}<Checks results={results} steps={p.steps} step={s} from={from} mine={s.checker || results.some((r) => r.by !== 'program') ? [] : [...(s.checks ?? []), ...((shown ?? a)?.wishes ?? []).map((w) => `What was asked for was done: ${w}`)]} given={(shown ?? a)?.given} decided={shown?.decided} flags={claimCounts} onRetryReview={canRetryCurrent ? () => retryReview() : undefined} onFix={canFixCheck ? fixCheck : undefined} onShowEvidence={!older && s.kind === 'agent' && !s.codes && !s.finds ? showFlags : undefined} you={!shown ? 'You have not decided yet.' : shown.decided ? `${shown.decided.name} approved version ${shown.n} on ${when(shown.at)}, because you let an AI make every decision. You did not approve it.` : shown.by === 'you' ? 'You provided this version yourself.' : shown.origin ? `It was approved in ${origin(s)}, where it comes from.` : shown.auto ? 'You did not read it first. It was accepted because every check passed, as you set for this step.' + (shown.results.some((r) => r.by !== 'program') ? '' : ' Only programs checked it.') : `You approved version ${shown.n} on ${when(shown.at)}.`} />{(shown ?? a)?.remarks && <p className="why"><b>Writer’s note before validation.{kind === 'paper' && ' See the checks above for the latest PDF result.'}</b> {(shown ?? a)!.remarks}</p>}{shown?.override && !shown.decided && <p className="why"><b>You accepted it anyway:</b> {shown.override}</p>}</>
            : hist && hist.lastTry.results.length ? <>
              <div className="why status-banner"><div><b>{hist.summary}</b><p className="g">Showing checks from Try {hist.attempts} ({hist.lastTry.model}, {when(hist.lastTry.at)}). The draft was set aside, so these checks are kept for reference.</p></div><div className="row">{hist.lastTry.sha && <button className="b sm" onClick={() => { setTab('doc'); setViewingLast(true); }}>View last draft</button>}{hist.lastTry.sha && <button className="b sm k" onClick={() => retryReview(hist.lastIndex)}>Retry review</button>}</div></div>
              <Checks results={hist.lastTry.results} steps={p.steps} step={s} from={hist.lastTry.from} given={hist.lastTry.given} mine={[]} onRetryReview={hist.lastTry.sha ? () => retryReview(hist.lastIndex) : undefined} you="No version has been approved yet. The draft from this try was set aside." />
            </>
            : <div className="none"><h2>{hist ? hist.summary : 'Not checked yet'}</h2><ul>{[...byProgram(settingsOf(s).format, p.steps.some((x) => x.runs && (s.needs.includes(x.id) || !!s.feedback?.[x.id])), limitOf(s, p.steps, p.wishes?.[id]), s.page, !!s.checker), ...(s.checks ?? [])].map((c) => <li key={c}>{c}</li>)}</ul></div>)
          : tab === 'links' ? <div className="links">
            {!proposed && !working && !queued && !older && !s.lock && s.kind === 'agent' && !s.link &&
              <p><button className="b" onClick={() => void act(() => add())}>Add files to this step</button>
                {draft && <span className="g"> Connecting files requires a new draft. Choose only the inputs this step needs.</span>}</p>}
            <Links title="Made from" none={s.link ? `It comes from ${origin(s)}.` : 'You provide this item.'} steps={p.steps.filter((x) => s.needs.includes(x.id))} onOpen={onOpen} />{s.feedback && <Links title="Feedback" none="" steps={Object.entries(s.feedback).map(([id, n]) => ({ ...p.steps.find((x) => x.id === id)!, name: `${name(id)} · ${n ? 'v' + n : 'First pass'}` }))} onOpen={onOpen} />}<Links title="Used by" none="No step uses it yet." steps={[...users, ...p.steps.filter((x) => x.feedback?.[id] !== undefined).map((x) => ({ ...x, name: '↶ ' + x.name }))]} onOpen={onOpen} />{s.kind === 'agent' && <Links title="It cannot open" none="It can open everything made before it." steps={p.steps.filter((x) => x.id !== id && !s.needs.includes(x.id) && !s.feedback?.[x.id])} onOpen={onOpen} />}{!proposed && <p><button className="b" onClick={onUse}>Add a step that uses this</button></p>}</div>
          : tab === 'if' ? <IfChanged phone={phone} view={view} s={s} built={built} />
          : <>{edits && edits.toReversed().map((n) => <FolderChanges key={n} id={id} n={n} current={now!.n} act={act} />)}
            {roundDrafts && <Rounds key={id} drafts={roundDrafts} project={p} id={id} read={readVersion} save={(note, previous) => app.saveRoundNote(p.id, note, previous)} />}
            {hist && <div className="why status-banner"><div><b>{hist.summary}</b>{execStatus && <p className="g"><b>Execution:</b> {execStatus}</p>}</div>{hist.lastTry.sha && <button className="b sm" onClick={() => { setTab('doc'); setViewingLast(true); }}>View last draft</button>}</div>}{(told.length > 0) && <div className="why told"><b>Every later run is also told:</b><ul>{told.map((w) => <li key={w}>{w} <button className="lk" onClick={() => act(() => app.untell(id, w))}>Take it back</button></li>)}</ul></div>}<table><tbody>{versions.toReversed().map((v) => <tr key={v.n}><td><b>Version {v.n}{v === now ? ', current' : ''}</b><br /><span className="g">{when(v.at)}</span></td><td>{v.origin ? `From ${origin(s)}, version ${v.origin} there${v.model ? `, made by ${v.model}` : ''}` : v.by === 'you' ? 'You' : `${v.model}${v.skill ? ` with the skill ${v.skill.name}` : ''}, ${v.auto ? 'accepted because every check passed, as you set' : v.decided ? `approved by ${v.decided.name} in your place` : 'approved by you'}`}{v.decided && <><br /><span className="g">The reason it claims: {v.decided.why}</span></>}{Object.keys(v.from).length > 0 && <><br /><span className="g">Made from {list(Object.entries(v.from).map(([n, x]) => `${v.feedback?.includes(n) ? '↶ ' : ''}${name(n)} version ${x}`))}</span></>}{v.wishes && <><br /><span className="g">Asked for: {v.wishes.join(' ')}</span></>}{v.override && !v.decided && <><br /><span className="g">A check did not pass. You accepted it: {v.override}</span></>}</td>
            <td><div className="row">{!device && <button className="b sm" onClick={() => act(() => app.show(id, v.n))}>Show version in Finder</button>}
              {v !== now && <><button className="b sm" onClick={() => { setOlder(v.n); setTab('doc'); }}>Read</button><button className="b sm" onClick={() => act(() => app.restore(id, v.n))}>Restore</button></>}</div></td></tr>)}{!versions.length && <tr><td>{hist ? hist.summary : 'No version has been approved yet.'}</td></tr>}</tbody></table><Tries id={id} all={p.tries?.[id] ?? []} steps={p.steps} step={s} hasReplacement={versions.length > 0 || !!a?.sha} onRetryReview={working || queued ? undefined : (i) => retryReview(i)} /></>}
      </div></div>
      {gone ? <div className="ft"><p className={gone.problem ? 'err' : ''}>{gone.problem || <><b>Remove {s.name} from the plan?</b> <span className="g">{users.length > 0 && `${list(users.map((u) => u.name))} would open what it opened. `}{proposed ? 'It is only proposed, so nothing is lost.' : `${again(gone.again)} Only the step is removed from the plan — the files of ${s.name} stay in your folder, and you can put it back under Add a step.`}</span></>}</p><button className="b" onClick={() => setRemoving(false)}>Keep it</button>{!gone.problem && <button className="b k" onClick={() => void act(() => change([{ do: 'remove', id }])).then((ok) => ok && onClose())}>Remove from plan</button>}</div>
        : proposed ? <div className="ft"><p><b>This step is only proposed.</b> <span className="g">Change what you like. Nothing runs until you approve the plan.</span></p><button className="b" onClick={onEdit}>Change this step</button><button className="b k" onClick={onClose}>Back to the plan</button></div>
        : away ? <div className="ft"><p><b>{away === 'edited' ? `${s.file} was changed outside Trellis.` : `${s.file} is no longer in the folder.`}</b> <span className="g">{away === 'edited' ? `Both versions are kept, whichever you choose.${redo.length ? ` With your version, ${again(redo).replace(/ Their.*| Its.*/, '')}` : ''}` : 'Trellis still has it.'}</span></p>{away === 'edited' && <button className="b" onClick={() => act(() => app.putBack(id))}>Keep version {now!.n}</button>}<button className="b k" onClick={() => act(() => (away === 'edited' ? app.useMine(id) : app.putBack(id)))}>{away === 'edited' ? 'Use the changed file' : 'Put it back'}</button></div>
        : newer && !older ? <div className="ft"><p><b>{origin(s)} has a newer version.</b> <span className="g">{again(redo)}</span></p><button className="b" onClick={() => act(() => app.keepLinked(id))}>Keep version {now!.n}</button><button className="b k" onClick={() => act(() => app.renew(id, newer))}>Use the newer version</button></div>
        : writing ? <div className="ft"><p className="g">{draftUrls.length > 0 ? 'Saving will pull details from any new website link automatically, or fetch now to review first.' : again(redo)}</p>{draftUrls.length > 0 && <button className="b" disabled={fetchingLinks} onClick={fetchDraftLinks}>{fetchingLinks ? 'Fetching from link…' : 'Fetch info from link'}</button>}<button className="b" disabled={fetchingLinks} onClick={() => setSaying('')}>Cancel</button><button className="b k" disabled={!words.trim() || words.trim() === text?.trim() || fetchingLinks} onClick={() => { setFetchingLinks(true); void act(() => app.rewrite(id, words)).then((ok) => ok && setSaying('')).finally(() => setFetchingLinks(false)); }}>{fetchingLinks ? 'Saving…' : 'Save changes'}</button></div>
        : old.length || edited || todo.length ? <div className="ft"><p>{old.length ? <><b>{`${list(old.map((x) => x.name))} ${old.length > 1 ? 'are' : 'is'} out of date, because something ${old.length > 1 ? 'they were' : 'it was'} made from changed.`}</b>{shut.length > 0 && <span className="g"> {`${list(shut)} will be unlocked for this, and locked again once the new version is approved.`}</span>}</> : <>{edited && <b>The plan was made before this change.</b>}{todo.length > 0 && <span className="g"> {`Still to do: ${list(todo.map((x) => x.name))}.`}</span>}</>}</p>
          {(old.length > 0 || edited) && <button className={old.length || todo.length ? 'b' : 'b k'} disabled={!!view.thinking} onClick={() => void act(() => app.restart(id, `I have changed ${s.name}. Look at whether the steps after it still fit. If they do not, propose what to change, add or remove. If they do, say so.`)).then((ok) => ok && onClose())}>Update the plan</button>}{(old.length > 0 || todo.length > 0) && <button className="b k" onClick={() => void act(() => app.restart(id, null)).then((ok) => ok && onClose())}>{old.length || edited ? 'Start again' : 'Start'}</button>}</div>
        : s.kind !== 'agent' || older ? null
        : starting || queued ? <div className="ft"><p role="status">{starting ? 'Starting…' : 'Queued. Waiting for inputs or a free slot.'}</p>{queued && !starting && <button className="b" onClick={() => act(() => app.stop(id))}>Do not start it</button>}</div>
        : working ? <div className="ft"><p><b>{nowDoing(a!)}{a!.tryNo > 1 ? `, try ${a!.tryNo} of ${s.tries}` : ''}.</b>{active(a).length > 0 && !s.ideas && <span className="g"> {a!.note}</span>}
        {s.reviews && a!.doing?.filter((d) => d.end).map((d) => <span className="g" key={d.provider + d.model}> · {d.name} {d.end === 'done' ? 'responded' : 'failed'}</span>)}
        {active(a).map((d) => {
          const still = quiet(d);
          return still >= 1 && !d.trouble && <span className="g" key={d.provider + d.model}> · {d.name} has sent no progress update for {still} min. Stopping ends this request. Approved work stays saved.</span>;
        })}{troubles(active(a)).map((x) => <span key={x}> {x}</span>)}{traffic(active(a)) && <span className="g"> · {traffic(active(a))}</span>}{time && <span className="g"> · {time.soon ? <b>{`${long(time.left)} left`}</b> : `${time.gone < 1 ? 'Under 1 min' : long(Math.floor(time.gone))} of ${long(time.of)}`}</span>}</p>
          {s.ideas && a?.state === 'working' && missing && missing.there >= 2 && (!missing.short.length || a.enough) &&
            <button className="b" title="Keep completed ideas and votes. Required checks still run." onClick={() => act(() => app.finishVoting(id, a.id))}>Finish with current votes</button>}
          {time && <button className="b" onClick={() => act(() => app.moreTime(id))}>Add 30 minutes</button>}<button className="b" onClick={() => act(() => app.stop(id))}>Stop</button></div>
        : choosing ? <div className="ft"><p className="g">{draft ? 'This draft is kept under History.' : now ? 'Running it again makes a new draft. This version stays until you approve another.' : ''}</p><button className="b" onClick={() => setSaying('')}>Cancel</button>{canCheckAgain && <button className="b" disabled={starting} title="The text stays as it is" onClick={() => void startOnce(async () => { await change([{ do: 'change', id, set: { checker: choosing.checker, auto: choosing.auto } }]); setSaying(''); await (draft ? app.retryReview(id) : app.recheck(id)); })}>Only check it again</button>}<button className="b k" disabled={starting} onClick={() => void startOnce(async () => { await change([{ do: 'change', id, set: { worker: choosing.worker, checker: choosing.checker, third: choosing.third ?? null, reviewers: choosing.reviewers ?? null, auto: choosing.auto } }]); setSaying(''); await app.go([id]); })}>{starting ? 'Starting…' : 'Run again'}</button></div>
        : saying === 'unlock' ? <div className="ft say-it"><TextBox id="wish" rows={1} label="Why it has to change" value={words} onChange={setWords} placeholder="Why does it have to change? The reason is kept" /><button className="b" onClick={() => setSaying('')}>Cancel</button><button className="b k" disabled={!words.trim()} onClick={() => void act(() => app.unlock(id, words)).then((ok) => { if (ok) { setSaying(''); setWords(''); } })}>Unlock</button></div>
        : saying ? <div className="ft say-it">{marked && saying === 'change' && <div className="mark-ctx"><b>Marked revision · {marked.scopeLabel} ({marked.target.version === 'draft' ? 'draft' : `v${marked.target.version}`})</b>{marked.target.quote && <q title={marked.target.quote}>{marked.target.quote}</q>}<span className="g">Only this marked target will change. Your approved version stays untouched until you approve the new draft.</span></div>}<TextBox id="wish" rows={1} label={saying === 'change' ? (marked ? 'Describe the change for the marked target' : 'What should be different') : 'What was wrong with it'} value={words} onChange={setWords} placeholder={saying === 'change' ? (marked ? `Describe how ${s.worker!.name} should revise only this marked part` : `Tell ${s.worker!.name} what should be different`) : 'What was wrong with it? You can leave this empty. The next try is told'} />
          {saying === 'change' && <div>{!marked && before.length > 0 && <label><input type="checkbox" checked={back !== null} onChange={(e) => setBack(e.target.checked ? [] : null)} /> Change earlier documents instead, so that they agree with this one</label>}
            {back ? <><div className="before" role="group" aria-label="Earlier documents">{before.map((x) => <label key={x.id}><input type="checkbox" checked={back.includes(x.id)} onChange={(e) => setBack(e.target.checked ? [...back, x.id] : back.filter((y) => y !== x.id))} /> {x.name}</label>)}</div><p className="g">You approve each change. Everything made from these documents stays approved.</p></> : <>{!marked && <label><input type="checkbox" checked={standing} onChange={(e) => setStanding(e.target.checked)} /> Keep this instruction for future runs of this step</label>}<label><input type="checkbox" checked={forward !== null} onChange={(e) => setForward(e.target.checked ? words : null)} /> Carry a decision to dependent steps after approval</label>
            {forward !== null && <textarea aria-label="Decision for later writers" placeholder="Enter only the instruction to carry forward" maxLength={2000} value={forward} onChange={(e) => setForward(e.target.value)} />}</>}</div>}
          <button className="b" onClick={() => { setSaying(''); setMarked(null); setWords(''); }}>Cancel</button>{saying === 'change' ? <button className="b k" disabled={!words.trim() || (back ? !back.length : forward !== null && !forward.trim())} onClick={() => void act(() => back ? app.align(id, words, back) : app.revise(id, words, marked?.target, forward?.trim() || undefined, standing && !marked)).then((ok) => { if (ok) { setSaying(''); setMarked(null); setWords(''); } })}>{marked ? 'Revise marked part' : phone ? 'Ask for a change' : 'Send'}</button> : <button className="b k" onClick={() => void act(() => app.discard(id, words)).then((ok) => { if (ok) { setSaying(''); setWords(''); } })}>Set it aside</button>}</div>
        : bringing ? <div className="ft"><p><b>{state === 'away' ? `${WORDS.away}.` : there ? 'Your turn.' : 'You run it.'}</b> <span className="g">The results come in as a draft. The report is written from them, and you approve it.</span></p>{!!which && <button className="b" onClick={() => setApart(false)}>Back</button>}</div>
        : draft ? <div className="ft"><p>{!forYou(view, id) ? <><b>{view.deciding?.step === id ? `${view.deciding.name} is deciding about this.` : 'An AI will decide about this.'}</b> <span className="g">You can still decide first.</span></> : gaveBack ? <><b>{gaveBack.by} left this to you.</b> <span className="g">{gaveBack.why}</span></> : <><b>{verdict!.says}</b> {claimCounts ? <button className="lk" onClick={showFlags}>{claimCounts.unavailable ? 'Evidence unavailable' : `View flagged text · ${claimCounts.total}`}</button> : !!a!.unsupported?.length && <button className="lk" onClick={showFlags}>View flagged text · {a!.unsupported.length}</button>} {(failed.length > 0 || notes.length > 0) && tab !== 'checks' && <button type="button" className="lk" onClick={() => { setTab('checks'); scrRef.current?.scrollTo(0, 0); document.querySelector<HTMLButtonElement>('.sheet [role="tab"][data-name="checks"]')?.focus(); }}>Open checks</button>} {prices && <span className="g"> · {prices.verified} verified prices in {prices.rows.filter((r) => r.group !== undefined).length} request lines{math?.seen && ' · ' + math.seen.compared + ' arithmetic comparisons'}</span>} <span className="g">{failed.length ? brief(list(failed.map((f) => f.check))) : notes.length ? brief(said(notes[0]!)) : s.picks ? `Choose one of the ${s.ideas ? 'ideas' : 'options'}. Later steps will see your choice.` : s.finds ? 'Take out what you do not want. Only the sources you keep can be used.' : verdict!.open ? 'Approval saves this working version with open issues.' : 'It is saved in your folder only when you approve it.'}</span></>}</p>
          {failed.length > 0 && <input className="inp" aria-label="Why you accept it anyway" placeholder="Why you accept it anyway" value={reason} onChange={(e) => setReason(e.target.value)} />}
          {canRetryCurrent && <button className="b" onClick={() => retryReview()}>Retry review</button>}
          {!phone && <><button className="b" onClick={() => setSaying('aside')}>Set aside</button><button className="b" disabled={starting || queued} onClick={run}>{starting ? 'Starting…' : retryPanel ? 'Retry unfinished reviews' : 'Run again'}</button></>}{askForChange}<button className="b k" hidden={!!s.picks} disabled={(failed.length > 0 && !reason.trim()) || (!!s.finds && !keep.length)} onClick={() => void act(() => app.approve(id, a!.sha!, reason, s.finds ? keep : s.reviews ? rulings : null)).then((ok) => ok && !s.finds && onClose())}>{failed.length ? 'Accept anyway' : s.finds ? `Approve ${keep.length} ${keep.length === 1 ? 'source' : 'sources'}` : 'Approve'}</button></div>
        : s.lock && now && !queued ? <div className="ft"><p><b>Approved and locked.</b> <span className="g">{state === 'accepted' ? 'Neither the step nor its result changes until you unlock it.' : 'Something it was made from has changed. Unlock it to do it again.'}</span></p>{fits}<button className="b" onClick={() => setSaying('unlock')}>Unlock</button></div>
        : view.tryable.includes(id) && !a ? <div className="ft"><p><b>{own ? 'This is your own version.' : 'Its checks have changed.'}</b> <span className="g">{own ? 'Nobody has checked it yet. That is up to you.' : 'They can be tried on this version first. If it passes, nothing has to be done again.'}</span></p><button className="b" disabled={starting || queued} onClick={run}>{starting ? 'Starting…' : retryPanel ? 'Retry unfinished reviews' : 'Run again'}</button>{canMark && askForChange}<button className="b k" onClick={() => act(() => app.recheck(id))}>{own ? 'Check my version' : 'Try the new checks'}</button></div>
        : <div className="ft"><p>{state === 'accepted' && a?.state === 'stopped' && now ? <><b>Rerun stopped. Approved version {now.n} is still in use.</b> <span className="g">{a.note}{kept && ` ${s.finds ? SEARCHED : KEPT}`}</span></> : state === 'accepted' && now?.decided ? <><b>{now.decided.name} approved this in your place.</b> <span className="g">{now.decided.why}</span></> : state === 'accepted' ? <><b>Approved.</b> <span className="g">Running it again makes a new draft. This version stays until you approve another.</span></> : state === 'out-of-date' ? <><b>Out of date.</b> <span className="g">Something it was made from has changed.</span></> : a ? <><b>{WORDS[state]}.</b> <span className="g">{a.note}{kept && ` ${s.finds ? SEARCHED : KEPT}`}</span>{state === 'stopped' && now && <span className="g"> The approved version no longer matches the instructions or inputs. <button className="lk" onClick={() => setTab('links')}>Connections</button></span>}</> : hist ? <><b>{hist.summary}.</b> <span className="g">Generating a new draft starts a fresh try; earlier attempts stay in History.</span></> : queued ? <><b>Up next.</b> <span className="g">It starts by itself when what it uses is ready.</span></> : <span className="g">Nothing has run yet.</span>}{state !== 'accepted' && !!s.minutes && <span className="g"> {`Next run limit: up to ${long(s.minutes!)} per try, max ${s.tries} ${s.tries === 1 ? 'try' : 'tries'} per run.`} <button className="lk" onClick={onEdit}>Change</button></span>}</p>
          {fits}{hist?.lastTry.sha && <button className="b" onClick={() => { setTab('doc'); setViewingLast((v) => !v); }}>{viewingLast ? 'Hide last draft' : 'View last draft'}</button>}
          {a && <button className="b" onClick={() => act(() => app.discard(id, ''))}>{now && a.state === 'stopped' ? 'Set aside rerun' : 'Set aside'}</button>}
          {code && !queued && view.states[code.id] === 'accepted' && <button className="b" onClick={() => setApart(true)}>{there ? 'Bring new results' : 'Run it myself'}</button>}
          {short?.canVote && <button className="b" disabled={starting || queued} onClick={() => startOnce(() => app.enough(id))}>Go on with {short.there} ideas</button>}
          {broken && <button className="b k" onClick={() => act(() => app.correct(id))}>Have {code!.name} corrected</button>}
          {now && !queued && askForChange}
          {queued ? <button className="b" onClick={() => act(() => app.stop(id))}>Do not start it</button> : <button className={state === 'accepted' || broken ? 'b' : 'b k'} hidden={there && state !== 'accepted'} disabled={starting} onClick={run}>{starting ? 'Starting…' : startLabel}</button>}</div>}
    </main>
  );
}
const Older = ({ older, setOlder, n }: { older: number | null; setOlder: (n: null) => void; n: number }) => older ? <p className="why">You are reading version {older} of {n}. <button className="lk" onClick={() => setOlder(null)}>Back to the latest</button></p> : null;
const Links = ({ title, none, steps, onOpen }: { title: string; none: string; steps: Step[]; onOpen: (id: string) => void }) => (
  <section><h2>{title}</h2>{steps.map((s) => <button key={s.id} className="chip" onClick={() => onOpen(s.id)}><i className="dot" style={{ background: colorOf(s) }} />{s.name}</button>)}{!steps.length && <p className="g">{none}</p>}</section>
);

/** What a change to this item would mean for everything else. */
function IfChanged({ phone, view, s, built }: { phone: boolean; view: ProjectView; s: Step; built: Set<string> }) {
  const p = view.project, name = (id: string) => p.steps.find((x) => x.id === id)!.name, others = p.steps.filter((x) => x.id !== s.id && x.kind === 'agent'), hit = others.filter((x) => built.has(x.id)), rows = [...hit, ...others.filter((x) => !built.has(x.id))];
  if (!rows.length) return <p className="g">No other step is in this project yet.</p>;
  return <>{(!phone || !hit.length) && <p className="g">{hit.length ? `The dashed strands above show how a change to ${s.name} would spread. Nothing is redone until you start it, and every version is kept.` : `Nothing is made from ${s.name}, so a change to it stays here.`}</p>}
    <table className="ifs"><thead><tr><th>Item</th><th>Effect</th><th>Why</th></tr></thead><tbody>{rows.map((x) => { const by = x.needs.filter((n) => n === s.id || built.has(n)), on = built.has(x.id), done = !!p.versions[x.id]?.length; return <tr key={x.id}><td><i className="dot" style={{ background: colorOf(x) }} /> <b>{x.name}</b></td><td>{on ? (done ? 'Would have to be done again' : 'Would use the changed version') : 'Not affected'}</td><td className="g">{on ? `It is made from ${list(by.map(name))}` : `It does not use ${s.name}`}</td></tr>; })}</tbody></table></>;
}
