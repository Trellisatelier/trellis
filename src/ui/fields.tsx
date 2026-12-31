import { useState, type KeyboardEvent } from 'react';
import { byProgram, excludesReferences, modelsOf, MOST_REVIEWERS, other, reviewersOf, sameModel, thirdOf, usualOf, wantsChecker } from '../shared/plan.ts';
import type { AgentInfo, Choice, Provider, Step, StepSettings } from '../shared/types.ts';
import { ios } from './ios.ts';
import { list } from './bridge.ts';
import { SkillIcon } from './Skills.tsx';
import { Speak } from './Voice.tsx';
import { colorOf } from './Weave.tsx';
import { hue, leads, maker, nameOf, PROGRAMS, single } from '../shared/who.ts';

export const Icon = ({ d }: { d: string }) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
export const Clip = () => <Icon d="M20.500 11.500l-8.600 8.600a5.500 5.500 0 0 1-7.800-7.800l8.900-8.900a3.700 3.700 0 0 1 5.200 5.200l-8.900 8.900a1.800 1.800 0 0 1-2.600-2.600l8.200-8.200" />;
/** In the iOS app Return inserts a line break. Send with the button or Command-Return. */
export const onEnter = (send: () => void) => (e: KeyboardEvent<HTMLTextAreaElement>) => { if (e.key === 'Enter' && (!ios || e.metaKey) && !e.shiftKey && !e.altKey && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); if (!e.repeat) send(); } };

/** Every box for writing can also be spoken into. */
export function TextBox({ id, label, value, onChange, placeholder, rows = 3 }: { id: string; label: string; value: string; onChange: (v: string) => void; placeholder?: string; rows?: number }) {
  return (
    <div className="gb">
      <textarea id={id} aria-label={label} rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      <Speak id={id} value={value} onChange={onChange} />
    </div>
  );
}

const isProgram = (p: string) => (PROGRAMS as readonly string[]).includes(p), who = (c: Choice) => (single(c.provider) ? nameOf(c.provider) : c.name);
const EFFORT: Record<string, string> = { low: 'Thinks briefly', medium: 'Thinks normally', high: 'Thinks hard', xhigh: 'Thinks harder', max: 'Thinks longest', ultra: 'Thinks longest, with helpers', persistent: 'Keeps going' };
/** The checker is always from another company, so it may have to change too. */
export const workedBy = (agents: AgentInfo[], worker: Choice, checker: Choice | null) => { if (!checker || maker(worker) !== maker(checker)) return { worker }; const a = agents.find((x) => x.ok && other(x, worker).length), m = a && other(a, worker)[0]; return { worker, checker: m ? { provider: a!.provider, model: m.id, name: m.name, effort: m.effort } : checker }; };
const key = (c: { provider: Provider; model: string }) => (single(c.provider) ? c.model : `${c.provider} ${c.model}`); // two services can offer the same model

export function ModelPick({ agents, value, onChange, onNone, label, not, taken, lead }: { /** There can also be nobody. */ onNone?: () => void; /** For the coordinator. */ lead?: boolean; agents: AgentInfo[]; value: Choice | null; onChange: (c: Choice) => void; label: string; not?: Choice; /** Models that are used already. */ taken?: Choice[] }) {
  const offered = agents.filter((a) => a.ok && (!lead || leads(a.provider))).map((a) => ({ ...a, models: other(a, not).filter((m) => !taken?.some((t) => sameModel(t, { provider: a.provider, model: m.id }))) })).filter((a) => a.models.length), all = offered.flatMap((a) => a.models.map((m) => ({ ...m, provider: a.provider, key: key({ provider: a.provider, model: m.id }) }))), now = value && all.find((m) => m.key === key(value)), effort = value?.effort ?? '';
  return (
    <div className="mp">
      <i className="dot" style={{ background: value ? hue(value.provider) : 'var(--line)' }} />
      <select aria-label={label} title={value ? value.name : 'Nobody'} value={value ? key(value) : ''} onChange={(e) => { const m = all.find((x) => x.key === e.target.value); if (!m) onNone?.(); else onChange({ provider: m.provider, model: m.id, name: m.name, effort: m.efforts.includes(effort) ? effort : m.effort }); }}>
        {(onNone || !value) && <option value="">Nobody</option>}
        {value && !now && <option value={key(value)}>{value.name} {agents.find((a) => a.provider === value.provider)?.ok ? '(not offered now)' : '(not connected)'}</option>}
        {offered.map((a) => <optgroup key={a.provider} label={a.name ?? nameOf(a.provider)}>{a.models.map((m) => <option key={m.id} value={key({ provider: a.provider, model: m.id })}>{m.name}</option>)}</optgroup>)}
      </select>
      {value && !!now?.efforts.length && <select aria-label={`${label}: how hard it thinks`} title={EFFORT[value.effort] ?? value.effort} value={value.effort} onChange={(e) => onChange({ ...value, effort: e.target.value })}>{now.efforts.map((x) => <option key={x} value={x}>{EFFORT[x] ?? x}</option>)}</select>}
    </div>
  );
}

const Chips = ({ label, items, on, onChange, none }: { label: string; items: Step[]; on: string[]; onChange: (ids: string[]) => void; none: string }) => (
  <div className="chips" role="group" aria-label={label}>{items.map((s) => <button type="button" key={s.id} className="tog" aria-pressed={on.includes(s.id)} onClick={() => onChange(on.includes(s.id) ? on.filter((x) => x !== s.id) : [...on, s.id])}><i className="dot" style={{ background: colorOf(s) }} />{s.name}</button>)}{!items.length && <span className="g">{none}</span>}</div>
);

export const Pick = <T extends number | string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (n: T) => void }) => (
  <div className={options.length > 4 ? 'chips' : 'seg'} role="group" aria-label={label}>{options.map(([n, t]) => <button type="button" key={n} className={options.length > 4 ? 'tog' : undefined} aria-pressed={n === value} onClick={() => onChange(n)}>{t}</button>)}</div>
);

/** Changes some settings of a step. No model is in a brainstorm twice. */
const setter = (agents: AgentInfo[], value: StepSettings, onChange: (v: StepSettings) => void) => (x: Partial<StepSettings>) => { const v = { ...value, ...x }; onChange(v.third ? { ...v, third: thirdOf(agents, v.worker, v.checker, v.third) } : v); };

/** Which models work on a step, for every kind of step. */
export function Workers({ agents, value, onChange }: { agents: AgentInfo[]; value: StepSettings; onChange: (v: StepSettings) => void }) {
  const set = setter(agents, value, onChange), ideas = value.format === 'ideas', review = value.format === 'review', panel = value.reviewers ?? [];
  const spare = review ? agents.filter((a) => a.ok).flatMap((a) => a.models.map((m): Choice => ({ provider: a.provider, model: m.id, name: m.name, effort: m.effort }))).find((c) => !panel.some((x) => sameModel(x, c))) : undefined;
  return <><h2>{ideas ? 'Who proposes ideas' : review ? 'Who reviews it' : 'Who does it'}</h2>{ideas ? <>{(value.third || thirdOf(agents, value.worker, value.checker)) && <Pick label="How many models" value={value.third ? 3 : 2} onChange={(n) => set({ third: n === 3 ? thirdOf(agents, value.worker, value.checker) : null })} options={[[2, 'Two models'], [3, 'Three models']]} />}
    <ModelPick agents={agents} label="First model" value={value.worker} onChange={(worker) => set(workedBy(agents, worker, value.checker))} /><ModelPick agents={agents} label="Second model" value={value.checker} not={value.worker} onChange={(checker) => set({ checker })} />
    {value.third && <ModelPick agents={agents} label="Third model" value={value.third} taken={modelsOf({ ...value, third: null })} onChange={(third) => set({ third })} />}<p className="g note">The second model is from another company, and also checks that all ideas are true to the files.</p></> : review ? <>{panel.map((c, i) => <div key={key(c)} className="row reviewer"><ModelPick agents={agents} label={`Reviewer ${i + 1}`} value={c} taken={panel.filter((x) => x !== c)} onChange={(x) => set({ reviewers: panel.with(i, x) })} />{panel.length > 1 && <button type="button" className="x" aria-label={`Remove reviewer ${c.name}`} onClick={() => set({ reviewers: panel.filter((x) => x !== c) })}>×</button>}</div>)}
          {panel.length < MOST_REVIEWERS && spare && <button type="button" className="b sm" onClick={() => set({ reviewers: [...panel, spare] })}>Add a reviewer</button>}</> : <ModelPick agents={agents} label="Does the work" value={value.worker} onChange={(worker) => set(workedBy(agents, worker, value.checker))} />}
        {!ideas && !review && <h2>Who checks it</h2>}{!ideas && !review && <ModelPick agents={agents} label="Checks the work" value={value.checker} not={value.worker} onChange={(checker) => set({ checker })} onNone={() => set({ checker: null, auto: false })} />}
        {!ideas && !review && !value.checker && <p className="g note">Programs still check it, and you read it before it is used.</p>}</>;
}

type Props = { size?: ReturnType<typeof import('../shared/inputSize.ts').inputSize> | undefined; /** The instructions before the person changed them. */ given?: string | undefined; /** Pages that its files allow for each part. */ limits?: string | undefined; /** Writes instructions from the name of the step. */ onSuggest?: (() => void) | undefined; /** The project asks only at key decisions. */ keys: boolean; agents: AgentInfo[]; value: StepSettings; onChange: (v: StepSettings) => void; /** Items it could open, and steps that could use it. */ before: Step[]; after: Step[]; feedback?: { step: Step; version: number }[]; uses: string[]; onUses: (ids: string[]) => void; /** The kind of document is chosen once. */ made: boolean; onSkill: () => void; /** Optional shortcut to create a sibling slides step in the alternative format (LaTeX <-> AI-designed editable). */ onOtherSlideFormat?: (() => void) | undefined };

/** Everything that can be set for a step. Used for a new step and for changing one. */
export function StepFields({ size, keys, agents, value, onChange, before, after, feedback = [], uses, onUses, made, onSkill, onOtherSlideFormat, given, limits, onSuggest }: Props) {
  const [extra, setExtra] = useState(''), set = setter(agents, value, onChange), review = value.format === 'review', runsCode = value.format === 'run' && before.some((s) => s.codes && value.needs.includes(s.id)), mine = value.format === 'you', judge = value.checker ? who(value.checker) : '';
  /** Only a program gets a second agent by itself. */
  const second = (format: StepSettings['format']) => (wantsChecker(format, before.some((s) => s.codes && value.needs.includes(s.id))) ? value.checker ?? usualOf(agents, { worker: value.worker })?.checker ?? null : null);
  const add = () => { if (extra.trim()) { set({ checks: [...value.checks, extra.trim()] }); setExtra(''); } };
  return (
    <div className="cols">
      <div>
        <h2>Name</h2><input className="inp" aria-label="Name of the step" maxLength={60} value={value.name} onChange={(e) => set({ name: e.target.value })} />
        <div className="goal-head"><h2>{mine ? 'What is needed from you?' : 'What should it do?'}</h2>
          {given && value.goal.trim() !== given ? <button type="button" className="lk" onClick={() => set({ goal: given })}>Restore the original instructions</button>
            : !mine && onSuggest && !value.goal.trim() && value.name.trim() ? <button type="button" className="lk" onClick={onSuggest}>Suggest instructions</button> : null}</div>
        <TextBox id="goal" label="What the step should do" value={value.goal} onChange={(goal) => set({ goal })} rows={5} />
        {!mine && <details open={value.preserve ? true : undefined}><summary>Decision for this and later writers</summary>
          <p>Record a correction, formula or attribution to keep. Steps that use this output will receive it too.</p>
          <TextBox id="preserve" label="Decision to preserve" value={value.preserve ?? ''} onChange={(preserve) => set({ preserve })} />
        </details>}
        {limits && <p className="g note">Page limits from {limits}</p>}
        {!made && <><h2>What it makes</h2><Pick label="What it makes" value={value.format} onChange={(format) => { const checker = second(format); set({ format, checker, ...(!checker || format === 'src' || format === 'pick' || format === 'ideas' ? { auto: false } : {}), third: format === 'ideas' ? thirdOf(agents, value.worker, checker) : null, reviewers: format === 'review' ? reviewersOf(agents, value.worker, usualOf(agents, { worker: value.worker })?.checker) : null }); }} options={[['md', 'Text document'], ['tex', 'Typeset PDF, with LaTeX'], ['src', 'List of sources'], ['run', 'Results of a program'], ['code', 'Program, to run later'], ['pick', 'Options to choose from'], ['ideas', 'Ideas from several models'], ['review', 'Reviews by several models'], ['deck', 'Slides (LaTeX PDF)'], ['slides', 'Editable slides (AI-designed)'], ['you', 'Something I provide']]} /></>}
        {made && (value.format === 'deck' || value.format === 'slides') && <div className="slide-format-note"><h2>Slide format</h2><p className="g note">{value.format === 'slides' ? 'Editable slides (AI-designed) — structured 16:9 deck (.slides.json + HTML) editable directly in Trellis.' : 'Slides (LaTeX PDF) — LaTeX Beamer source compiled to PDF. Existing versions stay untouched.'}</p>{onOtherSlideFormat && <p><button type="button" className="b sm" onClick={onOtherSlideFormat}>{value.format === 'deck' ? 'Create editable AI slides step…' : 'Create LaTeX slides step…'}</button></p>}</div>}
        {value.format === 'deck' && !made && <p className="g note">Writes LaTeX Beamer source (.tex) and compiles a PDF with Tectonic. Best for math-heavy talks and LaTeX citations.</p>}
        {value.format === 'slides' && !made && <p className="g note">Generates an AI-designed 16:9 slide deck (.slides.json + standalone HTML) you can edit slide-by-slide directly in Trellis without LaTeX, with full Evidence checks, version history, and ZIP export.</p>}
        {value.format === 'you' && <p className="g note">No agent works on it. When the work gets here, you are asked for it, and you add a file or write it.</p>}
        {value.format === 'ideas' && <p className="g note">{list(modelsOf({ ...value, third: value.third ?? undefined }).map((c) => c.name))} each propose three ideas from the same files, without seeing the others. Then each says which one it would choose. You choose, and later steps see your choice.</p>}
        {review && <p className="g note">Each of them reviews what this step opens, without seeing the other reviews. All reviews are kept, under the name of their model.</p>}
        {value.format === 'pick' && <p className="g note">{who(value.worker)} lays out two to four options and says which one it would choose.{judge && ` ${judge} says what it would choose before it sees that.`} You choose, and later steps see your choice.</p>}
        {value.format === 'code' && <p className="g note">{who(value.worker)} writes the program{judge && `, and ${judge} reads it`}. Nothing runs yet. You approve it first, and a step that opens it then runs exactly this program.</p>}
        {runsCode && <p className="g note">Trellis runs the program you approved, as it is, for up to ten minutes.{judge && ` ${judge} writes its own, without seeing the first, and the results must agree.`} If the program is made for your own hardware, you run it there and bring the results back.</p>}
        {value.format === 'run' && !runsCode && <p className="g note">{who(value.worker)} writes a program that calculates the numbers and draws the figures.{judge && ` ${judge} writes its own, without seeing the first, and the results must agree.`} The programs run on this computer. They can reach only the files this step opens, and not the internet.</p>}
        {value.format === 'src' && <p className="g note">It searches papers in OpenAlex or Crossref{isProgram(value.worker.provider) ? `, and the web through ${who(value.worker)}` : `. ${who(value.worker)} is connected without a web search, so only papers are found`}. Only short search words are sent there, never your files. The words that were sent are shown with the result.</p>}
        {!mine && <><h2>Accepted only if</h2>
        <ul className="tst">
          {byProgram(value.format, before.some((s) => s.runs && value.needs.includes(s.id)) || feedback.some((x) => x.version > 0 && x.step.runs), value.limit, value.page, !!value.checker).map((c) => <li key={c}><span>{c}</span><small>Checked by a program</small></li>)}
          {value.checks.map((c, i) => <li key={`${i}${c}`}><span>{c}</span><small>{judge ? `Judged by ${judge}` : 'For you to judge'}</small><button type="button" className="x" aria-label={`Remove check: ${c}`} onClick={() => set({ checks: value.checks.filter((_, j) => j !== i) })}>×</button></li>)}
        </ul>
        <div className="add"><input className="inp" aria-label="A new check in plain words" placeholder="Add a check in plain words" value={extra} onChange={(e) => setExtra(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); add(); } }} /><button type="button" className="b" onClick={add}>Add</button></div>
        {['md', 'tex', 'deck', 'slides'].includes(value.format) && <p className="long"><label htmlFor="most">No longer than</label><input id="most" className="inp" type="number" min={1} max={100000} placeholder="any" value={value.limit?.most ?? ''} onChange={(e) => set({ limit: Number(e.target.value) > 0 ? { of: value.limit?.of ?? (value.format === 'md' ? 'words' : 'pages'), most: Number(e.target.value), ...(value.limit?.bare !== undefined ? { bare: value.limit.bare } : {}) } : null })} />{value.format !== 'md' ? <select aria-label="Count words or pages" value={value.limit?.of ?? 'pages'} onChange={(e) => set({ limit: { of: e.target.value as 'words', most: value.limit?.most ?? 1 } })}><option value="pages">{value.format === 'deck' || value.format === 'slides' ? 'slides' : 'pages'}</option><option value="words">words</option></select> : 'words'}</p>}
        {value.format === 'tex' && value.limit?.of === 'pages' && <label><input type="checkbox" checked={value.limit.bare ?? excludesReferences(value.goal)} onChange={(e) => set({ limit: { ...value.limit!, bare: e.target.checked } })} /> Exclude references from the page limit</label>}</>}
      </div>
      <div>
        <h2>{mine ? 'What you need for it' : 'What it can open'}</h2><Chips label="What it can open" items={before} on={value.needs} onChange={(needs) => set({ needs })} none="" />
        {size && !mine && <details className={size.problem ? 'err' : 'g'}><summary aria-live="polite">Input text · {size.label}</summary>
          {size.inputs.map(({file, size}) => <div key={file}>{file} · {size?.toLocaleString('en-US') ?? 'pending'}</div>)}
        </details>}
        {!!feedback.length && <><h2>Feedback</h2>
          {feedback.map(({ step, version }) => <p key={step.id}>↶ {step.name} · {version ? 'v' + version : 'First pass'}</p>)}
        </>}
        {!mine && <><h2>Skill</h2><div className="skc"><SkillIcon id={value.skill?.id ?? ''} /><p><b>{value.skill?.name ?? 'No skill'}</b><small>{value.skill ? 'Instructions for this kind of work' : 'The agent follows only your description'}</small></p><button type="button" className="b sm" onClick={onSkill}>{value.skill ? 'Change skill' : 'Choose a skill'}</button></div></>}
        <h2>Steps that use its result</h2><Chips label="Steps that use its result" items={after} on={uses} onChange={onUses} none="None yet" />
        {!mine && <><Workers agents={agents} value={value} onChange={onChange} />
        <h2>When it is finished</h2>{value.format === 'src' ? <p>It waits for you. You see every source before it is used.</p> : value.format === 'pick' || value.format === 'ideas' ? <p>It waits for you, because only you choose.</p> : <Pick label="When it is finished" value={value.auto ? 'go' : value.lock ? 'lock' : 'wait'} onChange={(x) => set({ auto: x === 'go', lock: x === 'lock' })} options={[['wait', keys ? 'Stop only for a key decision' : 'Wait for my approval'], ['lock', 'Wait, then lock it'], ...(judge ? [['go', 'Go on if every check passes'] as [string, string]] : [])]} />}
        <h2>Retries and time limits</h2><p className="g note">A time limit applies to each try. Without one, Trellis still checks for stalled models.</p>
        <div className="lim"><Pick label="Time for each try" value={value.minutes} onChange={(minutes) => set({ minutes })} options={[[0, 'No time limit'], [10, '10 minutes'], [30, '30 minutes'], [60, '1 hour'], [120, '2 hours']]} /><Pick label="Number of tries" value={value.tries} onChange={(tries) => set({ tries })} options={[[1, '1 try'], [2, '2 tries'], [3, '3 tries']]} /></div></>}
      </div>
    </div>
  );
}
