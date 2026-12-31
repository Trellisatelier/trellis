// Adding a step from the person's own words, or changing one. The weave above shows the change before it is saved.
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { modelsOf, otherWriters, rulesText, apply, builtOn, byProgram, goesOn, redone, settingsOf, using as opening } from '../shared/plan.ts';
import type { AgentInfo, Change, ProjectView, Step, StepSettings, Usual } from '../shared/types.ts';
import { app, away, list, plain } from './bridge.ts';
import { hue } from '../shared/who.ts';
import { onEnter, StepFields } from './fields.tsx';
import { Blank, kindOf, Sketch } from './Pages.tsx';
import { Chooser } from './Skills.tsx';
import { Speak } from './Voice.tsx';
import { inputSize } from '../shared/inputSize.ts';
import { colorOf } from './Weave.tsx';

/** What a change would do, worked out by the same rules that will make it. */
export function outcome(view: ProjectView, changes: Change[]): { steps: Step[] | null; again: string[]; problem: string } {
  try { const steps = apply(view.project.steps, changes);
    for (const s of steps) {
      const old = view.project.steps.find((x) => x.id === s.id);
      if (s.kind !== 'agent' || !view.inputSizes || (old && rulesText(old) === rulesText(s))) continue;
      const { problem } = inputSize(s, { ...view.project, steps }, view.inputSizes);
      if (problem) return { steps, again: [], problem };
    }
    return { steps, again: redone(view.project.steps, steps, (id) => !!view.project.versions[id]?.length || view.project.attempts[id]?.state === 'ready').map((s) => s.name), problem: '' }; }
  catch (e) { return { steps: null, again: [], problem: plain(e) }; }
}
export const again = (names: string[]) => (names.length ? `${list(names)} would have to be done again. ${names.length === 1 ? 'Its' : 'Their'} current versions are kept.` : 'Nothing that is finished has to be done again.');

type Props = { view: ProjectView; agents: AgentInfo[]; usual: Usual | null; id: string | null; using?: string; preset?: StepSettings | undefined; proposed?: boolean | undefined; onCreateOtherSlideFormat?: ((sourceStep: Step) => void) | undefined; act: (f: () => Promise<unknown>) => Promise<boolean>; onPreview: (steps: Step[] | null) => void; onClose: () => void; change: (changes: Change[]) => Promise<void> };

/** Where the person says what they want. The same box makes the step and changes it. */
function Wish({ first, making, words, onWords, onSend, usingName }: { /** There is no step yet. */ first: boolean; making: boolean; words: string; onWords: (t: string) => void; onSend: (t: string) => void; usingName?: string }) {
  const box = <textarea id="wish-step" aria-label={first ? 'What the step should do' : 'What should be different'} rows={first ? 3 : 1} value={words} readOnly={making} placeholder={first ? (usingName ? `For example: describe what this step should do with ${usingName}` : 'For example: compare the three papers and show their methods in a table') : 'Say what should be different'} onChange={(e) => onWords(e.target.value)} onKeyDown={onEnter(() => onSend(words))} />;
  const tools = <><Speak id="wish-step" value={words} onChange={onWords} onHeard={onSend} /><button type="button" className="b k sm" disabled={making || !words.trim()} onClick={() => onSend(words)}>{making ? 'Working…' : first ? 'Make the step' : 'Change it'}</button></>;
  return first ? <div className="gb big">{box}<div className="row"><span className="sp" />{tools}</div></div> : <div className="gb ask">{box}{tools}</div>;
}

export function Editor({ view, agents, usual, id, using, preset, proposed, onCreateOtherSlideFormat, act, onPreview, onClose, change }: Props) {
  const steps = view.project.steps, me = steps.find((s) => s.id === id), start = useMemo(() => ({ set: me ? settingsOf(me) : preset ?? null, users: steps.filter((s) => id && s.needs.includes(id)).map((s) => s.id) }), []);
  const [set, setSet] = useState<StepSettings | null>(start.set), [uses, setUses] = useState(start.users), [picking, setPicking] = useState(false), [words, setWords] = useState(''), [note, setNote] = useState(''), [making, setMaking] = useState(false), [details, setDetails] = useState(!!me || !!preset);
  const live = useRef(true); useEffect(() => { live.current = true; if (!me && !preset) document.getElementById('wish-step')?.focus(); return () => { live.current = false; }; }, []);
  const uniqueName = (base: string) => {
    const taken = new Set([...steps, ...view.project.removed].map((s) => s.name.toLowerCase()));
    if (!taken.has(base.toLowerCase())) return base;
    for (let i = 2; ; i++) { const n = `${base} ${i}`; if (!taken.has(n.toLowerCase())) return n; }
  };
  const defaultNeeds = () => {
    if (using) return [using];
    const preferred = steps.filter((s) => !s.slides && (s.runs || /\.tex$/i.test(s.file) || /results|paper/i.test(s.name))).slice(-2).map((s) => s.id);
    return preferred.length ? preferred : steps.slice(-1).map((s) => s.id);
  };
  const startManual = (format: StepSettings['format']) => {
    if (!usual) return;
    const isSlides = format === 'slides';
    setSet({
      name: isSlides ? uniqueName('Editable slides') : '',
      goal: isSlides ? 'Design a clear, presentation-ready 16:9 editable slide deck (about 8 slides) summarizing the question, method, key findings, charts with large readable labels, and limitations.' : '',
      checks: isSlides ? ['Each slide makes one clear point with readable typography', 'It says nothing that the source files do not support'] : [],
      needs: defaultNeeds(),
      worker: usual.worker,
      checker: usual.checker,
      minutes: 0,
      tries: 2,
      auto: false,
      skill: null,
      limit: isSlides ? { of: 'pages', most: 10 } : null,
      lock: false,
      page: null,
      third: null,
      reviewers: null,
      format,
    });
    setDetails(true);
  };
  const [bulk, setBulk] = useState('');
  const matches = useMemo(() => me && set ? otherWriters(view, me, set.worker) : [], [view, me, set]);
  const assignment = JSON.stringify([set?.worker, matches.map((s) => s.id)]);
  const changes = useMemo<Change[]>(() => (!set ? [] : [id ? { do: 'change', id, set } : { do: 'add', id: 'new step', set: { ...set, name: set.name || 'New step', goal: set.goal || '…' } }, ...opening(steps, id ?? 'new step', uses),
    ...(bulk === assignment ? matches.map((s) => ({ do: 'change' as const, id: s.id, set: { worker: set.worker } })) : [])]), [set, uses, view, bulk, assignment, matches]);
  const now = outcome(view, changes), missing = !set ? '' : !set.name.trim() ? 'Give the step a name.' : !set.goal.trim() ? set.format === 'you' ? 'Say what is needed.' : 'Say what it should do.' : '';
  useEffect(() => { onPreview(set ? now.steps : null); return () => onPreview(null); }, [changes]);
  /** The words become a step, or change the one that is here. Until it is added, this is only on this page. */
  const make = (text: string) => {
    if (!text.trim() || making) return; setMaking(true);
    void act(async () => { const d = await app.draft(text, set && { ...(id ? { id } : {}), set, uses }, using); if (!live.current) return; setSet(d.set); setUses(d.uses); setNote(d.note); setWords(''); if (!me) setDetails(false); }).finally(() => { if (live.current) setMaking(false); });
  };
  if (!me && !usual) return <main className="sheet"><div className="edge" /><div className="none bd"><h2>Models from two companies must be connected</h2><p>One does the work and the other checks it.</p><div><button className="b" onClick={onClose}>Close</button></div></div></main>;
  if (picking && set) return <main className="sheet"><div className="edge" /><div className="dh plain"><div className="r"><h1>Skill for {set.name.trim() || 'this step'}</h1><button className="ib" aria-label="Close without saving" onClick={onClose}>×</button></div></div>
    <Chooser value={set.skill ?? null} step={set} users={(k) => steps.filter((s) => s.skill?.id === k).map((s) => s.name)} onPick={(skill) => { setSet({ ...set, skill }); setPicking(false); }} onBack={() => setPicking(false)} /></main>;
  const under = id ? builtOn(steps, id) : new Set<string>(), over = (s: Step) => !!set?.needs.some((n) => builtOn(steps, s.id).has(n));
  const feedback = steps.filter((s) => me?.feedback?.[s.id] !== undefined).map((s) => ({ step: s, version: me!.feedback![s.id]! }));
  const sourceStep = !me && using ? steps.find((s) => s.id === using) : undefined;
  const step = now.steps?.find((s) => (id ? s.id === id : !steps.some((x) => x.id === s.id))), fields = details || !step || !!missing;
  return (
    <main className="sheet"><div className="edge" /><div className="dh plain"><div className="r"><h1>{me ? `Edit ${me.name}` : set?.name || (sourceStep ? `Add a step using ${sourceStep.name}` : 'Add a step')}</h1><div className="row">{set && step && <div className="seg" role="group" aria-label="What to show"><button aria-pressed={!fields} onClick={() => setDetails(false)}>Its page</button><button aria-pressed={fields} onClick={() => setDetails(true)}>Details</button></div>}<button className="ib" aria-label="Close without saving" onClick={onClose}>×</button></div></div></div>
      <div className="scr"><div className="bd">
        {!set ? <div className="wish"><h2>What should this step do?</h2>{sourceStep && <p className="row using-banner"><span className="g">Uses</span><span className="chip"><i className="dot" style={{ background: colorOf(sourceStep) }} />{sourceStep.name}</span><span className="g">This new step will automatically open {sourceStep.name}.</span></p>}<Wish first making={making} words={words} onWords={setWords} onSend={make} usingName={sourceStep?.name} />
            {making ? <div className="desk making" role="status" aria-label="Making the step"><div><div className="pane"><h3>Making the step</h3><Sketch d="lines" /></div></div><aside><div className="pane"><h3>And its page</h3><Sketch d="list" /></div></aside></div>
              : <><p className="g">{away ? 'Say it in your own words.' : 'Type it, or hold right ⌥ and say it, in your own words.'} Trellis makes the step and its page, and you see both before anything is added.</p>
                <div className="row" role="group" aria-label="Direct step templates">
                  <button type="button" className="b sm" onClick={() => startManual('slides')}>Add editable AI slides…</button>
                  <button type="button" className="b sm" onClick={() => startManual('md')}>Set up step manually…</button>
                </div></>}
            {view.project.removed.length > 0 && !making && <p className="why row">Put back a step you removed: {view.project.removed.map((s) => <button key={s.id} className="b sm" onClick={() => void act(() => app.returnStep(s.id)).then((ok) => ok && onClose())}>{s.name}</button>)}</p>}</div>
        : <div className="made"><Wish first={false} making={making} words={words} onWords={setWords} onSend={make} />{note && <p className="note g">{note}</p>}
            <div className={making ? 'making' : ''}>{fields || !step ? <StepFields size={step?.kind === 'agent' && view.inputSizes ? inputSize(step, { ...view.project, steps: now.steps! }, view.inputSizes) : undefined} given={me?.given ?? me?.goal} limits={me && view.limits?.[me.id]} onSuggest={making ? undefined : () => make(`Keep the name “${set.name.trim()}” and what it makes. Write the instructions and the checks for it: what the result has to contain, and the usual mistakes to avoid.`)} keys={!!view.project.keys} onSkill={() => setPicking(true)} made={!!me && !proposed} onOtherSlideFormat={me && !proposed && onCreateOtherSlideFormat ? () => onCreateOtherSlideFormat(me) : undefined} agents={agents} value={set} onChange={setSet} feedback={feedback} before={steps.filter((s) => !under.has(s.id) && me?.feedback?.[s.id] === undefined)} after={steps.filter((s) => s.kind === 'agent' && s.id !== id && !over(s) && (!id || s.feedback?.[id] === undefined))} uses={uses} onUses={setUses} />
              : <><Blank s={step} kind={kindOf(step, now.steps!)} steps={now.steps!} head="" says={step.goal ?? ''} limits={me && view.limits?.[me.id]} />
                {step.kind === 'agent' && <><h2>Accepted only if</h2><ul className="tst">{[...byProgram(set.format, steps.some((s) => s.runs && (set.needs.includes(s.id) || !!me?.feedback?.[s.id])), step.limit, step.page, !!step.checker), ...step.checks!].map((c) => <li key={c}><span>{c}</span></li>)}</ul>
                <p className="who">{modelsOf(step).map((c, i) => <Fragment key={i}>{i > 0 && <span className="g">{step.ideas || step.reviews ? 'and' : 'checked by'}</span>}<span className="mname"><i className="dot" style={{ background: hue(c.provider) }} />{c.name}</span></Fragment>)}{step.skill && <span className="g">with the skill {step.skill.name}</span>}<span className="g">{goesOn({ ...view.project, steps: now.steps ?? steps }, step) ? 'Goes on by itself if every check passes' : 'Waits for you when it is finished'}</span></p></>}</>}</div></div>}
      </div></div>
      {set && matches.length > 0 && <label className="why"><input type="checkbox" checked={bulk === assignment} onChange={(e) => setBulk(e.target.checked ? assignment : '')} />
        Also use {set.worker.name} for these unstarted steps in this project · {list(matches.map((s) => s.name))}</label>}
      {set && <div className="ft"><p className={now.problem && !missing ? 'err' : 'g'}>{missing || now.problem || again(now.again)}</p><button className="b" onClick={onClose}>Cancel</button><button className="b k" disabled={!!(missing || now.problem) || making} onClick={() => void act(() => change(changes)).then((ok) => ok && onClose())}>{me ? 'Save changes' : 'Add the step'}</button></div>}</main>
  );
}
