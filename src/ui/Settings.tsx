// Settings: one gear, with its sections at the left.
import { said, spoken } from '../shared/words.ts';
import type { Leaving } from './Leave.tsx';
import { useEffect, useState } from 'react';
import { modelsOf, pace, PRESETS, preset, span, type Preset, thirdOf } from '../shared/plan.ts';
import type { AgentInfo, Allowance, Change, Choice, Folders, ProjectView, Provider, Signing, Step, StepState, Usual } from '../shared/types.ts';
import { app, away, list, place } from './bridge.ts';
import { DeviceList } from './Devices.tsx';
import { ModelPick, Pick as Choose, workedBy } from './fields.tsx';
import { language } from './language.ts';
import { LANGUAGES } from '../shared/languages.ts';
import { CHOICES, choose, chosen, colors, fontOf, FONTS, isFamily, THEMES, USUAL, type Look, type Slot } from './look.ts';
import { Library } from './Skills.tsx';
import { Weave } from './Weave.tsx';
import { hue, nameOf, PROGRAMS } from '../shared/who.ts';
import { Add, Models } from './Connect.tsx';

type Act = (f: () => Promise<unknown>) => Promise<boolean>;
type Props = { view: ProjectView | null; agents: AgentInfo[]; usual: Usual | null; onUsual: (x: Usual) => void; act: Act; error: string; onRefresh: () => void; onAgents: (a: AgentInfo[]) => void; signing: Signing | null; onConnect: (p: Provider, how: 'sign-in' | 'computer' | 'off') => Promise<boolean>; onOpen: () => void; onGo: (v: ProjectView) => void; onLeave: (x: Leaving) => void; /** How many projects there are, so that the list is read again. */ count: number; begin: keyof typeof SECTIONS; onLanguage: (tag: string) => void };
const SECTIONS = { agents: 'Agents and models', skills: 'Skills', look: 'Appearance', folders: 'Project folders', ...(away ? {} : { devices: 'Devices' }) };

export function Settings(p: Props) {
  const [at, setAt] = useState<keyof typeof SECTIONS>(p.begin);
  return (
    <main className="page"><div className="setg">
      <nav className="setn" aria-label="Settings"><h2>Settings</h2>{Object.entries(SECTIONS).map(([k, name]) => <button key={k} aria-pressed={at === k} onClick={() => setAt(k as typeof at)}>{name}</button>)}</nav>
      <div className="in">{p.error && <p className="err" role="alert">{p.error}</p>}
        {at === 'agents' ? <Agents {...p} /> : at === 'skills' ? <Library view={p.view} act={p.act} /> : at === 'look' ? <Appearance onLanguage={p.onLanguage} act={p.act} /> : at === 'devices' ? <DeviceList /> : <Places {...p} />}</div>
    </div></main>
  );
}

const Threads = () => <>{[-6, -3, 0, 3, 6].map((o) => <path key={o} d={`M0 ${23 + o}C20 ${23 + o} 24 ${23 - o} 50 ${23 - o}S80 ${23 + o} 100 ${23 + o}`} />)}</>;
/** What is left of an allowance, drawn as a strand. */
const Strand = ({ left, color }: { left: number; color: string }) => <div className="allow" aria-hidden="true">{[100, left].map((x, i) => <svg key={i} viewBox="0 0 100 46" preserveAspectRatio="none" fill="none" stroke={i ? color : 'var(--faint)'} style={{ clipPath: `inset(0 ${100 - x}% 0 0)` }}><Threads /></svg>)}</div>;
const clock = (d: Date) => d.toLocaleTimeString(spoken(), { hour: 'numeric', minute: '2-digit' }), when = (iso: string) => { const d = new Date(iso); return d.toDateString() === new Date().toDateString() ? clock(d) : d.toLocaleString(spoken(), { weekday: 'long', hour: 'numeric', minute: '2-digit' }); };
/** Every limit the agent reports, the shortest first. */
const Left = ({ all, name, color }: { all: Allowance; /** Of a program, which can have a session limit. */ name?: string; color: string }) => <>{all.map((x) => { const p = pace(x); return <div className="lft" key={x.of ?? x.minutes}><p><b>{x.of ?? span(x.minutes)}</b><span>{x.left}% left</span></p><Strand left={x.left} color={color} /><p className="g">{p && <em className={p.ok ? '' : 'low'}>{p.says}</em>}{x.until && <span>Starts again {when(x.until)}</span>}</p></div>; })}{name && !all.some((x) => x.minutes < 1440) && <p className="g">{name} reports no session limit for this account.</p>}</>;
const PROGRAM: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', gemini: 'Antigravity' }, titleOf = (a: AgentInfo) => a.name ?? nameOf(a.provider), isProgram = (p: Provider) => (PROGRAMS as readonly string[]).includes(p);

/** Who is signed in, and how to change that. */
function Account({ a, signing, onConnect }: { a: AgentInfo; signing: Signing | null; onConnect: Props['onConnect'] }) {
  const [asking, setAsking] = useState(false), [doing, setDoing] = useState(false), [code, setCode] = useState(''), name = titleOf(a), program = PROGRAM[a.provider] ?? name, open = signing?.provider === a.provider ? signing : null;
  const go = async (how: 'sign-in' | 'computer' | 'off') => { setAsking(false); setCode(''); setDoing(true); await onConnect(a.provider, how); setDoing(false); };
  if (open) return <div className="acc" role="status"><p>{open.page ? a.provider === 'gemini' ? 'Sign in in your browser, then paste the code from Google’s page here.' : 'Finish signing in in your browser, then come back here.' : `Asking ${name} for its sign-in page…`}</p>
    {open.code && <form className="row" onSubmit={(e) => { e.preventDefault(); void app.signCode(code).then(() => setCode(''), () => {}); }}><input className="inp" type="password" autoComplete="off" aria-label="Code from the page" placeholder={a.provider === 'gemini' ? 'Code from Google’s page' : 'Only if the page shows a code: paste it'} value={code} onChange={(e) => setCode(e.target.value)} /><button className="b sm" disabled={!code.trim()}>Send</button></form>}
    <div className="row">{open.page && <button className="b sm" onClick={() => void app.signPage()}>Open the page again</button>}<button className="b sm" onClick={() => void app.signCancel()}>Cancel</button></div></div>;
  if (doing) return <p className="g acc" role="status">One moment…</p>;
  if (a.missing) return null;
  if (asking) return <div className="acc why" role="group" aria-label={`Disconnect ${name}`}><p><b>Disconnect {name}?</b> Steps it is working on or checking stop, and you can run them again later. Finished work stays. {a.at === 'own' ? `Trellis signs out of this account. ${program} on this computer keeps its own sign-in.` : `${program} itself stays signed in on this computer.`}</p>
    <div className="row"><button className="b sm" onClick={() => setAsking(false)}>Keep it</button><button className="b sm bad" onClick={() => void go('off')}>Disconnect {name}</button></div></div>;
  if (a.at === 'off') return <div className="acc">{a.provider === 'gemini' ? <p className="g">Gemini can do steps and check them, but not coordinate. It runs Google’s own Antigravity program, unchanged, which Google’s terms allow. If Google decides that a use breaks its terms, it can suspend your access to Antigravity, and you can appeal.</p> : <p className="g">Trellis does not use {name} now. Steps that need it wait.</p>}<div className="row">{a.there != null && <button className="b sm" onClick={() => void go('computer')}>Use this computer’s sign-in</button>}<button className="b sm" disabled={!!signing} onClick={() => void go('sign-in')}>{a.there != null ? 'Sign in to another account' : 'Sign in'}</button>{a.provider === 'gemini' && <button className="b sm" onClick={() => void app.keyPage('gemini')}>Google’s terms</button>}</div>{a.there && <p className="g">This computer is signed in as {a.there}.</p>}</div>;
  return <div className="acc">{a.who !== undefined && <p>{a.who || 'Signed in'}</p>}<p className="g">{a.at === 'own' ? 'Signed in for Trellis only' : `Uses the sign-in of ${program} on this computer`}</p>
    <div className="row">{a.signedOut && <button className="b sm" disabled={!!signing} onClick={() => void go('sign-in')}>Sign in</button>}<button className="b sm" onClick={() => setAsking(true)}>Disconnect</button></div></div>;
}

/** A service connected with a key. */
function Service({ a, onChoose, onConnect }: { a: AgentInfo; onChoose: () => void; onConnect: Props['onConnect'] }) {
  const [asking, setAsking] = useState(false), name = titleOf(a);
  if (asking) return <div className="acc why" role="group" aria-label={`Disconnect ${name}`}><p><b>Disconnect {name}?</b> Trellis deletes its copy of the key. Steps it is working on or checking stop. Finished work stays.{a.provider === 'openrouter' && ' You can also delete the key itself on OpenRouter’s page.'}</p><div className="row"><button className="b sm" onClick={() => setAsking(false)}>Keep it</button><button className="b sm bad" onClick={() => void onConnect(a.provider, 'off')}>Disconnect {name}</button></div></div>;
  return <div className="acc"><p className="g">{a.who ? `${a.who}. ` : ''}{a.models.length ? `${list(a.models.slice(0, 3).map((m) => m.name))}${a.models.length > 3 ? ` and ${a.models.length - 3} more` : ''}` : 'No models chosen yet'}</p><div className="row"><button className="b sm" onClick={onChoose}>Choose models</button><button className="b sm" onClick={() => setAsking(true)}>Disconnect</button></div></div>;
}

function Agents({ view, agents, usual, onUsual, act, onRefresh, onAgents, signing, onConnect }: Props) {
  const [choosing, setChoosing] = useState<Provider | null>(null), picked = agents.find((a) => a.provider === choosing);
  const [left, setLeft] = useState<Partial<Record<Provider, Allowance>> | null>(null), [asOf, setAsOf] = useState(''), who = agents.map((a) => `${a.provider}${a.at}${a.who}`).join();
  const look = () => void app.allowance().then((x) => { setLeft(x); setAsOf(clock(new Date())); }, () => setLeft({})); useEffect(() => { setLeft(null); look(); const t = setInterval(look, 5 * 60_000); return () => clearInterval(t); }, [who]);
  const project = view?.project, steps = project?.steps.filter((s) => s.kind === 'agent') ?? [];
  const wanted = (kind: Preset) => ({ lead: project?.coordinator && preset(agents, project.coordinator, kind), steps: steps.map((s) => ({ s, worker: preset(agents, s.worker!, kind), checker: s.checker && preset(agents, s.checker, kind), reviewers: s.reviewers?.map((c) => preset(agents, c, kind) ?? c) })) });
  const same = (a: Choice | undefined, b: Choice | undefined) => !b || (a?.model === b.model && a.effort === b.effort);
  const both = [project?.coordinator, ...steps.flatMap(modelsOf)].every((c) => !c || agents.some((a) => a.ok && a.provider === c.provider)), now = !both ? undefined : (Object.keys(PRESETS) as Preset[]).find((k) => { const w = wanted(k); return same(project?.coordinator, w.lead) && w.steps.every((x) => same(x.s.worker, x.worker) && same(x.s.checker, x.checker) && (x.reviewers ?? []).every((c, i) => same(x.s.reviewers![i], c))); });
  const setAll = (kind: Preset) => void act(async () => { const w = wanted(kind), changes = w.steps.filter((x) => x.worker && (x.checker || !x.s.checker)).map((x): Change => ({ do: 'change', id: x.s.id, set: { worker: x.worker!, checker: x.checker ?? null, ...(x.reviewers ? { reviewers: x.reviewers } : {}), ...(x.s.third ? { third: thirdOf(agents, x.worker!, x.checker ?? null, x.s.third) } : {}) } })); if (changes.length) await app.change(changes); if (w.lead) await app.coordinator(w.lead); });
  return (<>
    <div className="sh"><div><h1>Agents and models</h1><p className="g">Each agent reports the models your account can use, so this list stays current.{asOf && ` What is left is as of ${asOf}.`}</p></div><button className="b" onClick={() => { setLeft(null); onRefresh(); look(); }}>Check again</button></div>
    <div className="ag">{agents.map((a) => <section key={a.provider}><h2><i className="dot" style={{ background: hue(a.provider) }} />{titleOf(a)}</h2>
      {a.at === 'off' && !a.missing ? <p><b>{a.provider === 'gemini' ? 'Not connected' : 'Disconnected'}</b></p> : !a.ok ? isProgram(a.provider) && <p className={a.at === 'off' ? 'g' : 'err'}>{a.note}</p> : !left ? <p className="g" role="status">Asking what is left…</p> : left[a.provider]?.length ? <Left all={left[a.provider]!} {...(isProgram(a.provider) ? { name: titleOf(a) } : {})} color={hue(a.provider)} /> : <p className="g">{isProgram(a.provider) ? 'It did not say how much of your allowance is left.' : 'It does not say how much is left. Its own page shows that.'}</p>}
      {away ? a.who && <p className="g acc">{a.who}</p> : isProgram(a.provider) ? <Account a={a} signing={signing} onConnect={onConnect} /> : <Service a={a} onChoose={() => setChoosing(a.provider)} onConnect={onConnect} />}</section>)}</div>
    {away ? <p className="g">Signing in, disconnecting and keys are only at the computer where Trellis runs.</p> : picked ? <Models key={picked.provider} a={picked} onAgents={onAgents} onDone={() => setChoosing(null)} /> : <Add agents={agents} signing={signing} onAgents={onAgents} onMade={setChoosing} />}
    {usual && <><h2>Models for new projects and steps</h2><p className="g">The coordinator also uses this when it plans, and you can still change every step.</p>
      <table className="models usual"><tbody>
        <tr><td><b>Coordinator</b></td><td><ModelPick agents={agents} label="Coordinator for new projects" lead value={usual.coordinator} onChange={(coordinator) => onUsual({ ...usual, coordinator })} /></td><td className="g">Talks with you in new projects and on All projects</td></tr>
        <tr><td><b>Does the work</b></td><td><ModelPick agents={agents} label="Does the work in new steps" value={usual.worker} onChange={(w) => onUsual({ ...usual, ...workedBy(agents, w, usual.checker) })} /></td><td className="g">Writes, searches and analyzes</td></tr>
        <tr><td><b>Checks it</b></td><td><ModelPick agents={agents} label="Checks new steps" value={usual.checker} not={usual.worker} onChange={(checker) => onUsual({ ...usual, checker })} /></td><td className="g">Only steps that write a program, always from another company</td></tr>
      </tbody></table></>}
    {!project ? <p className="g">Open a project to choose the models for its steps.</p> : <>
      <div className="row all"><h2>Models in this project</h2>{both && <><span className="g">Set all to</span><Choose label="Set all models to" value={now ?? ''} options={Object.entries(PRESETS).map(([k, x]) => [k, said(x.name)])} onChange={(k) => setAll(k as Preset)} /></>}</div>
      <p className="g">{!both ? 'The other choices come back when the agents of this project are connected.' : now ? PRESETS[now].says : 'You chose these one by one.'} A new choice counts from the next run. Finished work stays as it is.</p>
      <table className="models"><thead><tr><th>Step</th><th>Does the work</th><th>Checks it</th></tr></thead><tbody>
        {project.coordinator && <tr><td><b>Coordinator</b></td><td><ModelPick agents={agents} label="Coordinator" lead value={project.coordinator} onChange={(c) => void act(() => app.coordinator(c))} /></td><td className="g">You</td></tr>}
        {steps.map((s) => { const set = (x: { worker?: Choice; checker?: Choice | null; third?: Choice; reviewers?: Choice[]; auto?: boolean }) => void act(() => app.change([{ do: 'change', id: s.id, set: { ...x, ...(s.third ? { third: thirdOf(agents, x.worker ?? s.worker!, x.checker ?? s.checker ?? null, x.third ?? s.third) } : {}) } }])); return <tr key={s.id}><td><b>{s.name}</b>{s.ideas && <small>All of them propose ideas</small>}{s.reviews && <small>All of them review</small>}</td><td>{s.reviewers ? s.reviewers.map((c, i) => <ModelPick key={i} agents={agents} label={`${s.name}: reviewer ${i + 1}`} value={c} taken={s.reviewers!.filter((x) => x !== c)} onChange={(x) => set({ reviewers: s.reviewers!.with(i, x) })} />) : <ModelPick agents={agents} label={`${s.name}: does the work`} value={s.worker!} onChange={(w) => set(workedBy(agents, w, s.checker ?? null))} />}{s.third && <ModelPick agents={agents} label={`${s.name}: third model`} value={s.third} taken={[s.worker!, ...(s.checker ? [s.checker] : [])]} onChange={(third) => set({ third })} />}</td><td>{!s.reviews && <ModelPick agents={agents} label={`${s.name}: checks it`} value={s.checker ?? null} not={s.worker!} onChange={(checker) => set({ checker })} {...(s.ideas ? {} : { onNone: () => set({ checker: null, auto: false }) })} />}</td></tr>; })}
      </tbody></table></>}
  </>);
}

const by = (provider: Provider): Choice => ({ provider, model: provider, name: nameOf(provider), effort: '' }), item = (id: string, name: string, needs: string[], worker?: Provider): Step => ({ id, name, file: `${id}.md`, needs, ...(worker ? { kind: 'agent', worker: by(worker) } : { kind: 'you' }) });
const SAMPLE = [item('question', 'Question', []), item('hardware', 'Hardware', []), item('sources', 'Literature', ['question'], 'codex'), item('plan', 'Research plan', ['question', 'hardware', 'sources'], 'claude'), item('results', 'Results', ['hardware', 'plan'], 'codex'), item('paper', 'Paper', ['plan', 'results'], 'claude')];
const STATES: Record<string, StepState> = { question: 'accepted', hardware: 'accepted', sources: 'accepted', plan: 'accepted', results: 'working', paper: 'waiting' };

function Tile({ look, id, on, onClick }: { look: Look; id: string; on: boolean; onClick: () => void }) {
  const a = colors(look, id === 'auto' ? 'loom' : id).stage, b = id === 'auto' ? colors(look, 'daylight').stage : a;
  return <button className="tile" aria-pressed={on} onClick={onClick}><svg viewBox="0 0 200 58" preserveAspectRatio="none" fill="none" strokeWidth="3" aria-hidden="true"><path fill={a.bg} d="M0 0H101V58H0z" /><path fill={b.bg} d="M100 0H200V58H100z" /><path stroke={a.you} d="M14 14H60C80 14 76 27 96 27" /><path stroke={b.you} d="M96 27H186" /><path stroke={a.codex} d="M14 44H60C80 44 76 31 96 31" /><path stroke={b.claude} d="M96 31H120C140 31 136 45 156 45H186" /><path fill={b.codex} d="M91 22h10v14h-10z" /></svg><b>{id === 'auto' ? 'Match computer' : THEMES[id]!.name}</b></button>;
}
let found: Promise<string[]> | undefined;
/** The fonts installed on this computer. The browser gives the list to the window of Trellis only, and on some devices to nobody. */
const installed = () => (found ??= (async () => { try { const all = await (window as unknown as { queryLocalFonts?: () => Promise<{ family: string }[]> }).queryLocalFonts?.() ?? []; return [...new Set(all.map((f) => f.family))].filter((f) => isFamily(f) && !f.startsWith('.')).sort((a, b) => a.localeCompare(b)); } catch { return []; } })());
function FontRow({ slot, look, fonts, put }: { slot: Slot; look: Look; fonts: string[] | null; put: (x: Partial<Look>) => void }) {
  const [name, about, own] = FONTS[slot], now = look[slot], other = now && !Object.hasOwn(own, now) && !fonts?.includes(now);
  return <div><span><b>{name}</b><p>{about}</p></span>
    <select className="inp fnt" aria-label={name} value={now} style={{ fontFamily: fontOf(slot === 'font' && !now ? 'app' : slot, now || (slot === 'font' ? look.app : '')) }} onChange={(e) => put({ [slot]: e.target.value })}>
      <option value="">{slot === 'font' ? 'Same as the app font' : slot === 'app' ? 'Schibsted Grotesk (usual)' : 'SF Mono or Menlo (usual)'}</option>{Object.entries(own).filter(([k]) => slot !== 'code' || k !== 'system').map(([k, x]) => <option key={k} value={k}>{x}</option>)}
      {other && <option value={now}>{fonts ? `${now} (not on this computer)` : now}</option>}{!!fonts?.length && <optgroup label="Installed fonts">{fonts.map((f) => <option key={f} value={f}>{f}</option>)}</optgroup>}
    </select>{slot === 'font' && <p className="sheet smp doc">Lowering the clock of the GPU saved 18% of the energy, and training took 3% longer.</p>}{slot === 'code' && <p className="sheet smp"><code>{"value('energy_saved', 18.0)  # 0O 1lI"}</code></p>}</div>;
}
function Appearance({ onLanguage, act }: Pick<Props, 'onLanguage' | 'act'>) {
  const [fonts, setFonts] = useState<string[] | null>(null); useEffect(() => { let live = true; void installed().then((x) => live && setFonts(x)); return () => { live = false; }; }, []);
  const [look, setLook] = useState(chosen), put = (x: Partial<Look>) => { const next = { ...look, ...x }; setLook(next); choose(next); };
  return (<>
    <div className="sh"><div><h1>Appearance</h1><p className="g">Changes apply at once, on this {away ? 'device' : 'computer'}.</p></div><button className="b" onClick={() => put(USUAL)}>Reset</button></div>
    <div className="prev" aria-hidden="true"><Weave steps={SAMPLE} states={STATES} /></div>
    <div className="tiles" role="group" aria-label="Theme">{[...Object.keys(THEMES), 'auto'].map((id) => <Tile key={id} id={id} look={look} on={look.theme === id} onClick={() => put({ theme: id })} />)}</div>
    <div className="opts">{(Object.keys(CHOICES) as (keyof typeof CHOICES)[]).map((k) => { const [name, about, options] = CHOICES[k]; return <div key={k}><span><b>{name}</b><p>{about}</p></span><Choose label={name} value={look[k]} options={Object.entries(options)} onChange={(v) => put({ [k]: v })} /></div>; })}</div>
    <h2>Fonts and language</h2><div className="opts">{(['app', 'font'] as const).map((k) => <FontRow key={k} slot={k} look={look} fonts={fonts} put={put} />)}
      <div className="lang"><span><b>{language() === 'en' ? 'Language' : <>{'Language'} <bdi lang="en">(Language)</bdi></>}</b><p>{away ? 'The words on this device.' : 'The words of the window, and the language agents write to you in. Documents keep the language you ask for.'}{language() !== 'en' && ' The translation was made by an AI, and some parts still show English.'}</p></span>
      <select className="inp fnt" aria-label="Language" value={language()} onChange={(e) => { const tag = e.target.value; void act(async () => { if (!away) await app.language(tag); onLanguage(tag); }); }}>{Object.entries(LANGUAGES).map(([k, x]) => <option key={k} value={k} lang={k}>{x}</option>)}</select></div><FontRow slot="code" look={look} fonts={fonts} put={put} /></div>
  </>);
}

const FACTS = [['Files you edit yourself', 'Trellis notices the change and shows what would be redone. Nothing runs until you choose.'], ['What agents can change', 'Agents work in a separate copy. Only accepted work is saved in your folder.'], ['Results from another project', 'Copied in, so each folder is still complete if you move, back up or share it.'], ['Folders that move', 'Trellis asks where the folder went. It never makes an empty one in its place.']];
function Places({ view, act, onOpen, onGo, onLeave, count }: Props) {
  const [all, setAll] = useState<Folders | null>(null), load = () => app.folders().then(setAll); useEffect(() => { void act(load); }, [view?.folder, count]);
  return (<>
    <div className="sh"><div><h1>Project folders</h1><p className="g">Each project is a normal folder on {away ? 'the computer where Trellis runs' : 'this computer'}. You can open it, copy it and back it up.</p></div></div>
    {all && <><div className="dfl"><div><b>New projects are saved in</b><p className="g">{place(all.home)}</p></div><button className="b here" onClick={() => void act(async () => { await app.setHome(); await load(); })}>Change</button></div>
      <h2>Your projects</h2>{!all.projects.length && <p className="g">None yet.</p>}
      <table><tbody>{all.projects.map((x) => <tr key={x.folder}><td><b>{x.name}</b></td><td className="g">{place(x.folder)}{!x.there && <p className="err">The folder is not there now.</p>}</td><td><div className="row">{!x.there ? <><button className="b sm here" onClick={onOpen}>Find it</button></>
        : <><button className="b sm here" onClick={() => void act(() => app.showProject(x.folder))}>Show in Finder</button>{view?.folder === x.folder ? <span className="g">Open now</span> : <button className="b sm" onClick={() => void act(async () => onGo(await app.openAt(x.folder)))}>Open</button>}</>}<button className="b sm" aria-label={`Remove ${x.name}`} onClick={() => onLeave(x)}>Remove</button></div></td></tr>)}</tbody></table>
      <h2>How Trellis uses a folder</h2><table><tbody>{FACTS.map(([a, b]) => <tr key={a}><td><b>{a}</b></td><td className="g">{b}</td></tr>)}</tbody></table></>}
  </>);
}
