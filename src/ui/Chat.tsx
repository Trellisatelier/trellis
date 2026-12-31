// Talking to the coordinator: the box under the work, and the whole conversation as a sheet.
import { dates, said } from '../shared/words.ts';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { atMost, goesOn, progress, settingsOf, sharing } from '../shared/plan.ts';
import type { Card, Change, Message, ProjectView, StepSettings } from '../shared/types.ts';
import { app, list } from './bridge.ts';
import { again, outcome } from './Editor.tsx';
import { Clip, Icon, onEnter } from './fields.tsx';
import { Words } from './Sheet.tsx';
import { ios } from './ios.ts';
import { Speak } from './Voice.tsx';
import { hue } from '../shared/who.ts';

type Act = (f: () => Promise<unknown>) => Promise<boolean>;
type BoxProps = { /** Opens what was said so far, and closes it again. */ onTalk?: () => void; /** It is open. */ talking?: boolean; thinking: boolean; hint: string; draft: string; onDraft: (text: string) => void; act: Act; onSend: () => Promise<void>; onStop: () => Promise<void>; /** Adds files, where there is a project to add them to. */ onAdd?: () => Promise<void> };

/** The words stay in the box until they are safely in the project. */
const Past = () => <Icon d="M3 12a9 9 0 1 0 2.700-6.400L3 8M3 3v5h5M12 7.500V12l3.200 2" />;

export function ChatBox({ thinking, hint, draft, onDraft, act, onSend, onStop, onAdd, onTalk, talking }: BoxProps) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [sending, setSending] = useState(false);
  useLayoutEffect(() => {
    const input = field.current;
    if (!ios || !input || CSS.supports('field-sizing', 'content')) return;
    // Older WebKit versions need an explicit height for multiline drafts.
    const resize = () => { input.style.height = 'auto'; input.style.height = input.scrollHeight + 'px'; };
    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [draft, talking]);
  const send = () => {
    if (!draft.trim() || thinking || sending) return;
    const input = field.current;
    if (ios && !talking && input?.closest('[data-phone]')) onTalk?.();
    setSending(true);
    void act(onSend).then((ok) => {
      if (ok && input?.value === draft) onDraft('');
    }).finally(() => setSending(false));
  };
  return (
    <div className="gb ask" data-talking={talking}>
      {onAdd && <button type="button" className="mic" aria-label="Add files to the project" title="Add files to the project" onClick={() => void act(onAdd)}><Clip /></button>}
      {onTalk && <button type="button" className="mic labeled" aria-label="Conversation" title="Open conversation" aria-pressed={!!talking} onClick={onTalk}><Past /><span>Conversation</span></button>}
      <textarea ref={field} id="chat" aria-label="Message to the coordinator" rows={1} value={draft} placeholder={hint} onChange={(e) => onDraft(e.target.value)}
        onKeyDown={onEnter(send)} />
      <Speak id="chat" value={draft} onChange={onDraft} />
      {thinking ? <button className="b sm" onClick={() => void act(onStop)}>Stop answer</button> : <button className="b k sm" disabled={sending || !draft.trim()} onClick={send}>Send</button>}
    </div>
  );
}

/** The words beside the knot. If they do not fit, the rest is one click away. */
export function Say({ text, short, onMore }: { text: string; short: boolean; onMore: () => void }) {
  const box = useRef<HTMLDivElement>(null), [more, setMore] = useState(false);
  useLayoutEffect(() => { const e = box.current!, look = new ResizeObserver(() => setMore(e.scrollHeight > e.clientHeight + 2)); look.observe(e); return () => look.disconnect(); }, [text]);
  return <><div ref={box} className={short ? 'say two-lines' : 'say'}><Words text={text} /></div>{more && <button className="lk" onClick={onMore}>Read all of it</button>}</>;
}

const STATE = { open: '', approved: 'You approved this plan.', declined: 'You turned this down.', old: 'This no longer applies, because the plan changed or a newer one was proposed.' };

export function PlanCard({ view, message, act, onDone, onOpen }: { view: ProjectView; message: Message; act: Act; onDone?: () => void; onOpen?: (id: string) => void }) {
  const { changes, state } = message.plan!, result = state === 'open' ? outcome(view, changes) : null, all = [...view.project.steps, ...view.project.removed];
  const name = (id: string) => { const add = changes.find((c) => c.do === 'add' && c.id === id); return all.find((s) => s.id === id)?.name ?? (add?.do === 'add' ? add.set.name : id); };
  /** Whether the step will go on without the person. Unknown once the plan is no longer open and the project asks only at key decisions. */
  const goes = (c: Change) => {
    if (c.do === 'remove' || !view.project.keys || c.set.auto) return c.do !== 'remove' && !!c.set.auto;
    const s = result?.steps?.find((x) => (c.do === 'add' ? x.name === c.set.name.replace(/\s+/g, ' ').trim() : x.id === c.id));
    return s && goesOn({ steps: result!.steps!, keys: true }, s);
  };
  const decide = (answer: 'approve' | 'start' | 'no') => void act(() => app.decide(message.id, answer)).then((ok) => ok && answer !== 'no' && onDone?.());
  return (
    <div className={`plan ${state}`}>
      {changes.map((c, i) => <Row key={i} change={c} goes={goes(c)} name={name} old={c.do === 'change' ? all.find((s) => s.id === c.id) : undefined} open={state === 'open'} onOpen={c.do === 'add' && result?.steps && onOpen ? () => { const s = result.steps!.find((x) => x.name === c.set.name.replace(/\s+/g, ' ').trim()); if (s) onOpen(s.id); } : undefined} />)}
      {result?.steps && <p className="g">{progress(view.project.steps, view.states, result.steps)}. Agents do the steps. The inputs come from you.</p>}
      {result ? <div className="pf"><p className={result.problem ? 'err' : 'g'}>{result.problem || again(result.again)}</p><button className="b" onClick={() => decide('no')}>Not now</button>{!result.problem && <><button className="b" onClick={() => decide('approve')}>Approve</button><button className="b k" onClick={() => decide('start')}>Approve and start</button></>}</div> : <p className="g">{message.plan!.by ? `${message.plan!.by} approved this plan in your place.` : STATE[state]}</p>}
    </div>
  );
}

function Row({ change: c, goes, name, old, open, onOpen }: { onOpen?: () => void; change: Change; goes: boolean | undefined; name: (id: string) => string; old?: ProjectView['project']['steps'][number]; open: boolean }) {
  if (c.do === 'remove') return <section><h3><em>Remove</em>{name(c.id)}</h3><p className="g">Its files stay, and it can be put back.</p></section>;
  // of a change, only what really differs is listed
  const was = old?.kind === 'agent' && open ? settingsOf(old) : undefined, s = Object.fromEntries(Object.entries(c.set).filter(([k, v]) => !was || JSON.stringify(v) !== JSON.stringify(was[k as keyof StepSettings]))) as Partial<StepSettings>, asked = c.set.format === 'you' || (old?.kind === 'you' && !!old.goal);
  return (
    <section><h3><em>{c.do === 'add' ? 'New' : 'Change'}</em>{c.do === 'add' ? c.set.name : name(c.id)}{onOpen && <button className="b sm" aria-label={`Open ${c.do === 'add' ? c.set.name : ''}`} onClick={onOpen}>Open</button>}</h3>
      {c.do === 'change' && s.name && <p>New name: {s.name}</p>}{s.goal && <p>{s.goal}</p>}
      <dl>{s.needs && s.needs.length > 0 && <><dt>{asked ? 'Asked of you after' : 'Can open'}</dt><dd>{list(s.needs.map(name))}</dd></>}{s.limit && <><dt>Length</dt><dd>{atMost(s.limit)}, counted by a program</dd></>}
        {!!s.page?.length && <><dt>Its page has</dt><dd>{list(s.page.map((x) => x.title))}</dd></>}
        {!asked && s.checks && <><dt>Accepted only if</dt><dd>{s.checks.length ? <ul>{s.checks.map((x) => <li key={x}>{x}</li>)}</ul> : 'No checks of its own'}</dd></>}
        {!!s.reviewers?.length && <><dt>Reviewed by</dt><dd>{list(s.reviewers.map((x) => x.name))}</dd></>}{!asked && !s.reviewers && s.worker && <><dt>{s.format === 'ideas' ? 'Ideas from' : 'Done by'}</dt><dd><i className="dot" style={{ background: hue(s.worker.provider) }} /> {s.worker.name}</dd></>}{!asked && s.checker && <><dt>{s.format === 'ideas' ? 'And from' : 'Checked by'}</dt><dd><i className="dot" style={{ background: hue(s.checker.provider) }} /> {s.checker.name}</dd></>}{s.third && <><dt>And from</dt><dd><i className="dot" style={{ background: hue(s.third.provider) }} /> {s.third.name}</dd></>}{was?.checker && s.checker === null && <><dt>Checked by</dt><dd>Nobody</dd></>}{was?.third && s.third === null && <><dt>Third model</dt><dd>None</dd></>}
        {c.do === 'add' && s.format && s.format !== 'md' && <><dt>Makes</dt><dd>{{ tex: 'A typeset PDF, with LaTeX', src: 'A list of sources. It sends short search words to paper databases and the web, never your files', code: 'A program. You read it before anything runs', run: 'A report on what a program calculated. Programs run on this computer without internet, or you run them on your own hardware', pick: 'Two to four options. You choose', ideas: 'Three ideas from each model. You choose one', review: 'One review from each model, without seeing the others', deck: 'Slides for a talk, as a LaTeX PDF', slides: 'AI-designed editable slides, directly editable in Trellis', you: 'Nothing by itself. You provide it' }[s.format]}</dd></>}
        {(s.skill || (was?.skill && s.skill === null)) && <><dt>Skill</dt><dd>{s.skill?.name ?? 'None'}</dd></>}
        {!asked && s.auto !== undefined && goes !== undefined && <><dt>When finished</dt><dd>{goes ? <b>Goes on without asking you, if every check passes</b> : s.format === 'pick' || s.format === 'ideas' ? 'Waits for your choice' : s.lock ? 'Waits for your approval, and is then locked' : 'Waits for your approval'}</dd></>}</dl></section>
  );
}

const when = (t: string) => new Date(t).toLocaleString(dates(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** The whole conversation. What belongs to a message, such as a plan, is given by the page. */
export function Conversation({ chat, thinking, empty, onClose, children }: { chat: Message[]; thinking: string | null; empty: string; onClose: () => void; children: (m: Message) => ReactNode }) {
  const end = useRef<HTMLDivElement>(null), last = chat.at(-1);
  useEffect(() => { end.current?.lastElementChild?.scrollIntoView({ block: last?.plan || last?.shares ? 'start' : 'end' }); }, [last?.id, thinking]);
  return (
    <main className="sheet"><div className="edge" /><div className="dh plain"><div className="r"><h1>Conversation</h1><div className="row"><button className="ib" aria-label="Close" onClick={onClose}>×</button></div></div></div>
      <div className="scr"><div className="bd talk" ref={end}>
        {!chat.length && <p className="g">{empty}</p>}
        {chat.map((m) => <article key={m.id} className={`m by-${m.who}`}><p className="g">{m.who === 'you' ? 'You' : m.who === 'app' ? 'Trellis' : m.model} <time>{when(m.at)}</time></p>{m.who === 'coordinator' ? <Words text={m.text} /> : <p className="said">{m.who === 'app' ? said(m.text) : m.text}</p>}{children(m)}</article>)}
        {thinking && <p className="g">{thinking}…</p>}
      </div></div></main>
  );
}

const SHARE = { open: '', approved: 'You approved this.', declined: 'You turned this down.', old: 'This no longer applies, because there is a newer suggestion.' };
/** One suggested result. What it would do is worked out by the app, not by the coordinator. */
export function ShareCard({ all, message, which, act }: { all: Card[]; message: Message; which: number; act: Act }) {
  const s = message.shares![which]!, now = s.state === 'open' ? sharing(all, s) : null, settle = (yes: boolean) => void act(() => app.settle(message.id, which, yes));
  return (
    <div className={`plan ${s.state}`}><section><h3><em>Bring in</em>{s.name}</h3><dl><dt>From</dt><dd>{s.project}</dd><dt>Into</dt><dd>{s.into}</dd><dt>Opened by</dt><dd>{s.used.length ? list(s.used) : 'No step yet'}</dd></dl></section>
      {now ? <div className="pf"><p className={now.problem ? 'err' : 'g'}>{now.problem || again(now.again)}</p><button className="b" aria-label={`Not now: ${s.name}`} onClick={() => settle(false)}>Not now</button>{!now.problem && <button className="b k" aria-label={`Approve ${s.name}`} onClick={() => settle(true)}>Approve</button>}</div> : <p className="g">{SHARE[s.state]}</p>}</div>
  );
}
