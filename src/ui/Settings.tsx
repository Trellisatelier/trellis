// Settings: one gear, with its sections at the left.
import { said, spoken } from '../shared/words.ts';
import type { Leaving } from './Leave.tsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { modelsOf, pace, PRESETS, span, type Preset, thirdOf } from '../shared/plan.ts';
import type { AgentInfo, Allowance, Card, Change, Choice, Folders, ProjectView, Provider, Signing, Step, StepState, Usual } from '../shared/types.ts';
import { app, away, list, place } from './bridge.ts';
import { DeviceList } from './Devices.tsx';
import { ModelPick, Pick as Choose, workedBy } from './fields.tsx';
import { language } from './language.ts';
import { LANGUAGES } from '../shared/languages.ts';
import { CHOICES, choose, chosen, colors, fontOf, FONTS, isFamily, still, THEMES, USUAL, type Look, type Slot } from './look.ts';
import { previewPreset, type PresetDiffRow, type PresetPreview } from './review.ts';
import { focusSettingInContainer, nextSearchIndex, searchSettings, type SettingEntry } from './settingsSearch.ts';
import { Library } from './Skills.tsx';
import { UpdatesPanel } from './Updates.tsx';
import { ios } from './ios.ts';
import { Weave } from './Weave.tsx';
import { hue, maker, nameOf, PROGRAMS } from '../shared/who.ts';
import { Add, Models } from './Connect.tsx';

type Act = (f: () => Promise<unknown>) => Promise<boolean>;
type Props = {
  view: ProjectView | null; all: Card[]; agents: AgentInfo[]; usual: Usual | null; onUsual: (x: Usual) => void;
  act: Act; error: string; onRefresh: () => void; onAgents: (a: AgentInfo[]) => void; onList?: (all: Card[]) => void;
  signing: Signing | null; onConnect: (p: Provider, how: 'sign-in' | 'computer' | 'off') => Promise<boolean>;
  onOpen: () => void; onGo: (v: ProjectView) => void; onLeave: (x: Leaving) => void;
  /** How many projects there are, so that the list is read again. */ count: number;
  begin: keyof typeof SECTIONS; onLanguage: (tag: string) => void;
};
const SECTIONS = { agents: 'Agents and models', skills: 'Skills', look: 'Appearance', folders: 'Project folders', ...(away ? {} : { devices: 'Devices' }), updates: 'Updates' };
const K = (s: TemplateStringsArray) => s[0]!;

export { previewPreset, type PresetDiffRow, type PresetPreview };

export function Settings(p: Props) {
  const [at, setAt] = useState<keyof typeof SECTIONS>(p.begin);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const [jump, setJump] = useState<{ id: string; tick: number } | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  const search = useMemo(() => searchSettings(query, { away, companion: !!ios }), [query]);
  const shownItems = search.state === 'results' ? search.matches : search.state === 'empty' ? search.suggestions : [];

  useEffect(() => { setActiveIdx(shownItems.length ? 0 : -1); }, [query, search.state, shownItems.length]);

  useEffect(() => {
    if (!searchOpen || activeIdx < 0) return;
    const item = shownItems[activeIdx];
    if (item) searchWrapRef.current?.querySelector(`#set-opt-${item.id}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [searchOpen, activeIdx, shownItems]);

  // Close search dropdown on outside click
  useEffect(() => {
    if (!searchOpen) return;
    const onDown = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) setSearchOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [searchOpen]);

  // Press `/` or Cmd/Ctrl+K inside Settings to focus search cleanly without changing any setting
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (e.key === '/' && (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT')) return;
        e.preventDefault();
        searchInputRef.current?.focus();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Scroll to, focus, and visibly highlight the selected setting (retrying briefly if async section data is loading)
  useEffect(() => {
    if (!jump) return;
    let cancelled = false, tries = 0, timer: number | undefined, clearHit: number | undefined;
    const attempt = () => {
      if (cancelled) return;
      const res = focusSettingInContainer(contentRef.current, jump.id, still());
      if (res.found) {
        setHighlightedId(jump.id);
        clearHit = window.setTimeout(() => setHighlightedId((cur) => (cur === jump.id ? null : cur)), 3600);
        return;
      }
      if (++tries < 20) timer = window.setTimeout(attempt, 50);
    };
    const raf = requestAnimationFrame(attempt);
    return () => { cancelled = true; cancelAnimationFrame(raf); clearTimeout(timer); clearTimeout(clearHit); };
  }, [jump, at]);

  const selectResult = (item: SettingEntry) => {
    if (!(item.category in SECTIONS)) return;
    setSearchOpen(false);
    setAt(item.category as keyof typeof SECTIONS);
    setJump({ id: item.id, tick: Date.now() });
  };

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (query) { setQuery(''); setSearchOpen(true); }
      else { setSearchOpen(false); searchInputRef.current?.blur(); }
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      if (!searchOpen) setSearchOpen(true);
      setActiveIdx((cur) => nextSearchIndex(cur, shownItems.length, e.key));
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const target = shownItems[activeIdx >= 0 ? activeIdx : 0];
      if (target) selectResult(target);
    }
  };

  const activeEntry = activeIdx >= 0 ? shownItems[activeIdx] : undefined;
  const hit = (id: string) => (highlightedId === id ? ' setting-hit' : '');

  return (
    <main className="page"><div className="setg">
      <nav className="setn" aria-label="Settings">
        <h2>Settings</h2>
        <div className="set-search" ref={searchWrapRef}>
          <div className="set-search-box">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input
              ref={searchInputRef}
              type="search"
              role="combobox"
              aria-label="Search settings"
              aria-expanded={searchOpen}
              aria-controls="settings-search-list"
              aria-autocomplete="list"
              aria-activedescendant={searchOpen && activeEntry ? `set-opt-${activeEntry.id}` : undefined}
              aria-describedby="settings-search-keys"
              placeholder="Search…"
              value={query}
              onFocus={() => setSearchOpen(true)}
              onChange={(e) => { setQuery(e.target.value); setSearchOpen(true); }}
              onKeyDown={onSearchKey}
            />
            {query ? <button type="button" className="x" aria-label="Clear settings search" onClick={() => { setQuery(''); setSearchOpen(true); searchInputRef.current?.focus(); }}>×</button> : <kbd className="set-kbd" aria-hidden="true">{K`⌘K`}</kbd>}
          </div>
          <span id="settings-search-keys" className="sr-only">
            {K`⌘K`} Search, {K`↑↓`} Move, {K`Enter`} Jump, {K`Esc`} Clear or close.
          </span>
          {searchOpen && (
            <div className="set-search-drop">
              <div id="settings-search-list" className="set-search-opts" role="listbox" aria-label="Matching settings">
                {search.state === 'empty' && <p className="set-search-hint g">Type to search settings across all categories, or jump to a common setting:</p>}
                {search.state === 'no-results' ? (
                  <div className="set-search-empty" role="status">
                    <p><b>No settings match “{search.query}”.</b></p>
                    <p className="g">Try searching for theme, contrast, size, motion, language, models, skills, or folder.</p>
                    <button type="button" className="b sm" onClick={() => { setQuery(''); searchInputRef.current?.focus(); }}>Clear search</button>
                  </div>
                ) : (
                  shownItems.map((item, i) => (
                    <button
                      key={item.id}
                      id={`set-opt-${item.id}`}
                      type="button"
                      role="option"
                      aria-selected={i === activeIdx}
                      className={`set-opt${i === activeIdx ? ' active' : ''}`}
                      onMouseEnter={() => setActiveIdx(i)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => selectResult(item)}
                    >
                      <span className="set-opt-top"><b>{item.label}</b><span className="set-opt-cat">{item.categoryLabel}</span></span>
                      <span className="set-opt-desc g">{item.description}</span>
                    </button>
                  ))
                )}
              </div>
              <div className="set-search-foot g" aria-hidden="true">
                <span><kbd>{K`↑↓`}</kbd> Move</span>
                <span><kbd>{K`Enter`}</kbd> Jump</span>
                <span><kbd>{K`Esc`}</kbd> {query ? 'Clear' : 'Close'}</span>
              </div>
            </div>
          )}
        </div>
        {Object.entries(SECTIONS).map(([k, name]) => <button key={k} aria-pressed={at === k} onClick={() => { setAt(k as typeof at); setHighlightedId(null); }}>{name}</button>)}
      </nav>
      <div className="in" ref={contentRef}>{p.error && <p className="err" role="alert">{p.error}</p>}
        {at === 'agents' ? <Agents {...p} hit={hit} /> : at === 'skills' ? <Library view={p.view} act={p.act} highlightedId={highlightedId} /> : at === 'look' ? <Appearance onLanguage={p.onLanguage} act={p.act} hit={hit} /> : at === 'devices' ? <DeviceList highlightedId={highlightedId} /> : at === 'updates' ? <UpdatesPanel highlightedId={highlightedId} /> : <Places {...p} hit={hit} />}</div>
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

function PendingWriters({ view, agents, apply }: { view: ProjectView; agents: AgentInfo[]; apply: (changes: Change[]) => void }) {
  const [pick, setPick] = useState<Choice | null>(null);
  const [omit, setOmit] = useState<string[]>([]);
  const writers = view.project.steps.filter((s) => s.kind === 'agent' && s.worker && !s.ideas && !s.picks && !s.reviews && !s.reviewers && !s.third && !s.lock && view.states[s.id] === 'waiting' && !view.project.versions[s.id]?.length && !view.project.attempts[s.id]);
  if (!writers.length) return null;
  const choice = pick ?? writers[0]!.worker!;
  const clash = (s: Step) => !!s.checker && maker(s.checker) === maker(choice);
  const changes: Change[] = writers.filter((s) => !clash(s) && !omit.includes(s.id) && (s.worker!.provider !== choice.provider || s.worker!.model !== choice.model || s.worker!.effort !== choice.effort)).map((s) => ({ do: 'change', id: s.id, set: { worker: choice } }));
  return <details className="why"><summary>Change unstarted writers ({writers.length})</summary>
    <p className="g">Preview changes for {view.project.name}. Active steps and reviewers stay unchanged.</p>
    <ModelPick label="New writer for selected steps" agents={agents} value={choice} onChange={setPick} />
    {writers.map((s) => <p key={s.id}><label><input type="checkbox" disabled={clash(s)} checked={!clash(s) && !omit.includes(s.id)} onChange={(e) => setOmit(e.target.checked ? omit.filter((x) => x !== s.id) : [...omit, s.id])}/> {s.name} · {s.worker!.name} {s.worker!.effort} {clash(s) ? '· conflicts with checker' : changes.some((c) => 'id' in c && c.id === s.id) ? `→ ${choice.name} ${choice.effort}` : '· unchanged'}</label></p>)}
    <button className="b sm k" disabled={!changes.length} onClick={() => apply(changes)}>{changes.length === 1 ? `Change 1 writer in ${view.project.name}` : `Change ${changes.length} writers in ${view.project.name}`}</button>
  </details>;
}

function Agents({ view, all, agents, usual, onUsual, act, onRefresh, onAgents, onList, signing, onConnect, hit }: Props & { hit: (id: string) => string }) {
  const [choosing, setChoosing] = useState<Provider | null>(null), picked = agents.find((a) => a.provider === choosing);
  const [left, setLeft] = useState<Partial<Record<Provider, Allowance>> | null>(null), [asOf, setAsOf] = useState(''), who = agents.map((a) => `${a.provider}${a.at}${a.who}`).join();
  const availableCards = all.filter((c) => !!c.view);
  const [selectedFolder, setSelectedFolder] = useState<string>(() => view?.folder ?? availableCards[0]?.folder ?? '');
  const [pendingPreset, setPendingPreset] = useState<Preset | null>(null);

  useEffect(() => {
    if (selectedFolder && (view?.folder === selectedFolder || availableCards.some((c) => c.folder === selectedFolder))) return;
    setSelectedFolder(view?.folder ?? availableCards[0]?.folder ?? '');
  }, [view?.folder, all]);

  const look = () => void app.allowance().then((x) => { setLeft(x); setAsOf(clock(new Date())); }, () => setLeft({}));
  useEffect(() => { setLeft(null); look(); const t = setInterval(look, 5 * 60_000); return () => clearInterval(t); }, [who]);

  const targetView = view?.folder === selectedFolder ? view : availableCards.find((c) => c.folder === selectedFolder)?.view;
  const targetProject = targetView?.project ?? null;
  const steps = targetProject?.steps.filter((s) => s.kind === 'agent') ?? [];
  const both = !!targetProject && [targetProject.coordinator, ...steps.flatMap(modelsOf)].every((c) => !c || agents.some((a) => a.ok && a.provider === c.provider));
  const now = !both || !targetProject ? undefined : (Object.keys(PRESETS) as Preset[]).find((k) => previewPreset(targetProject, agents, k).rows.length === 0);
  const preview = targetProject && pendingPreset ? previewPreset(targetProject, agents, pendingPreset) : null;

  const applyChanges = (changes: Change[], coordinator?: Choice, unstartedOnly = false) => void act(async () => {
    if (!selectedFolder) return;
    await app.changeIn(selectedFolder, changes, coordinator, unstartedOnly);
    setPendingPreset(null);
    const updated = await app.all();
    onList?.(updated);
  });

  return (<>
    <div className="sh"><div><h1>Agents and models</h1><p className="g">Each agent reports the models your account can use, so this list stays current.{asOf && ` What is left is as of ${asOf}.`}</p></div><button className="b" onClick={() => { setLeft(null); onRefresh(); look(); }}>Check again</button></div>
    <div className={`ag${hit('agents-accounts')}`} data-setting-id="agents-accounts">{agents.map((a) => <section key={a.provider}><h2><i className="dot" style={{ background: hue(a.provider) }} />{titleOf(a)}</h2>
      {a.at === 'off' && !a.missing ? <p><b>{a.provider === 'gemini' ? 'Not connected' : 'Disconnected'}</b></p> : !a.ok ? isProgram(a.provider) && <p className={a.at === 'off' ? 'g' : 'err'}>{a.note}</p> : !left ? <p className="g" role="status">Asking what is left…</p> : left[a.provider]?.length ? <Left all={left[a.provider]!} {...(isProgram(a.provider) ? { name: titleOf(a) } : {})} color={hue(a.provider)} /> : <p className="g">{isProgram(a.provider) ? 'It did not say how much of your allowance is left.' : 'It does not say how much is left. Its own page shows that.'}</p>}
      {away ? a.who && <p className="g acc">{a.who}</p> : isProgram(a.provider) ? <Account a={a} signing={signing} onConnect={onConnect} /> : <Service a={a} onChoose={() => setChoosing(a.provider)} onConnect={onConnect} />}</section>)}</div>
    {away ? <p className="g">Signing in, disconnecting and keys are only at the computer where Trellis runs.</p> : picked ? <Models key={picked.provider} a={picked} onAgents={onAgents} onDone={() => setChoosing(null)} /> : <Add agents={agents} signing={signing} onAgents={onAgents} onMade={setChoosing} />}

    {usual && <section className={`set-card${hit('agents-defaults')}`} data-setting-id="agents-defaults">
      <h2>App defaults</h2>
      <p className="g">Applies to new projects and newly added steps. Does not change existing projects.</p>
      <table className="models usual"><tbody>
        <tr><td><b>Coordinator</b></td><td><ModelPick agents={agents} label="Coordinator for new projects" lead value={usual.coordinator} onChange={(coordinator) => onUsual({ ...usual, coordinator })} /></td><td className="g">Talks with you in new projects and on All projects</td></tr>
        <tr><td><b>Does the work</b></td><td><ModelPick agents={agents} label="Does the work in new steps" value={usual.worker} onChange={(w) => onUsual({ ...usual, ...workedBy(agents, w, usual.checker) })} /></td><td className="g">Writes, searches and analyzes</td></tr>
        <tr><td><b>Checks it</b></td><td><ModelPick agents={agents} label="Checks new steps" value={usual.checker} not={usual.worker} onChange={(checker) => onUsual({ ...usual, checker })} /></td><td className="g">Only steps that write a program, always from another company</td></tr>
      </tbody></table>
    </section>}

    <section className={`set-card${hit('agents-overrides')}`} data-setting-id="agents-overrides">
      <div className="row all">
        <div>
          <h2>Project overrides</h2>
          <p className="g">Applies only to the selected project. Changes take effect on the next run; finished work stays as it is.</p>
        </div>
        {availableCards.length > 0 && <label className="proj-pick"><span className="g">Project</span>
          <select className="inp" aria-label="Project for model overrides" value={selectedFolder} onChange={(e) => { setSelectedFolder(e.target.value); setPendingPreset(null); }}>
            {availableCards.map((c) => <option key={c.folder} value={c.folder}>{c.name}{view?.folder === c.folder ? ' (current)' : ''}</option>)}
          </select>
        </label>}
      </div>

      {!targetProject ? <p className="g">Open or create a project to configure project-specific model overrides.</p> : <>
        {both && <div className="row bulk-row">
          <span className="g">Bulk preset for <b>{targetProject.name}</b>:</span>
          <Choose label={`Preset for ${targetProject.name}`} value={pendingPreset ?? now ?? ''} options={Object.entries(PRESETS).map(([k, x]) => [k, said(x.name)])} onChange={(k) => setPendingPreset(k as Preset)} />
        </div>}

        {preview && <div className="why preset-preview" role="region" aria-label={`Preset preview for ${targetProject.name}`}>
          <p><b>Preview: “{said(PRESETS[preview.kind].name)}” for {targetProject.name}</b></p>
          {preview.rows.length === 0 ? <p className="g">All steps in {targetProject.name} already match this preset.</p> : <>
            <p className="g">{preview.rows.length} {preview.rows.length === 1 ? 'assignment' : 'assignments'} in {targetProject.name} will change:</p>
            <ul className="diff-list">{preview.rows.map((r) => <li key={r.label}><b>{r.label}:</b> <span className="g">{r.before}</span> → <span>{r.after}</span></li>)}</ul>
          </>}
          <div className="row">
            <button className="b sm" onClick={() => setPendingPreset(null)}>Cancel</button>
            {preview.rows.length > 0 && <button className="b sm k" onClick={() => applyChanges(preview.changes, preview.coordinator)}>Apply to {targetProject.name}</button>}
          </div>
        </div>}

        <div className="override-ctx">
          <b>{targetProject.name}</b>
          <span className="g">{!both ? `Connect all agents used by ${targetProject.name} to use bulk presets.` : now ? `${PRESETS[now].says}` : 'Custom per-step models are set for this project.'}</span>
        </div>
        {targetView && <PendingWriters key={selectedFolder} view={targetView} agents={agents} apply={(changes) => applyChanges(changes, undefined, true)} />}
        <table className="models overrides"><thead><tr><th>Step</th><th>Does the work</th><th>Checks it</th></tr></thead><tbody>
          {targetProject.coordinator && <tr><td><b>Coordinator</b></td><td><ModelPick agents={agents} label={`Coordinator in ${targetProject.name}`} lead value={targetProject.coordinator} onChange={(c) => applyChanges([], c)} /></td><td className="g">You</td></tr>}
          {steps.map((s) => { const set = (x: { worker?: Choice; checker?: Choice | null; third?: Choice; reviewers?: Choice[]; auto?: boolean }) => applyChanges([{ do: 'change', id: s.id, set: { ...x, ...(s.third ? { third: thirdOf(agents, x.worker ?? s.worker!, x.checker ?? s.checker ?? null, x.third ?? s.third) } : {}) } }]); return <tr key={s.id}><td><b>{s.name}</b>{s.ideas && <small>All of them propose ideas</small>}{s.reviews && <small>All of them review</small>}</td><td>{s.reviewers ? s.reviewers.map((c, i) => <ModelPick key={i} agents={agents} label={`${s.name}: reviewer ${i + 1}`} value={c} taken={s.reviewers!.filter((x) => x !== c)} onChange={(x) => set({ reviewers: s.reviewers!.with(i, x) })} />) : <ModelPick agents={agents} label={`${s.name}: does the work`} value={s.worker!} onChange={(w) => set(workedBy(agents, w, s.checker ?? null))} />}{s.third && <ModelPick agents={agents} label={`${s.name}: third model`} value={s.third} taken={[s.worker!, ...(s.checker ? [s.checker] : [])]} onChange={(third) => set({ third })} />}</td><td>{!s.reviews && <ModelPick agents={agents} label={`${s.name}: checks it`} value={s.checker ?? null} not={s.worker!} onChange={(checker) => set({ checker })} {...(s.ideas ? {} : { onNone: () => set({ checker: null, auto: false }) })} />}</td></tr>; })}
        </tbody></table>
      </>}
    </section>
  </>);
}

const by = (provider: Provider): Choice => ({ provider, model: provider, name: nameOf(provider), effort: '' }), item = (id: string, name: string, needs: string[], worker?: Provider): Step => ({ id, name, file: `${id}.md`, needs, ...(worker ? { kind: 'agent', worker: by(worker) } : { kind: 'you' }) });
const SAMPLE = [item('question', 'Question', []), item('hardware', 'Hardware', []), item('sources', 'Literature', ['question'], 'codex'), item('plan', 'Research plan', ['question', 'hardware', 'sources'], 'claude'), item('results', 'Results', ['hardware', 'plan'], 'codex'), item('paper', 'Paper', ['plan', 'results'], 'claude')];
const STATES: Record<string, StepState> = { question: 'accepted', hardware: 'accepted', sources: 'accepted', plan: 'accepted', results: 'working', paper: 'waiting' };

function Tile({ look, id, on, onClick }: { look: Look; id: string; on: boolean; onClick: () => void }) {
  const a = colors(look, id === 'auto' ? 'loom' : id).stage, b = id === 'auto' ? colors(look, 'daylight').stage : a;
  return (
    <button type="button" className="tile" aria-pressed={on} onClick={onClick}>
      <svg className="tile-prev" viewBox="0 0 200 58" preserveAspectRatio="none" fill="none" strokeWidth="3" aria-hidden="true"><path fill={a.bg} d="M0 0H101V58H0z" /><path fill={b.bg} d="M100 0H200V58H100z" /><path stroke={a.you} d="M14 14H60C80 14 76 27 96 27" /><path stroke={b.you} d="M96 27H186" /><path stroke={a.codex} d="M14 44H60C80 44 76 31 96 31" /><path stroke={b.claude} d="M96 31H120C140 31 136 45 156 45H186" /><path fill={b.codex} d="M91 22h10v14h-10z" /></svg>
      <span className="tile-lbl">
        <b>{id === 'auto' ? 'Match computer' : THEMES[id]!.name}</b>
        {on && <span className="tile-mark" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 8.5 6.5 11.5 12.5 4.5" /></svg></span>}
      </span>
    </button>
  );
}
let found: Promise<string[]> | undefined;
/** The fonts installed on this computer. The browser gives the list to the window of Trellis only, and on some devices to nobody. */
const installed = () => (found ??= (async () => { try { const all = await (window as unknown as { queryLocalFonts?: () => Promise<{ family: string }[]> }).queryLocalFonts?.() ?? []; return [...new Set(all.map((f) => f.family))].filter((f) => isFamily(f) && !f.startsWith('.')).sort((a, b) => a.localeCompare(b)); } catch { return []; } })());
function FontRow({ slot, look, fonts, put, settingId, hitClass }: { slot: Slot; look: Look; fonts: string[] | null; put: (x: Partial<Look>) => void; settingId: string; hitClass: string }) {
  const [name, about, own] = FONTS[slot], now = look[slot], other = now && !Object.hasOwn(own, now) && !fonts?.includes(now);
  return <div data-setting-id={settingId} className={hitClass.trim() || undefined}><span><b>{name}</b><p>{about}</p></span>
    <select className="inp fnt" aria-label={name} value={now} style={{ fontFamily: fontOf(slot === 'font' && !now ? 'app' : slot, now || (slot === 'font' ? look.app : '')) }} onChange={(e) => put({ [slot]: e.target.value })}>
      <option value="">{slot === 'font' ? 'Same as the app font' : slot === 'app' ? 'Schibsted Grotesk (usual)' : 'SF Mono or Menlo (usual)'}</option>{Object.entries(own).filter(([k]) => slot !== 'code' || k !== 'system').map(([k, x]) => <option key={k} value={k}>{x}</option>)}
      {other && <option value={now}>{fonts ? `${now} (not on this computer)` : now}</option>}{!!fonts?.length && <optgroup label="Installed fonts">{fonts.map((f) => <option key={f} value={f}>{f}</option>)}</optgroup>}
    </select>{slot === 'font' && <p className="sheet smp doc">Lowering the clock of the GPU saved 18% of the energy, and training took 3% longer.</p>}{slot === 'code' && <p className="sheet smp"><code>{"value('energy_saved', 18.0)  # 0O 1lI"}</code></p>}</div>;
}
function Appearance({ onLanguage, act, hit }: Pick<Props, 'onLanguage' | 'act'> & { hit: (id: string) => string }) {
  const [fonts, setFonts] = useState<string[] | null>(null); useEffect(() => { let live = true; void installed().then((x) => live && setFonts(x)); return () => { live = false; }; }, []);
  const [look, setLook] = useState(chosen), put = (x: Partial<Look>) => { const next = { ...look, ...x }; setLook(next); choose(next); };
  return (<>
    <div className="sh"><div><h1>Appearance</h1><p className="g">Changes apply at once, on this {away ? 'device' : 'computer'}.</p></div><button className={`b${hit('look-reset')}`} data-setting-id="look-reset" onClick={() => put(USUAL)}>Reset</button></div>
    <div className="prev" aria-hidden="true"><Weave steps={SAMPLE} states={STATES} /></div>
    <div className={`tiles${hit('look-theme')}`} data-setting-id="look-theme" role="group" aria-label="Theme">{[...Object.keys(THEMES), 'auto'].map((id) => <Tile key={id} id={id} look={look} on={look.theme === id} onClick={() => put({ theme: id })} />)}</div>
    <div className="opts">{(Object.keys(CHOICES) as (keyof typeof CHOICES)[]).map((k) => { const [name, about, options] = CHOICES[k]; const sid = `look-${k}`; return <div key={k} data-setting-id={sid} className={hit(sid).trim() || undefined}><span><b>{name}</b><p>{about}</p></span><Choose label={name} value={look[k]} options={Object.entries(options)} onChange={(v) => put({ [k]: v })} /></div>; })}</div>
    <h2>Fonts and language</h2><div className="opts"><FontRow slot="app" settingId="look-font-app" hitClass={hit('look-font-app')} look={look} fonts={fonts} put={put} /><FontRow slot="font" settingId="look-font-reading" hitClass={hit('look-font-reading')} look={look} fonts={fonts} put={put} />
      <div className={`lang${hit('look-language')}`} data-setting-id="look-language"><span><b>{language() === 'en' ? 'Language' : <>{'Language'} <bdi lang="en">(Language)</bdi></>}</b><p>{away ? 'The words on this device.' : 'The words of the window, and the language agents write to you in. Documents keep the language you ask for.'}{language() !== 'en' && ' The translation was made by an AI, and some parts still show English.'}</p></span>
      <select className="inp fnt" aria-label="Language" value={language()} onChange={(e) => { const tag = e.target.value; void act(async () => { if (!away) await app.language(tag); onLanguage(tag); }); }}>{Object.entries(LANGUAGES).map(([k, x]) => <option key={k} value={k} lang={k}>{x}</option>)}</select></div><FontRow slot="code" settingId="look-font-code" hitClass={hit('look-font-code')} look={look} fonts={fonts} put={put} /></div>
  </>);
}

const FACTS = [['Files you edit yourself', 'Trellis notices the change and shows what would be redone. Nothing runs until you choose.'], ['What agents can change', 'Agents work in a separate copy. Only accepted work is saved in your folder.'], ['Results from another project', 'Copied in, so each folder is still complete if you move, back up or share it.'], ['Folders that move', 'Trellis asks where the folder went. It never makes an empty one in its place.']];
function Places({ view, act, onOpen, onGo, onLeave, count, hit }: Props & { hit: (id: string) => string }) {
  const [all, setAll] = useState<Folders | null>(null), load = () => app.folders().then(setAll); useEffect(() => { void act(load); }, [view?.folder, count]);
  return (<>
    <div className="sh"><div><h1>Project folders</h1><p className="g">Each project is a normal folder on {away ? 'the computer where Trellis runs' : 'this computer'}. You can open it, copy it and back it up.</p></div></div>
    {all && <><div className={`dfl${hit('folders-home')}`} data-setting-id="folders-home"><div><b>New projects are saved in</b><p className="g">{place(all.home)}</p></div><button className="b here" onClick={() => void act(async () => { await app.setHome(); await load(); })}>Change</button></div>
      <div className={hit('folders-projects').trim() || undefined} data-setting-id="folders-projects"><h2>Your projects</h2>{!all.projects.length && <p className="g">None yet.</p>}
      <table className="proj-folders"><tbody>{all.projects.map((x) => <tr key={x.folder}><td className="pf-name"><b>{x.name}</b></td><td className="pf-path g">{place(x.folder)}{!x.there && <p className="err">The folder is not there now.</p>}</td><td className="pf-acts"><div className="row">{!x.there ? <><button className="b sm here" onClick={onOpen}>Find it</button></>
        : <><button className="b sm here" onClick={() => void act(() => app.showProject(x.folder))}>Show in Finder</button>{view?.folder === x.folder ? <span className="cur-proj">Current project</span> : <button className="b sm" onClick={() => void act(async () => onGo(await app.openAt(x.folder)))}>Open</button>}</>}<button className="b sm" aria-label={`Remove ${x.name}`} onClick={() => onLeave(x)}>Remove</button></div></td></tr>)}</tbody></table></div>
      <div className={hit('folders-how').trim() || undefined} data-setting-id="folders-how"><h2>How Trellis uses a folder</h2><table><tbody>{FACTS.map(([a, b]) => <tr key={a}><td><b>{a}</b></td><td className="g">{b}</td></tr>)}</tbody></table></div></>}
  </>);
}
