import { addInputs } from './InputPicker.tsx';
import { coverage } from '../shared/rounds.ts';
import type { RoundDrafts } from './Rounds.tsx';
import { Activity, createRef, useCallback, useEffect, useMemo, useState } from 'react';
import { previewProject, acceptedExceptions, flagBreakdown, forYou, leftToYou, modelsOf, need, notices, progress, usualOf, warningStepsText } from '../shared/plan.ts';
import type { AgentInfo, Card, Change, Choice, FlagCounts, ProjectView, Provider, Signing, Start, Step, StepSettings, Talk, Usual } from '../shared/types.ts';
import { AllProjects, Bring, projectRowSummary } from './All.tsx';
import { app, away as elsewhere, place, plain } from './bridge.ts';
import { ChatBox, Conversation, PlanCard, Say } from './Chat.tsx';
import { ios } from './ios.ts';
import { Editor, outcome } from './Editor.tsx';
import { Files, Folder } from './Files.tsx';
import { Knot, Logo } from './Logo.tsx';
import { Leave, type Leaving } from './Leave.tsx';
import { back, change as speakIn } from './language.ts';
import { dates, said } from '../shared/words.ts';
import { Menu, type Entry } from './Menu.tsx';
import { NewProject } from './NewProject.tsx';
import { Opening } from './Opening.tsx';
import { describePlace, loadPlace, movePlace, savePlace, type SavedSheet } from './place.ts';
import { coordinatorNoticeScope, miniWeaveVisible, readMiniWeavePref, writeMiniWeavePref } from './review.ts';
import { Settings } from './Settings.tsx';
import { Sheet, type How, type Tab } from './Sheet.tsx';
import { active, activityText, status, teamBreakdown, type Status } from './status.ts';
import { ActivityLog, Notices, type NoticeOpen } from './Tries.tsx';
import type { GraphPosition } from './GraphZoom.tsx';
import { StepList, Weave, type Home } from './Weave.tsx';
import { hue, leads } from '../shared/who.ts';
import { modeOf, Pilot } from './Pilot.tsx';

/** One sheet at a time. */
type Open =
  | { kind: 'step'; id: string; tab?: Tab; how?: How; slide?: number; scroll?: number; jumpToFlag?: boolean; fromNotices?: boolean; remove?: true }
  | { kind: 'edit'; id: string }
  | { kind: 'notices' }
  | { kind: 'activity' }
  | { kind: 'add'; using?: string; preset?: StepSettings }
  | { kind: 'talk'; step?: string }
  | { kind: 'bring' }
  | { kind: 'files' }
  | { kind: 'pilot' }
  | null;

const Gear = () => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="3.2" /><circle cx="12" cy="12" r="6.8" /><path d="M12 2.2v3M12 18.8v3M2.2 12h3M18.8 12h3M5.1 5.1l2.1 2.1M16.8 16.8l2.1 2.1M18.9 5.1l-2.1 2.1M7.2 16.8l-2.1 2.1" /></svg>;
const when = (t: string) => {
  const d = new Date(t), now = new Date();
  const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  return sameDay
    ? d.toLocaleTimeString(dates(), { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleString(dates(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
};

function toSaved(open: Open): SavedSheet | null {
  if (!open) return null;
  if (open.kind === 'step') return { kind: 'step', id: open.id, ...(open.tab ? { tab: open.tab } : {}), ...(open.how ? { how: open.how } : {}), ...(open.slide ? { slide: open.slide } : {}), ...(open.scroll ? { scroll: open.scroll } : {}) };
  // Conversation has its own dedicated toggle in the chat box, so don't overwrite the reading place with it
  if (open.kind === 'notices' || open.kind === 'files' || open.kind === 'pilot' || open.kind === 'activity') return { kind: open.kind };
  return null;
}

// A phone stays in the same layout when rotated or when its keyboard opens.
const phoneQuery = '(max-width: 700px), (max-width: 1000px) and (max-height: 540px)';
function usePhone() {
  const [phone, setPhone] = useState(() => elsewhere && matchMedia(phoneQuery).matches);
  useEffect(() => {
    if (!elsewhere) return;
    const query = matchMedia(phoneQuery);
    const sync = () => setPhone(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);
  return phone;
}

export function App() {
  const phone = usePhone();
  const [was] = useState(back); // the page started again in another language
  const [start, setStart] = useState<Start | null>(null), [agents, setAgents] = useState<AgentInfo[]>([]), [view, setView] = useState<ProjectView | null>(null), [page, setPage] = useState<'project' | 'new' | 'settings' | 'all'>('new'), [all, setAll] = useState<Card[]>([]), [talks, setTalks] = useState<Talk>({ chat: [], thinking: null }), [question, setQuestion] = useState(was?.question ?? ''), [kept, setKept] = useState<Partial<Usual>>({}), [fresh0, setFresh0] = useState(0), [open, setOpen] = useState<Open>(null), [preview, setPreview] = useState<Step[] | null>(null), [ripple, setRipple] = useState<string | null>(null), [error, setError] = useState(''), [opening, setOpening] = useState(!was), [signing, setSigning] = useState<Signing | null>(null);
  // Keep pending notes across sheet and tab changes, only in this open project.
  const roundDrafts = useMemo<RoundDrafts>(() => new Map(), [view?.folder, view?.project.id]);
  const [drafts, setDrafts] = useState<Record<string, string>>(() => was?.drafts ?? {});
  const [beforeSettings, setBeforeSettings] = useState<'project' | 'new' | 'all'>('project');
  const graphPosition = useMemo(() => createRef<GraphPosition>(), [view?.folder, view?.project.id]);
  const [chosenView, setViewMode] = useState<'weave' | 'list'>();
  const viewMode = chosenView ?? (phone ? 'list' : 'weave');
  const [connection, setConnection] = useState<{ from?: string } | null>(null);
  useEffect(() => { setConnection(null); }, [view?.folder, page, open, viewMode]);
  const [miniOpen, setMiniOpen] = useState<boolean>(() => readMiniWeavePref());
  const [switcher, setSwitcher] = useState<{ x: number; y: number } | null>(null);
  const [drawer, setDrawer] = useState<'latest' | 'team' | null>(null);
  const [resumeTick, setResumeTick] = useState(0);
  const toggleMiniWeave = () => setMiniOpen((cur) => { const next = !cur; writeMiniWeavePref(next); return next; });

  const [startError, setStartError] = useState('');
  const begin = useCallback(() => {
    setStart(null);
    setStartError('');
    void app.overall().then(setTalks, () => {});
    void app.usual().then(setKept, () => {});
    void app.start().then((s) => {
      setStart(s);
      setAgents(s.agents);
      setView(s.view);
      setPage(was ? 'settings' : ios && s.view ? 'project' : 'new');
      void app.all().then(setAll, () => {});
    }, (e) => setStartError(plain(e)));
  }, [was]);
  const opened = useCallback(() => setOpening(false), []);
  // A language reload skips the opening animation but still needs to notify the native shell.
  useEffect(() => { if (start && !opening) void ios?.opened().catch(() => {}); }, [start, opening]);
  useEffect(() => {
    const off = app.onChange(setView), offAll = app.onAll(setAll), offTalk = app.onTalk(setTalks), offSign = app.onSigning(setSigning);
    begin();
    return () => { off(); offAll(); offTalk(); offSign(); };
  }, [begin]);
  // files may have been changed in another program while the window was in the background
  useEffect(() => { const look = () => void app.look().then((v) => v && setView(v)).catch((e) => setError(plain(e))); window.addEventListener('focus', look); return () => window.removeEventListener('focus', look); }, []);
  const applyAndRefresh = useCallback(async (f: () => Promise<unknown>) => {
    setError('');
    await f();
    const v = await app.look();
    if (v) setView(v);
  }, []);
  const act = useCallback(async (f: () => Promise<unknown>) => {
    try { await applyAndRefresh(f); return true; }
    catch (e) { setError(plain(e)); return false; }
  }, [applyAndRefresh]);
  const [more, setMore] = useState<{ x: number; y: number } | null>(null), shut = useCallback(() => setMore(null), []);

  const persistCurrent = useCallback((nextOpen: Open, folder?: string, steps?: Step[]) => {
    const f = folder ?? view?.folder, st = steps ?? view?.project.steps;
    const saved = toSaved(nextOpen);
    if (f && st && saved) {
      savePlace(f, { open: saved, label: describePlace(saved, st), at: Date.now() });
      setResumeTick((n) => n + 1);
    }
  }, [view?.folder, view?.project.steps]);

  const show = useCallback((o: Open) => {
    setError('');
    setOpen(o);
    if (o) persistCurrent(o);
  }, [persistCurrent]);
  const close = useCallback(() => { setError(''); setOpen(null); }, []);
  const openStep = useCallback((id: string) => show({ kind: 'step', id }), [show]);

  const restoreFor = (v: ProjectView): Open => {
    const saved = loadPlace(v.folder)?.open;
    if (!saved) return null;
    if (saved.kind === 'step') {
      if (!v.project.steps.some((s) => s.id === saved.id)) return null;
      return { ...saved };
    }
    return { kind: saved.kind };
  };

  const go = (v: ProjectView, restore = false) => {
    setView(v);
    setPage('project');
    setError('');
    setOpen(restore ? restoreFor(v) : null);
  };

  const renameProject = (folder: string, name: string) => void act(async () => {
    const target = await app.renameProject(folder, name);
    if (target === folder) return;
    movePlace(folder, target);
    setDrafts((current) => {
      const prefix = JSON.stringify([folder]).slice(0, -1) + ',';
      const next = JSON.stringify([target]).slice(0, -1) + ',';
      return Object.fromEntries(Object.entries(current).map(([key, text]) =>
        [key.startsWith(prefix) ? next + key.slice(prefix.length) : key, text]));
    });
  });
  const visit = (folder: string, target?: { step?: string; tab?: 'doc' | 'checks'; notices?: boolean }) => void act(async () => {
    if (view && open) persistCurrent(open);
    const v = await app.openAt(folder);
    if (target?.notices) {
      setView(v); setPage('project'); setOpen({ kind: 'notices' });
      persistCurrent({ kind: 'notices' }, v.folder, v.project.steps);
      return;
    }
    if (target?.step && v.project.steps.some((s) => s.id === target.step)) {
      const nextOpen: Open = { kind: 'step', id: target.step, ...(target.tab ? { tab: target.tab } : {}) };
      setView(v); setPage('project'); setOpen(nextOpen);
      persistCurrent(nextOpen, v.folder, v.project.steps);
      return;
    }
    go(v, true);
  });

  const openProject = () => void act(async () => { const v = await app.openProject(); if (v) go(v, true); });
  const usual = usualOf(agents, kept), setUsual = (x: Usual) => void act(async () => { await app.setUsual(x); setKept(x); });
  const [leaving, setLeaving] = useState<Leaving | null>(null), gone = () => { setLeaving(null); setError(''); void Promise.all([app.all(), app.look()]).then(([list, v]) => { setAll(list); setView(v); if (v || page === 'settings') return; close(); setPage(list.length ? 'all' : 'new'); }, (e) => setError(plain(e))); };
  const begins = () => { setError(''); setPage('new'); setFresh0((n) => n + 1); };
  const refresh = () => void act(async () => setAgents(await app.agents())), connect = (x: Provider, how: 'sign-in' | 'computer' | 'off') => act(async () => setAgents(await (how === 'off' ? app.disconnect(x) : app.connect(x, how))));
  const settings = () => {
    setError('');
    if (page === 'settings') {
      setPage(beforeSettings === 'project' && !view ? (all.length ? 'all' : 'new') : beforeSettings);
    } else {
      setBeforeSettings(page);
      setPage('settings');
    }
  };
  const p = view?.project, busy = !!p && Object.values(p.attempts).some((a) => a.state === 'working' || a.state === 'checking');
  const [, tick] = useState(0); useEffect(() => { if (!busy) return; const t = setInterval(() => tick((n) => n + 1), 15_000); return () => clearInterval(t); }, [busy]);

  const dismissSheet = useCallback(() => {
    const step = open?.kind === 'talk' ? open.step : undefined;
    if (!step || !view?.project.steps.some((s) => s.id === step)) return close();
    const saved = loadPlace(view.folder)?.open;
    show(saved?.kind === 'step' && saved.id === step ? saved : { kind: 'step', id: step });
  }, [open, view, show, close]);

  // Consistent Escape dismissal of the topmost panel across the app (UI-12)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('dialog[open]')) return;
      if (switcher) { e.preventDefault(); setSwitcher(null); return; }
      if (more) { e.preventDefault(); setMore(null); return; }
      if (drawer) { e.preventDefault(); setDrawer(null); return; }
      if (connection) { e.preventDefault(); setConnection(null); return; }
      if (page === 'project' && open) { e.preventDefault(); dismissSheet(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [switcher, more, drawer, connection, page, open, dismissSheet]);

  const onSheetState = useCallback((st: { tab: Tab; how: How; slide?: number; scroll?: number }) => {
    if (!view || open?.kind !== 'step') return;
    const saved: SavedSheet = { kind: 'step', id: open.id, tab: st.tab, how: st.how, ...(st.slide ? { slide: st.slide } : {}), ...(st.scroll ? { scroll: st.scroll } : {}) };
    savePlace(view.folder, { open: saved, label: describePlace(saved, view.project.steps), at: Date.now() });
    setResumeTick((n) => n + 1);
  }, [view, open]);

  if (startError) return <div className="app"><main className="page"><div className="cen start">
    <p className="err" role="alert">{startError}</p>
    <button className="b k" onClick={begin}>Try again</button>
  </div></main></div>;
  const curtain = opening && <Opening leave={!!start} onGone={opened} retry={begin} />;
  if (!start) return <div className="app">{curtain}</div>;

  const id = open && 'id' in open ? open.id : undefined;
  const last = p?.chat.findLast((m) => m.who !== 'you'), fresh = !!last && last.at >= (p!.events.at(-1)?.at ?? ''), plan = p?.chat.find((m) => m.plan?.state === 'open'), talk = () => show({ kind: 'talk' });
  const asking = all.filter((c) => c.view && need(c.view)).length;
  const facts: Status | null = view && status(view, openStep, () => show({ kind: 'add' }), (f) => void act(f), () => show({ kind: 'files' }), (stepId) => show({ kind: 'edit', id: stepId })), shown = last?.show && p!.steps.find((s) => s.id === last.show);
  const held = !busy && p?.steps.find((s) => view!.queued.includes(s.id) && s.needs.every((n) => view!.states[n] === 'accepted') && modelsOf(s).some((c) => agents.some((a) => !a.ok && a.provider === c.provider))), away = held && agents.find((a) => !a.ok && modelsOf(held).some((c) => c.provider === a.provider));
  const gaveBack = plan && p!.pilot && leftToYou(p!, plan.id), agreed = p?.pilot?.by ?? [p?.coordinator, usual?.coordinator, usual?.worker, usual?.checker].filter((c): c is Choice => !!c && leads(c.provider));
  const say: Status | null = !view || !facts ? null : held && away ? { text: `${held.name} waits. ${away.note}`, actions: [{ label: 'Open Settings', go: settings, main: true }] } : view.deciding && !view.deciding.step ? facts : view.thinking ? { text: `${view.thinking}…`, actions: facts.actions.filter((a) => a.is === 'stop') }
    : plan && plan === last && (fresh || !p!.steps.some((s) => s.kind === 'agent')) ? { text: gaveBack ? `${gaveBack.by} left the plan to you. ${gaveBack.why}` : last.text, actions: [{ label: 'Not now', go: () => void act(() => app.decide(plan.id, 'no')) }, { label: 'See the details', go: talk }, { label: 'Approve and start', go: () => void act(() => app.decide(plan.id, 'start')), main: true }] }
    : { ...(!fresh ? facts : {}), text: fresh ? last.who === 'app' ? said(last.text) : last.text : facts.text, actions: [...(plan ? [{ label: 'See the proposed plan', go: talk }] : []), ...(fresh && shown && !facts.actions.some((a) => a.is === 'read') ? [{ label: `Open ${shown.name}`, go: () => openStep(shown.id) }] : []), ...facts.actions] };
  const next = plan ? outcome(view!, plan.plan!.changes).steps : null, isNew = !!id && !!next?.some((s) => s.id === id) && !p!.steps.some((s) => s.id === id), proposed = !open || open.kind === 'talk' || isNew ? next : null,
    shape: ProjectView | null = view && next && proposed ? { ...view, project: previewProject(view.project, next), states: { ...Object.fromEntries(next.map((s) => [s.id, 'waiting' as const])), ...view.states } } : view, change = (c: Change[]) => (isNew ? app.amend(plan!.id, c) : app.change(c)), drawn = preview ?? proposed, asked = p?.chat.findLast((m) => m.who === 'you');
  const previewPlaces = proposed ? plan?.plan?.places : undefined;
  const workflowLoops = !ios || !!start.workflowLoops;
  const canConnect = !preview && viewMode === 'weave' && (shape?.project.steps.length ?? 0) > 1;
  const touchControls = phone || (elsewhere && navigator.maxTouchPoints > 0);
  const connecting = canConnect && !!connection;
  const source = connecting && shape?.project.steps.find((s) => s.id === connection.from);
  const adding: Entry[] = [{ label: 'Add a step', go: () => show({ kind: 'add' }) }, ...(all.length > 1 ? [{ label: 'Bring in a result', go: () => show({ kind: 'bring' }) }] : [])];
  const rest: Entry[] = [...(elsewhere ? adding : []),
    ...(!touchControls && canConnect && !connecting ? [{ label: 'Connect', go: () => setConnection({}) }] : []), { label: 'Project folder', go: () => show({ kind: 'files' }) }, { label: 'Activity log', go: () => show({ kind: 'activity' }) }];
  const menu = (at: string | null, home?: Home): Entry[] => {
    const s = p?.steps.find((x) => x.id === at), busyStep = !!s && ['working', 'checking'].includes(view!.states[s.id]!), done = !!s && !!p!.versions[s.id]?.length;
    const places: Entry[] = home ? [null, ...(at ? [{ label: 'Move to its default position', off: !home.one, go: () => home.one!() }] : []), { label: 'Move all to their default positions', off: !home.all, go: () => home.all!() }] : [];
    if (drawn || !s) return [...adding, ...places];
    return [{ label: 'Open', go: () => openStep(s.id) }, { label: 'Rename', text: s.name, off: busyStep, go: (name) => act(() => app.change([{ do: 'change', id: s.id, set: { name } }])) }, ...(s.kind === 'agent' || (s.goal && !done) ? [{ label: 'Edit instructions', off: busyStep, go: () => show({ kind: 'edit', id: s.id }) }] : []), { label: 'Add a step that uses this', go: () => show({ kind: 'add', using: s.id }) }, ...(done && !elsewhere ? [{ label: 'Show in folder', go: () => act(() => app.show(s.id)) }] : []), ...places, null, { label: 'Remove step from plan…', off: busyStep, go: () => show({ kind: 'step', id: s.id, remove: true }) }];
  };

  // UI-03: Separate affected steps with warnings from approved exceptions in project header
  const openWarnings = p ? notices(p, view?.flags).filter((x) => x.kind === 'warning') : [];
  const warnTotals: FlagCounts = openWarnings.reduce<FlagCounts>((acc, x) => ({
    sentences: acc.sentences + (x.flags?.sentences ?? 0),
    numbers: acc.numbers + (x.flags?.numbers ?? 0),
    quotes: acc.quotes + (x.flags?.quotes ?? 0),
    total: acc.total + (x.flags?.total ?? 0),
    ...(acc.conflicts || x.flags?.conflicts ? { conflicts: (acc.conflicts ?? 0) + (x.flags?.conflicts ?? 0) } : {}),
    ...(acc.assumptions || x.flags?.assumptions ? { assumptions: (acc.assumptions ?? 0) + (x.flags?.assumptions ?? 0) } : {}),
  }), { sentences: 0, numbers: 0, quotes: 0, total: 0 });
  const warnBreakdown = said(flagBreakdown(warnTotals));
  const warnLabel = warningStepsText(openWarnings.length);
  const warnTitle = warnBreakdown ? `${openWarnings.length} affected ${openWarnings.length === 1 ? 'step' : 'steps'}: ${warnBreakdown}` : warnLabel;
  const exceptions = p ? acceptedExceptions(p) : [];
  const showMiniWeave = miniWeaveVisible({ open: miniOpen, hasPreview: !!drawn, hasRipple: !!ripple });
  const stepList = shape?.project.steps ?? [];
  const openStepIdx = open?.kind === 'step' ? stepList.findIndex((s) => s.id === open.id) : -1;
  const currentItem = stepList[openStepIdx];
  const peers = stepList.filter((s) => s.kind === currentItem?.kind);
  const runningSteps = p?.steps.filter((s) => ['working', 'checking'].includes(view!.states[s.id]!)) ?? [];
  const prevStep = openStepIdx > 0 ? stepList[openStepIdx - 1]! : null;
  const nextStepItem = openStepIdx >= 0 && openStepIdx + 1 < stepList.length ? stepList[openStepIdx + 1]! : null;

  // UI-06: Saved place for Resume / Overview + Header project switcher menu
  void resumeTick;
  const savedPlace = view ? loadPlace(view.folder) : null;
  const savedSheet = savedPlace?.open && savedPlace.open.kind !== 'talk' ? savedPlace.open : null;
  const canResume = !!savedSheet && (savedSheet.kind !== 'step' || !!p?.steps.some((s) => s.id === savedSheet.id));
  if (phone) rest.push({ label: 'Add files to the project', go: () => act(addInputs) });
  if (phone && canResume && savedSheet) rest.unshift({ label: `Resume: ${savedPlace!.label}`, go: () => setOpen(savedSheet) });
  const switcherItems: Entry[] = [
    ...all.map((c) => {
      const sum = projectRowSummary(c);
      const isCur = view?.folder === c.folder;
      return { label: `${isCur ? '✓ ' : ''}${c.name} — ${sum.badge}`, go: () => (c.view ? visit(c.folder) : openProject()) };
    }),
    ...(all.length ? [null] : []),
    { label: 'All projects', go: () => { setError(''); setPage('all'); } },
    { label: 'New project', go: begins },
  ];

  // UI-11: Dated recent events + Active/Next step team vs Past contributors
  const recentEvents = p ? p.events.slice(-4).toReversed() : [];
  const latestEvent = recentEvents[0] ?? null;
  const { nextStep, nextTeam, pastTeam } = view ? teamBreakdown(view) : { nextStep: null, nextTeam: [], pastTeam: [] };
  const nextIsActive = !!nextStep && !!view && ['working', 'checking'].includes(view.states[nextStep.id]!);
  const teamCount = nextTeam.length + pastTeam.length;
  const teamDots = [...new Map([...nextTeam, ...pastTeam].map((m) => [m.provider, m])).values()];

  const openFromNotices = (stepId: string, opts: NoticeOpen) => {
    show({ kind: 'step', id: stepId, ...(opts.tab ? { tab: opts.tab } : {}), ...(opts.how ? { how: opts.how } : {}), ...(opts.jumpToFlag ? { jumpToFlag: true } : {}), ...(opts.fromNotices ? { fromNotices: true } : {}) });
  };

  const openSlideAlternative = (sourceStep: Step, targetFormat: 'slides' | 'deck' = 'slides') => {
    if (!view || !usual) return;
    const taken = new Set([...view.project.steps, ...view.project.removed].map((x) => x.name.toLowerCase()));
    const base = targetFormat === 'slides' ? 'Editable slides' : 'LaTeX slides';
    let name = base;
    for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${base} ${i}`;
    show({
      kind: 'add',
      preset: {
        name,
        goal: sourceStep.goal || 'Design a clear, presentation-ready talk deck summarizing the study.',
        checks: sourceStep.checks?.length ? [...sourceStep.checks] : ['Each slide makes one clear point', 'It says nothing that the source files do not support'],
        needs: [...sourceStep.needs],
        worker: sourceStep.worker ?? usual.worker,
        checker: sourceStep.checker ?? usual.checker,
        minutes: sourceStep.minutes ?? 0,
        tries: sourceStep.tries ?? 2,
        auto: false,
        skill: null,
        limit: sourceStep.limit ?? { of: 'pages', most: 10 },
        lock: false,
        page: null,
        third: null,
        reviewers: null,
        format: targetFormat,
      },
    });
  };

  const chatStep = open?.kind === 'step' ? open.id : open?.kind === 'talk' ? open.step : undefined;
  // A step and its conversation share a draft. Other steps and projects have their own.
  const chatKey = JSON.stringify([view?.folder, p?.id, chatStep]);
  const draft = drafts[chatKey] ?? '';
  const setDraft = (text: string) => setDrafts((current) => {
    if (text) return { ...current, [chatKey]: text };
    // A send can finish after leaving this chat and typing a new message.
    if (current[chatKey] !== draft) return current;
    const next = { ...current };
    delete next[chatKey];
    return next;
  });
  const sheet = view && open && (id && !shape!.project.steps.some((s) => s.id === id) ? null
    : open.kind === 'step' ? <Sheet key={id} roundDrafts={workflowLoops ? roundDrafts : undefined} phone={phone} onTalk={() => show({ kind: 'talk', step: open.id })} at={open.tab} initialHow={open.how} initialSlide={open.slide} initialScroll={open.scroll} jumpToFlag={open.jumpToFlag} fromNotices={open.fromNotices} onBackToNotices={() => show({ kind: 'notices' })} onStateChange={onSheetState} remove={open.remove} view={shape!} agents={agents} change={change} proposed={isNew} id={id!} act={act} onPreview={setPreview} onRipple={setRipple} onOpen={openStep} onEdit={() => show({ kind: 'edit', id: id! })} onUse={() => show({ kind: 'add', using: id! })} onMakeEditableSlides={usual ? () => { const cur = shape!.project.steps.find((s) => s.id === id); if (cur) openSlideAlternative(cur, 'slides'); } : undefined} onClose={close} />
    : open.kind === 'notices' ? <Notices view={view} onOpen={openFromNotices} onClose={close} />
    : open.kind === 'activity' ? <ActivityLog view={view} onClose={close} />
    : open.kind === 'pilot' ? <Pilot view={view} by={agreed} act={act} onOpen={openStep} onClose={close} />
    : open.kind === 'files' ? <Files onLeave={() => setLeaving({ folder: view.folder, name: p!.name })} view={view} act={act} onOpen={openStep} onClose={close} />
    : open.kind === 'bring' ? <Bring all={all} view={view} act={act} onClose={close} />
    : open.kind === 'talk' ? <Conversation chat={p!.chat} thinking={view.thinking} empty="Nothing has been said yet. The coordinator can plan the work, explain results, and start or stop steps. Only you can approve, or the AI you let decide." onClose={dismissSheet}>
      {(m) => <>{m.plan && <PlanCard view={view} message={m} act={act} onDone={close} onOpen={openStep} />}{m.show && p!.steps.some((s) => s.id === m.show) && <button className="b sm" onClick={() => openStep(m.show!)}>Open {p!.steps.find((s) => s.id === m.show)!.name}</button>}</>}</Conversation>
    : <Editor key={id ?? ('preset' in open && open.preset ? `add-${open.preset.format}-${open.preset.name}` : 'add')} change={change} view={shape!} agents={agents} usual={usual} id={id ?? null} using={'using' in open ? open.using : undefined} preset={'preset' in open ? open.preset : undefined} proposed={isNew} onCreateOtherSlideFormat={usual ? (src) => openSlideAlternative(src, /\.slides\.json$/i.test(src.file) ? 'deck' : 'slides') : undefined} act={act} onPreview={setPreview} onClose={() => show(id ? { kind: 'step', id } : null)} />);
  const noticeScope = say ? coordinatorNoticeScope({ hasSheet: !!sheet, openStepId: open?.kind === 'step' ? open.id : null, statusStepId: say.stepId, statusStepName: say.stepName }) : null;

  // Keep the phone composer outside the scrolling project and its step list.
  const dock = !!ios && phone;
  const conversation = open?.kind === 'talk';
  const openChat = chatStep ? () => show({ kind: 'talk', step: chatStep }) : talk;
  const chat = view && <ChatBox key={chatKey}
    thinking={!!view.thinking}
    hint={chatStep ? `Ask about ${shape!.project.steps.find((s) => s.id === chatStep)?.name ?? 'this'}, or say what to change` : dock ? 'Message the coordinator…' : elsewhere ? 'Ask the coordinator, or say what to change' : 'Ask the coordinator, or hold right ⌥ to talk'}
    draft={draft} onDraft={setDraft} act={act}
    onSend={() => app.say(draft, chatStep ?? null)} onStop={() => app.hush()}
    onAdd={dock || !phone || conversation ? async () => { await addInputs(); } : undefined}
    onTalk={conversation ? dismissSheet : openChat} talking={conversation}
  />;
  const listView = !sheet && viewMode === 'list' && shape && <StepList phone={phone} view={shape} onOpen={openStep} />;
  const switchButton = p && <button className="nav switcher" aria-pressed={page === 'project'} aria-haspopup="menu" aria-expanded={!!switcher} title="Switch project" onClick={(e) => {
      if (page !== 'project') { setPage('project'); return; }
      const r = e.currentTarget.getBoundingClientRect();
      setSwitcher(switcher ? null : { x: r.left, y: r.bottom + 4 });
    }}><span>{p.name}</span><svg className="caret" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></button>;

  const keepNew = page === 'settings' && beforeSettings === 'new';
  return (
    <div className="app" data-phone={phone || undefined}>{curtain}{leaving && <Leave {...leaving} onClose={() => setLeaving(null)} onGone={gone} />}
      <header className="top"><button className="logo" title="New project" aria-pressed={page === 'new'} onClick={begins}><Logo /><span>Trellis</span></button>
        {all.length > 0 && <button className="nav every" aria-pressed={page === 'all'} onClick={() => { if (view && open) persistCurrent(open); setError(''); setPage('all'); }}>All projects{asking > 0 && <span className="cnt" title={`${asking} pending approval`}>{asking}</span>}</button>}
        {(!phone || page !== 'project') && switchButton}
        {!phone && p && page === 'project' && (open || canResume) && <span className="place-nav" role="group" aria-label="Project navigation">
          {open && <button className="nav sm-nav" onClick={close}>Overview</button>}
          {!open && canResume && <button className="nav sm-nav resume-btn" title={`Resume ${savedPlace!.label}`} onClick={() => { if (savedSheet) setOpen({ ...savedSheet }); }}><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5" /><path d="M20 20v-7a4 4 0 0 0-4-4H4" /></svg><span>Resume: {savedPlace!.label}</span></button>}
        </span>}
        <span className="sp" /><button className="nav sm-nav here open-proj" aria-label="Open project from folder" title="Open another project folder" onClick={openProject}><Folder /><span>Open project</span></button>
        {ios && <button className="gear connection" aria-label="Mac connection" title="Mac connection" onClick={() => void ios?.connection()}>
          <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="2" y="4" width="20" height="14" rx="2" /><path d="M12 18v3M8 21h8" /></svg>
        </button>}
        <button className="gear" aria-label="Settings" title="Settings" aria-pressed={page === 'settings'} onClick={settings}><Gear /></button></header>
      {switcher && <Menu {...switcher} className="project-menu" name="Switch project" items={switcherItems} onClose={() => setSwitcher(null)} />}

      {page === 'settings' && <Settings begin={was ? 'look' : 'agents'} onLanguage={(tag) => speakIn(tag, { drafts, question })} view={view} all={all} onList={setAll} agents={agents} usual={usual} onUsual={setUsual} act={act} error={error} onRefresh={refresh} onAgents={setAgents} signing={signing} onConnect={connect} onOpen={openProject} onGo={(v) => go(v, true)} onLeave={setLeaving} count={all.length} />}
      {page === 'settings' && !keepNew ? null : page === 'all' ? <AllProjects onRename={renameProject} all={all} talk={talks} draft={question} onDraft={setQuestion} act={act} error={error} onList={setAll} onOpen={visit} onFind={openProject} onLeave={setLeaving} /> :
      page === 'new' || keepNew || !view || !p || !say ? <Activity mode={keepNew ? 'hidden' : 'visible'}>
        {start.lost && !view && <p className="lost" role="alert">Your last project was in {place(start.lost)}, but that folder is not there now. If you moved it, press the folder at the top and choose its new place.</p>}
        {error && <p className="err lost" role="alert">{error}</p>}
        <NewProject agents={agents} coordinator={usual?.coordinator} asked={fresh0} onMade={(v) => go(v, false)} onOpen={openProject} onAgents={refresh} onSettings={settings} />
      </Activity> : <><div className={phone && !sheet ? 'phone-overview' : 'workspace'} key={view.folder}>
        {!sheet && <div className="goalrow">
          <div className="ttl-row">
            <span aria-hidden="true" />
            <div className="ttl">
              <h1>{phone ? switchButton : p.name}</h1>
              <button className="ib" aria-label="More for this project" title="More for this project" aria-haspopup="menu" aria-expanded={!!more} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMore({ x: r.left, y: r.bottom + 4 }); }}>⋯</button>
            </div>
            <div className="map-tools">
              <div className="seg view-toggle" role="group" aria-label="Graph or list view">
                <button aria-pressed={viewMode === 'weave'} onClick={() => setViewMode('weave')}>Weave</button>
                <button aria-pressed={viewMode === 'list'} onClick={() => setViewMode('list')}>List</button>
              </div>
              {touchControls && canConnect && <button className="connect-mode" aria-pressed={connecting} onClick={() => setConnection(connecting ? null : {})}>
                <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                  <path d="M8 6l2.5-2.5a4.25 4.25 0 0 1 6 6L14 12M6 8l-2.5 2.5a4.25 4.25 0 0 0 6 6L12 14M7 13l6-6" />
                </svg>Connect
              </button>}
            </div>
          </div>
          {!connecting && <div className="meta-bar" aria-label="Project status">
            <span className="meta-progress">{progress(p.steps, view.states, next)}</span>
            {p.steps.filter((s) => s.reviews).flatMap((panel) => Object.entries(panel.feedback ?? {}).map(([id, n]) =>
              n > 0 && p.versions[panel.id]?.length && p.versions[panel.id]?.at(-1)?.from[id] !== n ?
                <button className="meta-pill warn-pill" key={panel.id + id} onClick={() => openStep(id)}>
                  {panel.name} · {p.steps.find((s) => s.id === id)?.name} v{n} · Pending review
                </button> : null))}
            {coverage(p).map(({ doc, panel, current, used, explicit }) =>
              <button key={panel.id + '/' + doc.id} className={'meta-pill' + (used !== current ? ' warn-pill' : '')} onClick={() => openStep(doc.id)}>
                {panel.name} · {explicit ? 'Reviewed' : 'Used'} {doc.name} v{used}{used !== current && <> · Current v{current}</>}
              </button>)}
            {proposed && plan && proposed.filter((s) => s.finds).map((search) => {
              const inputs = proposed.filter((s) => s.kind === 'you' && !!p.versions[s.id]?.length && s.id !== 'question');
              const excluded = inputs.filter((s) => !search.needs.includes(s.id));
              return inputs.length > 0 && <span key={search.id}>
                <button className={excluded.length ? 'meta-pill warn-pill' : 'meta-pill'} popoverTarget={'access-' + search.id}>{search.name} · {inputs.length - excluded.length}/{inputs.length} files</button>
                <span className="access-panel" popover="auto" id={'access-' + search.id}>
                  <b>Files available to {search.name}</b>
                  <span>Only selected files can be opened by this step. Use public terms in searches.</span>
                  {inputs.map((file) => <label key={file.id}><input type="checkbox" checked={search.needs.includes(file.id)} onChange={(e) => {
                    const needs = e.target.checked ? [...search.needs, file.id] : search.needs.filter((id) => id !== file.id);
                    void act(() => app.amend(plan.id, [{ do: 'change', id: search.id, set: { needs } }]));
                  }} /> {file.name}</label>)}
                  <button className="b sm" popoverTarget={'access-' + search.id} popoverTargetAction="hide">Done</button>
                </span>
              </span>;
            })}
            {runningSteps.length === 1 && <button className="meta-pill" onClick={() => openStep(runningSteps[0]!.id)}>Running · {runningSteps[0]!.name}</button>}
            {runningSteps.length > 1 && <>
              <button className="meta-pill" popoverTarget="running-steps">{runningSteps.length} running</button>
              <span id="running-steps" className="access-panel" popover="auto">
                {runningSteps.map((s) => <button key={s.id} className="b" popoverTarget="running-steps" popoverTargetAction="hide" onClick={() => openStep(s.id)}>{s.name}</button>)}
              </span>
            </>}
            {!elsewhere && view.folderEdits && <button className="meta-pill warn-pill" onClick={() => show({ kind: 'step', id: Object.keys(view.folderEdits!)[0]!, tab: 'history' })}>Version files changed</button>}
            {view.submission && view.states[view.submission.step] === 'accepted' && <button className={view.submission.blocked ? 'meta-pill warn-pill' : 'meta-pill'} onClick={() => show({ kind: 'notices' })}>{view.submission.blocked ? 'Submission blocked' : 'Submission review'}</button>}
            {openWarnings.length > 0 && <button className="meta-pill warn-pill" title={warnTitle} onClick={() => show({ kind: 'notices' })}>{warnLabel}</button>}
            {exceptions.length > 0 && <button className="meta-pill" onClick={() => show({ kind: 'notices' })}>{exceptions.length} approved {exceptions.length === 1 ? 'exception' : 'exceptions'}</button>}
            <span className="meta-approval"><span className="mode-pill">{modeOf(p)}</span><button className="lk" onClick={() => show({ kind: 'pilot' })}>Change approval mode</button></span>
          </div>}
        </div>}
        {more && <Menu {...more} name={p.name} items={rest} onClose={shut} />}
        {!phone && sheet && <div className="band-bar" role="region" aria-label="Pipeline navigation">
          <div className="band-left">
            <button type="button" className="band-toggle" aria-expanded={showMiniWeave} aria-controls="mini-weave-panel" onClick={toggleMiniWeave}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={showMiniWeave ? 'm18 15-6-6-6 6' : 'm6 9 6 6 6-6'} /></svg>
              <span>{showMiniWeave ? 'Hide pipeline map' : 'Show pipeline map'}</span>
            </button>
            <span className="band-ctx g">{currentItem ? `${currentItem.kind === 'agent' ? 'Step' : 'Input'} ${peers.indexOf(currentItem) + 1} of ${peers.length} · ` : ''}{progress(p.steps, view.states, next)}</span>
          </div>
          <div className="band-right">
            {openWarnings.length > 0 && open?.kind !== 'notices' && <button type="button" className="meta-pill warn-pill" title={warnTitle} onClick={() => show({ kind: 'notices' })}>{warnLabel}</button>}
            {openStepIdx >= 0 && <span className="band-nav" role="group" aria-label="Adjacent steps">
              <button type="button" className="band-step-btn" disabled={!prevStep} title={prevStep ? `Previous step: ${prevStep.name}` : 'No previous step'} onClick={() => prevStep && openStep(prevStep.id)}>← {prevStep ? prevStep.name : 'Previous'}</button>
              <button type="button" className="band-step-btn" disabled={!nextStepItem} title={nextStepItem ? `Next step: ${nextStepItem.name}` : 'No next step'} onClick={() => nextStepItem && openStep(nextStepItem.id)}>{nextStepItem ? nextStepItem.name : 'Next'} →</button>
            </span>}
          </div>
        </div>}
        {listView ? !phone && listView
          : (!sheet || (!phone && showMiniWeave)) && <div id={sheet ? 'mini-weave-panel' : undefined} className={sheet ? 'band-panel' : 'map-host'}><Weave workflowLoops={workflowLoops} graphPosition={graphPosition} key={JSON.stringify([view.folder, proposed && plan?.id])} places={previewPlaces === undefined ? p.places : previewPlaces ?? undefined} menu={preview ? undefined : menu}
            onConnect={sheet || preview ? undefined : (c) => applyAndRefresh(() => proposed ? app.amend(plan!.id, [c]) : app.change([c]))}
            connectMode={connecting && !sheet ? { from: source ? source.id : undefined, pick: (from) => setConnection({ from }), done: () => setConnection(null) } : undefined}
            onMove={phone || sheet || preview || connecting ? undefined : (x) => act(() => app.arrange(x, proposed ? plan!.id : undefined))} steps={drawn ?? p.steps} before={drawn ? p.steps : undefined} states={shape!.states} outside={view.outside} queued={view.queued} versions={shape!.project.versions} attempts={shape!.project.attempts} tries={shape!.project.tries} decided={p.steps.filter((s) => ['needs-you', 'your-turn'].includes(view.states[s.id]!) && !forYou(view, s.id)).map((s) => s.id)} busy={Object.fromEntries(Object.values(p.attempts).map((a) => [a.step, active(a).map((d) => d.name).join(', ')]))} offers={view.offers} ripple={ripple} selected={id} band={!!sheet} onOpen={(x) => show(x === id ? null : { kind: 'step', id: x })} /></div>}
        {sheet}
        {phone && sheet && (dock || !conversation) ? (error && <p className="err lost" role="alert">{error}</p>) :
        <footer className={sheet ? 'foot solo' : 'foot'}>
          <div className="mid">
            {(error || (open?.kind !== 'talk' && !(sheet && open?.kind === 'step' && say.stepId === open.id && !plan && !view.thinking && !view.deciding))) && <div className={`msg${!sheet && say.actions.length > 2 ? ' below' : ''}${sheet && !fresh && !view.thinking && !error && noticeScope?.scope !== 'other-step' ? ' quiet' : ''}`}><Knot busy={busy || !!view.thinking} /><div role="status">{sheet && !(fresh && last?.who !== 'app') && noticeScope?.badge && <span className={`coord-scope scope-${noticeScope.scope}`}>{noticeScope.badge}</span>}{(fresh || view.thinking) && !sheet && asked && <p className="g one">You: {asked.text}</p>}{open?.kind !== 'talk' && <Say text={say.text} short={!!sheet} onMore={talk} />}{error && !say.text.includes(error) && <p className="err" role="alert">{error}</p>}</div>{!sheet ? <div className="row">{say.actions.map((a) => <button key={a.label} className={a.main ? 'b k' : 'b'} onClick={a.go}>{a.label}</button>)}</div> : plan && open?.kind === 'step' && !isNew ? <div className="row"><button className="b k" onClick={talk}>See the proposed plan</button></div> : noticeScope?.jumpStepId && noticeScope.jumpLabel ? <div className="row coord-jump"><button type="button" className="b sm" onClick={() => openStep(noticeScope.jumpStepId!)}>{noticeScope.jumpLabel}</button></div> : null}</div>}
            {!dock && chat}
            {!sheet && <div className="foot-sec">
              <div className="foot-bar" role="group" aria-label="Project details">
                <button type="button" className="foot-trig" aria-expanded={drawer === 'latest'} aria-controls="panel-latest" onClick={() => setDrawer((d) => (d === 'latest' ? null : 'latest'))}>
                  <i className="dot" style={{ background: latestEvent ? hue(latestEvent.who) : 'var(--line)' }} />
                  <b>Latest activity</b>
                  <span className="g">{latestEvent ? `${said(activityText(latestEvent.what))} · ${when(latestEvent.at)}` : 'No activity yet'}</span>
                  {p.events.length > 0 && <em className="foot-cnt">{p.events.length}</em>}
                </button>
                <button type="button" className="foot-trig" aria-expanded={drawer === 'team'} aria-controls="panel-team" onClick={() => setDrawer((d) => (d === 'team' ? null : 'team'))}>
                  {teamDots.length > 0 && <span className="foot-dots" aria-hidden="true">{teamDots.slice(0, 3).map((m) => <i key={m.provider} className="dot" style={{ background: hue(m.provider) }} />)}</span>}
                  <b>Contributors</b>
                  {teamCount > 0 && <em className="foot-cnt">{teamCount}</em>}
                </button>
              </div>
              {drawer === 'latest' && <section id="panel-latest" className="foot-panel" role="region" aria-label="Latest activity">
                <div className="side-head"><h2>Latest activity</h2><div className="row">{p.events.length > 0 && <button type="button" className="lk" onClick={() => { setDrawer(null); show({ kind: 'activity' }); }}>Full activity log</button>}<button type="button" className="x" aria-label="Close latest activity" onClick={() => setDrawer(null)}>×</button></div></div>
                {recentEvents.length > 0 ? <ul className="latest-list">{recentEvents.map((e, i) => <li key={e.at + i}><i className="dot" style={{ background: hue(e.who) }} /><span>{said(activityText(e.what))}</span><time className="g" title={new Date(e.at).toLocaleString(dates())}>{when(e.at)}</time></li>)}</ul> : <p className="g">No activity yet.</p>}
              </section>}
              {drawer === 'team' && <section id="panel-team" className="foot-panel" role="region" aria-label="Contributors">
                <div className="side-head"><h2>{nextTeam.length > 0 ? `${nextIsActive ? 'Active step' : 'Next step team'}${nextStep ? ` · ${nextStep.name}` : ''}` : 'Contributors'}</h2><button type="button" className="x" aria-label="Close contributors" onClick={() => setDrawer(null)}>×</button></div>
                {nextTeam.length > 0 && <div className="panel-team">{nextTeam.map((m) => <p key={`n-${m.name}`}><i className="dot" style={{ background: hue(m.provider) }} /><span>{m.name}: {m.what}</span></p>)}</div>}
                {pastTeam.length > 0 && <>{nextTeam.length > 0 && <h3 className="subhead">Past contributors</h3>}<div className="panel-team">{pastTeam.map((m) => <p key={`p-${m.name}`}><i className="dot" style={{ background: hue(m.provider) }} /><span>{m.name}: {m.what}</span></p>)}</div></>}
                {teamCount === 0 && <p className="g">No contributors yet.</p>}
              </section>}
            </div>}
          </div>
        </footer>}
        {phone && listView}
      </div>
      {dock && (!sheet || conversation || open?.kind === 'step') && <footer className="foot chat-dock">{chat}</footer>}
      </>}
    </div>
  );
}
