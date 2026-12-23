import { useCallback, useEffect, useState } from 'react';
import { counted, forYou, leftToYou, modelsOf, need, notices, progress, usualOf } from '../shared/plan.ts';
import type { AgentInfo, Card, Change, Choice, ProjectView, Provider, Signing, Start, Step, Talk, Usual } from '../shared/types.ts';
import { AllProjects, Bring } from './All.tsx';
import { app, away as elsewhere, place, plain } from './bridge.ts';
import { ChatBox, Conversation, PlanCard, Say } from './Chat.tsx';
import { Editor, outcome } from './Editor.tsx';
import { Files, Folder } from './Files.tsx';
import { Knot, Logo } from './Logo.tsx';
import { Leave, type Leaving } from './Leave.tsx';
import { back, change as speakIn } from './language.ts';
import { said } from '../shared/words.ts';
import { NewProject } from './NewProject.tsx';
import { Opening } from './Opening.tsx';
import { Settings } from './Settings.tsx';
import { Sheet } from './Sheet.tsx';
import { active, status, team, type Status } from './status.ts';
import { Notices } from './Tries.tsx';
import { Weave } from './Weave.tsx';
import './screens.css';
import { hue, leads } from '../shared/who.ts';
import { Pilot } from './Pilot.tsx';

/** One sheet at a time. */
type Open = { kind: 'step' | 'edit'; id: string; tab?: 'checks' } | { kind: 'notices' } | { kind: 'add'; using?: string } | { kind: 'talk' } | { kind: 'bring' } | { kind: 'files' } | { kind: 'pilot' } | null;

const Gear = () => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="3.2" /><circle cx="12" cy="12" r="6.8" /><path d="M12 2.2v3M12 18.8v3M2.2 12h3M18.8 12h3M5.1 5.1l2.1 2.1M16.8 16.8l2.1 2.1M18.9 5.1l-2.1 2.1M7.2 16.8l-2.1 2.1" /></svg>;


export function App() {
  const [was] = useState(back); // the page started again in another language
  const [start, setStart] = useState<Start | null>(null), [agents, setAgents] = useState<AgentInfo[]>([]), [view, setView] = useState<ProjectView | null>(null), [page, setPage] = useState<'project' | 'new' | 'settings' | 'all'>('new'), [all, setAll] = useState<Card[]>([]), [talks, setTalks] = useState<Talk>({ chat: [], thinking: null }), [question, setQuestion] = useState(was?.question ?? ''), [kept, setKept] = useState<Partial<Usual>>({}), [fresh0, setFresh0] = useState(0), [open, setOpen] = useState<Open>(null), [preview, setPreview] = useState<Step[] | null>(null), [ripple, setRipple] = useState<string | null>(null), [error, setError] = useState(''), [draft, setDraft] = useState(was?.draft ?? ''), [opening, setOpening] = useState(!was), [signing, setSigning] = useState<Signing | null>(null);
  const begin = useCallback(() => { setStart(null); void app.start().then((s) => { setStart(s); setAgents(s.agents); setView(s.view); setPage(was ? 'settings' : 'new'); void app.all().then(setAll, () => {}); }); }, []);
  const opened = useCallback(() => setOpening(false), []);
  useEffect(() => { const off = app.onChange(setView), offAll = app.onAll(setAll), offTalk = app.onTalk(setTalks), offSign = app.onSigning(setSigning); void app.overall().then(setTalks); void app.usual().then(setKept); begin(); return () => { off(); offAll(); offTalk(); offSign(); }; }, [begin]);
  // files may have been changed in another program while the window was in the background
  useEffect(() => { const look = () => void app.look().then((v) => v && setView(v)).catch((e) => setError(plain(e))); window.addEventListener('focus', look); return () => window.removeEventListener('focus', look); }, []);
  const act = useCallback(async (f: () => Promise<unknown>) => { setError(''); try { await f(); const v = await app.look(); if (v) setView(v); return true; } catch (e) { setError(plain(e)); return false; } }, []);
  const show = useCallback((o: Open) => { setError(''); setOpen(o); }, []), close = () => show(null), openStep = (id: string) => show({ kind: 'step', id });
  const go = (v: ProjectView) => { setView(v); setPage('project'); show(null); };
  const visit = (folder: string, step?: string) => void act(async () => { const v = await app.openAt(folder); go(v); if (step && v.project.steps.some((s) => s.id === step)) openStep(step); });
  const openProject = () => void act(async () => { const v = await app.openProject(); if (v) go(v); });
  const usual = usualOf(agents, kept), setUsual = (x: Usual) => void act(async () => { await app.setUsual(x); setKept(x); });
  /** Also when the page is already there: the cursor goes to the question. */
  const [leaving, setLeaving] = useState<Leaving | null>(null), gone = () => { setLeaving(null); setError(''); void Promise.all([app.all(), app.look()]).then(([list, v]) => { setAll(list); setView(v); if (v || page === 'settings') return; show(null); setPage(list.length ? 'all' : 'new'); }, (e) => setError(plain(e))); };
  const begins = () => { setError(''); setPage('new'); setFresh0((n) => n + 1); };
  const refresh = () => void act(async () => setAgents(await app.agents())), connect = (x: Provider, how: 'sign-in' | 'computer' | 'off') => act(async () => setAgents(await (how === 'off' ? app.disconnect(x) : app.connect(x, how)))), settings = () => { setError(''); setPage('settings'); };
  const curtain = opening && <Opening leave={!!start} onGone={opened} retry={begin} />;
  if (!start) return <div className="app">{curtain}</div>;

  const p = view?.project, busy = !!p && Object.values(p.attempts).some((a) => a.state === 'working' || a.state === 'checking'), id = open && 'id' in open ? open.id : undefined;
  // the coordinator's last words stand here until something newer happens in the project
  const last = p?.chat.findLast((m) => m.who !== 'you'), fresh = !!last && last.at >= (p!.events.at(-1)?.at ?? ''), plan = p?.chat.find((m) => m.plan?.state === 'open'), talk = () => show({ kind: 'talk' });
  const asking = all.filter((c) => c.view && need(c.view)).length;
  const facts: Status | null = view && status(view, openStep, () => show({ kind: 'add' }), (f) => void act(f)), shown = last?.show && p!.steps.find((s) => s.id === last.show);
  const held = !busy && p?.steps.find((s) => view!.queued.includes(s.id) && s.needs.every((n) => view!.states[n] === 'accepted') && modelsOf(s).some((c) => agents.some((a) => !a.ok && a.provider === c.provider))), away = held && agents.find((a) => !a.ok && modelsOf(held).some((c) => c.provider === a.provider));
  const gaveBack = plan && p!.pilot && leftToYou(p!, plan.id), agreed = p?.pilot?.by ?? [p?.coordinator, usual?.coordinator, usual?.worker, usual?.checker].filter((c): c is Choice => !!c && leads(c.provider));
  const say: Status | null = !view || !facts ? null : held && away ? { text: `${held.name} waits. ${away.note}`, actions: [{ label: 'Open Settings', go: settings, main: true }] } : view.deciding && !view.deciding.step ? facts : view.thinking ? { text: `${view.thinking}…`, actions: facts.actions.filter((a) => a.is === 'stop') }
    : plan && plan === last && (fresh || !p!.steps.some((s) => s.kind === 'agent')) ? { text: gaveBack ? `${gaveBack.by} left the plan to you. ${gaveBack.why}` : last.text, actions: [{ label: 'Not now', go: () => void act(() => app.decide(plan.id, 'no')) }, { label: 'See the details', go: talk }, { label: 'Approve and start', go: () => void act(() => app.decide(plan.id, 'start')), main: true }] }
    : { text: fresh ? last.who === 'app' ? said(last.text) : last.text : facts.text, actions: [...(plan ? [{ label: 'See the proposed plan', go: talk }] : []), ...(fresh && shown && !facts.actions.some((a) => a.is === 'read') ? [{ label: `Open ${shown.name}`, go: () => openStep(shown.id) }] : []), ...facts.actions] };
  const next = plan ? outcome(view!, plan.plan!.changes).steps : null, isNew = !!id && !!next?.some((s) => s.id === id) && !p!.steps.some((s) => s.id === id), proposed = !open || open.kind === 'talk' || isNew ? next : null, // as if the proposal were real
    shape: ProjectView | null = view && next && proposed ? { ...view, project: { ...view.project, steps: next }, states: { ...Object.fromEntries(next.map((s) => [s.id, 'waiting' as const])), ...view.states } } : view, change = (c: Change[]) => (isNew ? app.amend(plan!.id, c) : app.change(c)), drawn = preview ?? proposed, asked = p?.chat.findLast((m) => m.who === 'you');
  const agentSteps = p?.steps.filter((s) => s.kind === 'agent') ?? [], left = p ? counted(notices(p)) : '';
  const sheet = view && open && (id && !shape!.project.steps.some((s) => s.id === id) ? null // it was removed
    : open.kind === 'step' ? <Sheet key={id} at={'tab' in open ? open.tab : undefined} view={shape!} change={change} proposed={isNew} id={id!} act={act} onPreview={setPreview} onRipple={setRipple} onOpen={openStep} onEdit={() => show({ kind: 'edit', id: id! })} onUse={() => show({ kind: 'add', using: id! })} onClose={close} />
    : open.kind === 'notices' ? <Notices view={view} onOpen={(x, tab) => show({ kind: 'step', id: x, tab })} onClose={close} />
    : open.kind === 'pilot' ? <Pilot view={view} by={agreed} act={act} onOpen={openStep} onClose={close} />
    : open.kind === 'files' ? <Files onLeave={() => setLeaving({ folder: view.folder, name: p!.name })} view={view} act={act} onOpen={openStep} onClose={close} />
    : open.kind === 'bring' ? <Bring all={all} view={view} act={act} onClose={close} />
    : open.kind === 'talk' ? <Conversation chat={p!.chat} thinking={view.thinking} empty="Nothing has been said yet. The coordinator can plan the work, explain results, and start or stop steps. Only you can approve, or the AI you let decide." onClose={close}>
      {(m) => <>{m.plan && <PlanCard view={view} message={m} act={act} onDone={close} onOpen={openStep} />}{m.show && p!.steps.some((s) => s.id === m.show) && <button className="b sm" onClick={() => openStep(m.show!)}>Open {p!.steps.find((s) => s.id === m.show)!.name}</button>}</>}</Conversation>
    : <Editor key={id ?? 'add'} change={change} view={shape!} agents={agents} usual={usual} id={id ?? null} using={'using' in open ? open.using : undefined} act={act} onPreview={setPreview} onClose={() => show(id ? { kind: 'step', id } : null)} />);
  return (
    <div className="app">{curtain}{leaving && <Leave {...leaving} onClose={() => setLeaving(null)} onGone={gone} />}
      <header className="top"><button className="logo" title="New project" aria-pressed={page === 'new'} onClick={begins}><Logo />Trellis</button>
        {all.length > 0 && <button className="nav every" aria-pressed={page === 'all'} onClick={() => { setError(''); setPage('all'); }}>All projects{asking > 0 && <span className="cnt" title={`${asking} ${asking > 1 ? 'need' : 'needs'} you`}>{asking}</span>}</button>}
        {p && <button className="nav" aria-pressed={page === 'project'} onClick={() => setPage('project')}>{p.name}</button>}
        <span className="sp" /><button className="gear here" aria-label="Open a project" title="Open a project" onClick={openProject}><Folder /></button>
        <button className="gear" aria-label="Settings" title="Settings" aria-pressed={page === 'settings'} onClick={() => { setError(''); setPage(page === 'settings' ? view ? 'project' : 'new' : 'settings'); }}><Gear /></button></header>
      {page === 'settings' ? <Settings begin={was ? 'look' : 'agents'} onLanguage={(tag) => speakIn(tag, { draft, question })} view={view} agents={agents} usual={usual} onUsual={setUsual} act={act} error={error} onRefresh={refresh} onAgents={setAgents} signing={signing} onConnect={connect} onOpen={openProject} onGo={go} onLeave={setLeaving} count={all.length} /> :
      page === 'all' ? <AllProjects all={all} talk={talks} draft={question} onDraft={setQuestion} act={act} error={error} onList={setAll} onOpen={visit} onFind={openProject} onLeave={setLeaving} /> :
      page === 'new' || !view || !p || !say ? <>
        {start.lost && !view && <p className="lost" role="alert">Your last project was in {place(start.lost)}, but that folder is not there now. If you moved it, press the folder at the top and choose its new place.</p>}
        {error && <p className="err lost" role="alert">{error}</p>}
        <NewProject agents={agents} coordinator={usual?.coordinator} asked={fresh0} onMade={go} onOpen={openProject} onAgents={refresh} onSettings={settings} />
      </> : <>
        {!sheet && <div className="goalrow"><h1>{p.name}</h1><p>{progress(p.steps, view.states, next)}{left && <> · <button className="lk" onClick={() => show({ kind: 'notices' })}>{left}</button></>}{p.pilot && <> · <button className="lk" onClick={() => show({ kind: 'pilot' })}>An AI makes every decision</button></>}</p>
          <div className="row"><button className="b" onClick={() => show({ kind: 'files' })}>Project folder</button><button className="b" onClick={talk}>Conversation</button>{all.length > 1 && <button className="b" onClick={() => show({ kind: 'bring' })}>Bring in a result</button>}<button className="b" onClick={() => show({ kind: 'add' })}>Add a step</button><button className="b" aria-pressed={!!p.pilot} onClick={() => show({ kind: 'pilot' })}>{p.pilot ? 'AI decides' : 'Let AI decide'}</button></div></div>}
        <Weave steps={drawn ?? p.steps} before={drawn ? p.steps : undefined} states={shape!.states} outside={view.outside} queued={view.queued} decided={p.steps.filter((s) => ['needs-you', 'your-turn'].includes(view.states[s.id]!) && !forYou(view, s.id)).map((s) => s.id)} busy={Object.fromEntries(Object.values(p.attempts).map((a) => [a.step, active(a).map((d) => d.name).join(', ')]))} offers={view.offers} ripple={ripple} selected={id} band={!!sheet} onOpen={(x) => show(x === id ? null : { kind: 'step', id: x })} />
        {sheet}
        <footer className={sheet ? 'foot solo' : 'foot'}>
          {!sheet && <section className="side"><h2>Latest</h2>{p.events.slice(-4).toReversed().map((e, i) => <p key={e.at + i}><i className="dot" style={{ background: hue(e.who) }} /><span title={said(e.what)}>{said(e.what)}</span></p>)}</section>}
          <div className="mid">{(open?.kind !== 'talk' || error) && <div className={`msg${say.actions.length > 2 ? ' below' : ''}${sheet && !fresh && !view.thinking && !error ? ' quiet' : ''}`}><Knot busy={busy || !!view.thinking} /><div role="status">{(fresh || view.thinking) && !sheet && asked && <p className="g one">You: {asked.text}</p>}{open?.kind !== 'talk' && <Say text={say.text} short={!!sheet} onMore={talk} />}{error && !say.text.includes(error) && <p className="err" role="alert">{error}</p>}</div>{!sheet && <div className="row">{say.actions.map((a) => <button key={a.label} className={a.main ? 'b k' : 'b'} onClick={a.go}>{a.label}</button>)}</div>}</div>}
            <ChatBox thinking={!!view.thinking} hint={open?.kind === 'step' ? `Ask about ${shape!.project.steps.find((s) => s.id === id)?.name ?? 'this'}, or say what to change` : elsewhere ? 'Ask the coordinator, or say what to change' : 'Ask the coordinator, or hold right ⌥ to talk'} draft={draft} onDraft={setDraft} act={act} onSend={() => app.say(draft, open?.kind === 'step' ? open.id : null)} onStop={() => app.hush()} onAdd={() => app.addFiles()} /></div>
          {!sheet && <section className="side team">{agentSteps.length > 0 && <h2>Your team</h2>}{team(view).slice(0, 4).map((m) => <p key={m.name}><i className="dot" style={{ background: hue(m.provider) }} /><span title={`${m.name}: ${m.what}`}>{m.name}: {m.what}</span></p>)}</section>}
        </footer>
      </>}
    </div>
  );
}
