import { pickInputs } from './InputPicker.tsx';
import { listed, said } from '../shared/words.ts';
import { useEffect, useState, type ReactNode } from 'react';
import type { AgentInfo, Choice, ProjectView, ReviewLevel } from '../shared/types.ts';
import { firstCoordinator, isSmall } from '../shared/plan.ts';
import { TEMPLATES, templateSteps, type Template } from '../shared/templates.ts';
import { app, place, plain } from './bridge.ts';
import { Clip, onEnter } from './fields.tsx';
import { Knot } from './Logo.tsx';
import { Speak } from './Voice.tsx';

const name = (p: string) => p.split('/').at(-1)!;

/** Texts of which one is shown. They all take the room of the longest one, so nothing around them moves when another is chosen. */
const OneOf = ({ at, children }: { at: number; children: ReactNode[] }) => <div className="one-of">{children.map((c, i) => <p key={i} className={`g${i === at ? '' : ' away'}`}>{c}</p>)}</div>;

function Preview({ plan, level, attached }: { plan: Template; level: ReviewLevel; attached: boolean }) {
  const steps = templateSteps(plan, level, attached);
  const checked = steps.filter((s) => s.checked && s.format !== 'ideas');
  const groupWork = steps.filter((s) => s.format === 'ideas' || s.format === 'review');
  const groups = [
    ['Second model', checked],
    ['Multiple models', groupWork],
    ['Writer only', steps.filter((s) => !s.checked && s.format !== 'review' && s.format !== 'you')],
    ['You', steps.filter((s) => s.format === 'you')],
  ] as const;
  return <details className="plan-preview">
    <summary><span aria-live="polite">{steps.filter((s) => s.format !== 'you').length} steps · {checked.length + groupWork.length} using multiple models{groups[3][1].length > 0 && ' · ' + groups[3][1].length + (groups[3][1].length === 1 ? ' input' : ' inputs') + ' from you'}</span></summary>
    <dl>{groups.map(([label, rows]) => rows.length > 0 && <div key={label}>
      <dt>{said(label)}</dt><dd>{listed(rows.map((s) => said(s.name)))}</dd>
    </div>)}</dl>
  </details>;
}

export function NewProject({ agents, coordinator, asked, onMade, onOpen, onAgents, onSettings }: { onSettings: () => void; agents: AgentInfo[]; coordinator?: Choice; /** Grows each time the logo is pressed. */ asked: number; onMade: (v: ProjectView) => void; onOpen: () => void; onAgents: () => void }) {
  const [question, setQuestion] = useState(''), [files, setFiles] = useState<string[]>([]), [home, setHome] = useState(''), [folder, setFolder] = useState(''), [error, setError] = useState(''), [making, setMaking] = useState(false), [ready, setReady] = useState(''), [asks, setAsks] = useState<'keys' | 'all' | 'ai'>('keys');
  const [review, setReview] = useState<ReviewLevel>('basic');
  const worker = coordinator ?? firstCoordinator(agents);
  const quick = !coordinator || ready === 'quick';
  const plan = quick ? undefined : TEMPLATES.find((t) => t.id === ready);
  const small = !plan && files.length < 4 && isSmall(question);
  const example = plan?.id === 'paper'
    ? 'Compare two teaching methods using simulated data. Report uncertainty and explain the limits of the comparison.'
    : 'Plan a one-year pilot to improve school attendance. Identify the evidence, budget and funding requirements still needed.';
  useEffect(() => { document.getElementById('question')?.focus(); }, [asked]);

  useEffect(() => { void app.folders().then((f) => setHome(f.home), () => {}); }, []);
  const attempt = async (f: () => Promise<void>) => { setError(''); try { await f(); } catch (e) { setError(plain(e)); } };
  const send = () => {
    if (!worker || !question.trim() || making) return;
    void attempt(async () => {
      setMaking(true);
      try {
        const input = { ...(folder ? { folder } : {}), question, files, coordinator: worker };
        onMade(await app.create(input, quick ? 'quick' : ready || 'plan', !quick && (asks === 'ai' || (asks === 'keys' && 'keys')), plan && !quick ? review : undefined));
      } finally { setMaking(false); }
    });
  };

  if (!worker) return (
    <main className="page"><div className="cen start"><Knot /><h1>Connect a model to start</h1>
      {agents.filter((a) => !a.ok).map((a) => <p key={a.provider}>{a.note}</p>)}
      <p className="g">One model can write a quick draft. Connect models from two companies for multi-step plans and independent review.</p>
      <div className="row"><button className="b k" onClick={onSettings}>Open Settings</button><button className="b" onClick={onAgents}>Check again</button><button className="b here" onClick={onOpen}>Open a project</button></div>
    </div></main>
  );
  return (
    <main className="page"><div className="cen start">
      <Knot /><h1>What do you want to find out or make?</h1>
      <div className="gb big">
        <textarea id="question" aria-label="What you want to find out or make" rows={3} value={question} placeholder={plan ? said(plan.prompt) : 'Describe it in your own words'} readOnly={making} onChange={(e) => setQuestion(e.target.value)} onKeyDown={onEnter(send)} />
        {files.length > 0 && <div className="chips">{files.map((f) => <span key={f} className="chip">{name(f)}<button className="x" aria-label={`Remove ${name(f)}`} onClick={() => setFiles(files.filter((x) => x !== f))}>×</button></span>)}</div>}
        <div className="row">
          <button type="button" className="mic" aria-label="Attach files" title="Attach files: PDF, text, CSV, LaTeX or pictures" onClick={() => attempt(async () => { const f = await pickInputs(); setFiles((x) => [...new Set([...x, ...f])]); })}><Clip /></button><span className="sp" />
          {plan && !question.trim() && !making && <button type="button" className="lk" onClick={() => {
            setQuestion(said(example)); document.getElementById('question')?.focus();
          }}>Use example</button>}
          <Speak id="question" value={question} onChange={setQuestion} />
          <button className="b k sm" disabled={!question.trim() || making} onClick={send}>{making ? 'Starting…' : 'Send'}</button></div>
      </div>
      {error && <p className="err" role="alert">{error}</p>}
      {coordinator && <div className="tpl" role="group" aria-label="How to plan it">{[{ id: '', name: 'Let the coordinator plan it' }, ...TEMPLATES, { id: 'quick', name: 'Quick draft' }].map((t) => <button key={t.id} className="tog" aria-pressed={ready === t.id} disabled={making} onClick={() => setReady(t.id)}>{said(t.name)}</button>)}</div>}
      {quick ? <>
        <p className="g">One draft by {worker.name} using your question and attachments. You approve the inputs and review the result yourself.</p>
        {!coordinator && <div className="row"><button className="lk" onClick={onSettings}>Connect a second company for multi-step plans</button><button className="lk" onClick={onAgents}>Check again</button></div>}
      </> : <>
      {plan && <div className="review-level">
        <div className="seg" role="group" aria-label="Review level">{(['basic', 'standard', 'rigorous'] as const).map((level) =>
          <button key={level} disabled={making} aria-pressed={review === level} onClick={() => setReview(level)}>{level === 'basic' ? 'Basic' : level === 'standard' ? 'Standard' : 'Rigorous'}</button>)}</div>
        <OneOf at={['basic', 'standard', 'rigorous'].indexOf(review)}>
          {plan.id === 'grant' ? 'Compare directions and get panel feedback.' : 'Review the code and repeat the same program locally.'}
          {plan.id === 'grant' ? 'Also check requirements, budget, proposal, summary and submission.' : 'Add a second model for key results and deliverables, including a second calculation for local experiments.'}
          {plan.id === 'grant' ? 'Check every eligible step. Uses more model calls.' : 'Add a second model to every eligible step, including a second calculation for local experiments. Uses more model calls.'}
        </OneOf>
        <Preview plan={plan} level={review} attached={files.length > 0} />
      </div>}
      {plan ? <p className="g">{said(plan.says)}</p> : <OneOf at={small ? 1 : 0}>
        {'The coordinator reads what you wrote and proposes the steps.'}
        <>This looks like a short job. A quick draft takes one step and one model. <button type="button" className="lk" disabled={making || !small} onClick={() => setReady('quick')}>Use Quick draft</button></>
      </OneOf>}
      <div className="review-level"><div className="seg" role="group" aria-label="When to ask you">{([['keys', 'Ask me at key decisions'], ['all', 'Ask me at every step'], ['ai', 'Let AI make every decision']] as const).map(([id, label]) =>
        <button key={id} disabled={making} aria-pressed={asks === id} onClick={() => setAsks(id)}>{label}</button>)}</div>
        <OneOf at={['keys', 'all', 'ai'].indexOf(asks)}>
          <>{'No work starts until you approve.'} {'It stops for choices, sources, programs, budgets and final documents, and wherever a check finds something. Other steps go on, some after program checks only.'}</>
          {'No work starts until you approve.'}
          {'An AI then approves the plan and makes every later decision in your place. It says why each time, and you can take over at any time.'}
        </OneOf></div></>}
      <p className="g save"><span>{folder ? `Saved in ${place(folder)}` : home && `Saved in a new folder in ${place(home)}`}</span><button className="lk here" onClick={() => attempt(async () => { const f = await app.pickFolder(); if (f) setFolder(f); })}>Change</button></p>
    </div></main>
  );
}
