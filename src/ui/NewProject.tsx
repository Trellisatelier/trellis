import { said } from '../shared/words.ts';
import { useEffect, useState } from 'react';
import type { AgentInfo, Choice, ProjectView } from '../shared/types.ts';
import { TEMPLATES } from '../shared/templates.ts';
import { app, place, plain } from './bridge.ts';
import { Clip, onEnter } from './fields.tsx';
import { Knot } from './Logo.tsx';
import { Speak } from './Voice.tsx';

const name = (p: string) => p.split('/').at(-1)!;

export function NewProject({ agents, coordinator, asked, onMade, onOpen, onAgents, onSettings }: { onSettings: () => void; agents: AgentInfo[]; coordinator?: Choice; /** Grows each time the logo is pressed. */ asked: number; onMade: (v: ProjectView) => void; onOpen: () => void; onAgents: () => void }) {
  const [question, setQuestion] = useState(''), [files, setFiles] = useState<string[]>([]), [home, setHome] = useState(''), [folder, setFolder] = useState(''), [error, setError] = useState(''), [making, setMaking] = useState(false), [ready, setReady] = useState(''), [alone, setAlone] = useState(false);
  const plan = TEMPLATES.find((t) => t.id === ready);
  useEffect(() => { document.getElementById('question')?.focus(); }, [asked]);

  useEffect(() => { void app.folders().then((f) => setHome(f.home), () => {}); }, []);
  const attempt = async (f: () => Promise<void>) => { setError(''); try { await f(); } catch (e) { setError(plain(e)); } };
  const send = () => { if (question.trim() && !making) void attempt(async () => { setMaking(true); try { onMade(await app.create({ ...(folder ? { folder } : {}), question, files, coordinator: coordinator! }, ready || 'plan', alone)); } finally { setMaking(false); } }); };

  if (!coordinator) return (
    <main className="page"><div className="cen start"><Knot /><h1>Trellis needs models from two companies</h1>
      {agents.filter((a) => !a.ok).map((a) => <p key={a.provider}>{a.note}</p>)}
      <p className="g">One does the work and the other checks it, so both are needed. Claude and Codex are enough, and other services can be connected in Settings.</p>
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
          <button type="button" className="mic" aria-label="Attach files" title="Attach files: PDF, text, CSV, LaTeX or pictures" onClick={() => attempt(async () => { const f = await app.pickFiles(); setFiles((x) => [...new Set([...x, ...f])]); })}><Clip /></button><span className="sp" />
          <Speak id="question" value={question} onChange={setQuestion} />
          <button className="b k sm" disabled={!question.trim() || making} onClick={send}>{making ? 'Starting…' : 'Send'}</button></div>
      </div>
      {error && <p className="err" role="alert">{error}</p>}
      <div className="tpl" role="group" aria-label="How to plan it">{[{ id: '', name: 'Let the coordinator plan it' }, ...TEMPLATES].map((t) => <button key={t.id} className="tog" aria-pressed={ready === t.id} onClick={() => setReady(t.id)}>{said(t.name)}</button>)}</div>
      <p className="g">{plan ? said(plan.says) : 'The coordinator reads what you wrote and proposes the steps.'} {alone ? 'An AI then approves the plan and makes every later decision in your place. It says why each time, and you can take over at any time.' : 'No work starts until you approve.'}</p>
      <label className="alone"><input type="checkbox" checked={alone} onChange={(e) => setAlone(e.target.checked)} />Let AI make every decision</label>
      <p className="g save"><span>{folder ? `Saved in ${place(folder)}` : home && `Saved in a new folder in ${place(home)}`}</span><button className="lk here" onClick={() => attempt(async () => { const f = await app.pickFolder(); if (f) setFolder(f); })}>Change</button></p>
    </div></main>
  );
}
