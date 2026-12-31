// The one sentence that matters now, and what you can do about it. Written by code, not by an AI, so it is always true.
import { approvalSummary, acceptedExceptions, draftVerdict, goesOn, draftHistory, forYou, partialIdeas, leftToYou, long, modelsOf, sameModel, notices, RAN, warningStepsText } from '../shared/plan.ts';
import { isTex, origin, type Attempt, type Doing, type ProjectView, type Step } from '../shared/types.ts';
import { app, away as device, list } from './bridge.ts';

/** Who is at work now, as it was written down when each model was asked. The line under the work, the page of the step, the weave and the team list all read this. */
export const active = (a: Attempt | undefined) => (a && ['working', 'checking'].includes(a.state) ? (a.doing ?? []).filter((d) => !d.end) : []);
/** Whole minutes since anything came from it, in words or in bytes. */
export const quiet = (d: Doing) => Math.floor((Date.now() - Math.max(...[d.at, d.lastEvent, d.moved?.at].map((x) => (x ? Date.parse(x) : 0)))) / 60_000);
const size = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1e6).toFixed(1)} MB`);
/** What went back and forth so far, so that you can see that it works. */
export const traffic = (all: Doing[]) => { const x = all.flatMap((d) => d.moved ?? []); return x.length ? `${size(x.reduce((n, m) => n + m.sent, 0))} sent, ${size(x.reduce((n, m) => n + m.got, 0))} received.` : ''; };
/** A program that cannot get through tries again by itself. That can take minutes, so you see why. */
export const troubles = (all: Doing[]) => all.flatMap((d) => (d.trouble ? [`${d.name} could not get through and tries again. The reason it gives: ${d.trouble}`] : []));
/** Said on the main line and under All projects as well, not only on the page of the step. */
const signs = (all: Doing[]) => { const still = all.filter((d) => quiet(d) >= 2 && !d.trouble)[0], stuck = troubles(all)[0]; return `${stuck ? ` ${stuck}` : ''}${traffic(all) && ` ${traffic(all)}`}${still ? ` ${still.name} has sent no progress update for ${quiet(still)} min.` : ''}`; };
/** The same in words. If no model is, a program of Trellis is. */
export function nowDoing(a: Attempt) {
  const groups = new Map<string, string[]>();
  for (const d of active(a)) {
    const names = groups.get(d.what) ?? [];
    names.push(d.name);
    groups.set(d.what, names);
  }
  return list([...groups].map(([task, names]) => list(names) + (names.length > 1 ? ' are ' : ' is ') + task)) || 'Trellis: ' + a.note;
}

/** How long this try has taken, in minutes, and whether its time is almost up. */
export function timeOf(a: Attempt | undefined): { gone: number; of: number; left: number; soon: boolean } | null {
  if (!a?.clock || !['working', 'checking'].includes(a.state)) return null;
  const of = a.clock.minutes, gone = Math.min(of, Math.max(0, (Date.now() - Date.parse(a.clock.at)) / 60_000)), left = of - gone;
  return { gone, of, left, soon: left <= Math.min(5, of / 6) };
}
/** Said wherever work was stopped and its last finished draft is still there. */
/** The same for a search. */
export const SEARCHED = 'What the search found is kept, and only the choice among it is made again.';
export const KEPT = 'The last finished draft is kept, and the work goes on from it.';

// The event stream contains starts, never inferred completions. Older projects
// also have present-tense entries without an explicit matching end.
export function activityText(what: string) {
  return what.replace(/\bis (?=writing|working|checking|reading|judging|comparing|correcting|changing|reviewing|running|proposing|choosing|deciding|answering|thinking|searching|planning|revising)/i, 'started ');
}

/** Converts completed activity event phrasing from present/live tense into past tense (UI-11). */
export function pastTense(what: string, live = false): string {
  if (live) return what;
  return what
    .replace(/\bis writing\b/i, 'wrote')
    .replace(/\bis checking\b/i, 'checked')
    .replace(/\bis judging\b/i, 'judged')
    .replace(/\bis comparing\b/i, 'compared')
    .replace(/\bis correcting\b/i, 'corrected')
    .replace(/\bis revising\b/i, 'revised')
    .replace(/\bis reading\b/i, 'read')
    .replace(/\bis planning\b/i, 'planned')
    .replace(/\bis running\b/i, 'ran')
    .replace(/\bis searching\b/i, 'searched')
    .replace(/\bis reviewing\b/i, 'reviewed')
    .replace(/\bis proposing\b/i, 'proposed')
    .replace(/\bis deciding\b/i, 'decided')
    .replace(/\bis answering\b/i, 'answered')
    .replace(/\bis thinking\b/i, 'finished thinking')
    .replace(/^Writing\b/, 'Drafted')
    .replace(/^Checking\b/, 'Checked')
    .replace(/^Judging\b/, 'Judged')
    .replace(/^Running\b/, 'Ran')
    .replace(/^Searching\b/, 'Searched')
    .replace(/^Reviewing\b/, 'Reviewed')
    .replace(/^Working on\b/, 'Worked on');
}

/** Specific verb-object label for generating or starting a single pending step (UI-09). */
export function startActionLabel(s: Step, hasHistory = false): string {
  if (s.codes) return 'Generate code draft';
  if (s.finds) return 'Search sources';
  if (s.ideas) return 'Generate ideas';
  if (s.picks) return 'Generate options';
  if (s.reviews) return 'Generate reviews';
  if (s.runs) return 'Run experiment';
  return hasHistory ? 'Generate new draft' : 'Generate draft';
}

export type Action = { label: string; go: () => void; main?: boolean; /** Recognized by this, because the words depend on the language. */ is?: 'stop' | 'read' };
export type Status = { text: string; actions: Action[]; /** The specific step this coordinator status refers to, when not project-wide. */ stepId?: string; stepName?: string };

export function status(v: ProjectView, open: (id: string) => void, addStep: () => void, act: (f: () => Promise<unknown>) => void, openFiles?: () => void, openEdit?: (id: string) => void): Status {
  const p = v.project, mine = p.steps.filter((s) => s.kind === 'agent'), name = (id: string) => p.steps.find((s) => s.id === id)!.name, names = (x: Step[]) => list(x.map((s) => s.name));
  const at = (...x: string[]) => mine.filter((s) => x.includes(v.states[s.id]!)), go = (ids: string[] | null) => () => act(() => app.go(ids));
  const running = at('working', 'checking'), many = running.length + v.queued.length > 1, stop: Action[] = running.length ? [{ label: many ? 'Stop everything' : 'Stop', is: 'stop', go: () => act(() => app.stop(null)) }] : [];

  const ends = running.find((s) => timeOf(p.attempts[s.id])?.soon);
  if (ends) return { text: `${ends.name} has ${long(timeOf(p.attempts[ends.id])!.left)} left. After that it is stopped.`, actions: [...stop, { label: 'Add 30 minutes', go: () => act(() => app.moreTime(ends.id)), main: true }], stepId: ends.id, stepName: ends.name };

  const away = Object.keys(v.outside)[0];
  if (away) return { text: v.outside[away] === 'edited' ? `${name(away)} was changed outside Trellis. Choose which version to use.` : `${name(away)} is no longer in the project folder.`, actions: [...stop, { label: 'See it', go: () => open(away), main: true }], stepId: away, stepName: name(away) };
  // while an AI decides, only what it left to you is yours
  const goOn: Action[] = p.pilot && (!v.flying || p.decisions?.at(-1)?.do === 'left') ? [{ label: 'Let AI go on', go: () => act(() => app.pilot(true)) }] : [];
  const ready = at('needs-you').find((s) => forYou(v, s.id)), back = v.flying && ready && leftToYou(p, p.attempts[ready.id]!.id);
  if (ready && back) return { text: `${back.by} left ${ready.name} to you. ${back.why}`, actions: [...stop, ...goOn, { label: ready.picks ? 'See the options' : 'Review draft', is: ready.picks ? undefined : 'read', go: () => open(ready.id), main: true }], stepId: ready.id, stepName: ready.name };
  if (ready) { const a = p.attempts[ready.id]!, chosen = ready.picks || ready.finds, bad = chosen && a.results.some((r) => !r.pass), verdict = draftVerdict(ready, a, v.draftFlags?.[ready.id], v.reviewNotes?.[ready.id]); return { text: bad ? `${ready.name} is ${ready.finds ? 'ready' : 'written'}, but ${approvalSummary(ready, a.results)} You decide what happens.` : ready.ideas ? `${ready.name}: the ideas are ready. You choose which one to follow.` : ready.picks ? `${ready.name} is a choice, and it is yours. The options are ready.` : ready.finds ? `${ready.name}: the search is finished. Choose which sources may be used.` : `${ready.name} is written. ${verdict.says}${verdict.open ? '' : `${/[.!?]$/.test(verdict.says) ? '' : '.'} It waits for your approval.`}`, actions: [...stop, ...goOn, { label: ready.picks ? 'See the options' : 'Review draft', is: ready.picks ? undefined : 'read', go: () => open(ready.id), main: true }], stepId: ready.id, stepName: ready.name }; }
  if (v.deciding) return { text: `${v.deciding.name} ${v.deciding.step ? `is deciding about ${name(v.deciding.step)}` : 'is reading the proposed plan and will decide about it'}.${running.length ? ` ${names(running)} ${running.length > 1 ? 'are' : 'is'} being worked on.` : ''}`, actions: running.length ? stop : [{ label: 'Stop', is: 'stop', go: () => act(() => app.stop(null)) }], ...(v.deciding.step ? { stepId: v.deciding.step, stepName: name(v.deciding.step) } : {}) };
  const newer = p.steps.find((s) => v.offers[s.id]);
  if (newer) return { text: `${newer.name} has a newer version in ${origin(newer)}. You decide whether this project uses it.`, actions: [...stop, { label: 'See it', go: () => open(newer.id), main: true }], stepId: newer.id, stepName: newer.name };
  const yours = p.steps.find((s) => v.states[s.id] === 'your-turn' && forYou(v, s.id)), more = at('waiting', 'out-of-date').filter((s) => s.needs.every((n) => v.states[n] === 'accepted'));
  const far = p.steps.find((s) => v.states[s.id] === 'away');
  if (yours?.runs) return { text: `${yours.name} runs on your own hardware. Trellis can start it there with ssh, or you run it yourself and bring the results back.`, actions: [...stop, { label: `Open ${yours.name}`, go: () => open(yours.id), main: true }], stepId: yours.id, stepName: yours.name };
  if (yours) return { text: `${yours.name} is yours to provide. ${yours.goal}`, actions: [...stop, ...goOn, ...(!running.length && more.length ? [{ label: 'Start the other steps', go: () => act(() => app.go(null)) }] : []), { label: `Add ${yours.name}`, go: () => open(yours.id), main: true }], stepId: yours.id, stepName: yours.name };
  const down = at('failed', 'stopped')[0], left = at('waiting', 'out-of-date', 'failed', 'stopped');
  const code = down?.runs && p.attempts[down.id]!.results.some((r) => r.check === RAN && !r.pass) && p.steps.find((s) => s.codes && down.needs.includes(s.id));
  if (down && code) return { text: `${down.name}: ${p.attempts[down.id]!.note}`, actions: [...stop, { label: 'See it', go: () => open(down.id) }, { label: `Have ${code.name} corrected`, go: () => act(() => app.correct(down.id)), main: true }], stepId: down.id, stepName: down.name };
  const lack = down ? partialIdeas(down, p.attempts[down.id], v.reusable?.[down.id] ?? []) : null;
  if (down && lack?.short.length) return { text: `${down.name}: ${p.attempts[down.id]!.note}`, actions: [...stop, ...(lack.canVote ? [{ label: `Go on with ${lack.there} ideas`, go: () => act(() => app.enough(down.id)) }] : [{ label: 'See it', go: () => open(down.id) }]), { label: `Ask ${list(lack.short.map((r) => r.choice.name))} again`, go: go([down.id]), main: true }], stepId: down.id, stepName: down.name };
  const kept = !!down && v.kept.includes(down.id);
  if (down) return { text: `${mine.length > 1 ? `${down.name}: ` : ''}${p.attempts[down.id]!.note}${kept ? ` ${down.finds ? SEARCHED : KEPT}` : ''}`, actions: [...stop, { label: 'See it', go: () => open(down.id) }, left.length > 1 && !running.length ? { label: 'Continue', go: go(null), main: true } : { label: kept ? 'Continue' : 'Run again', go: go([down.id]), main: true }], stepId: down.id, stepName: down.name };
  if (running.length) { const [r] = running as [Step], next = v.queued.slice(0, 1).map(name); return { text: `${running.length > 1 ? `${names(running)} are being worked on.` : `${nowDoing(p.attempts[r.id]!)}${mine.length > 1 && !active(p.attempts[r.id]).length ? `, for ${r.name}` : ''}.`}${signs(running.flatMap((s) => active(p.attempts[s.id])))}${next.length ? ` Then ${list(next)}.` : ''}`, actions: stop, ...(running.length === 1 ? { stepId: r.id, stepName: r.name } : {}) }; }
  if (far) return { text: `${far.name}: ${p.jobs![far.id]!.note.replace(/\.$/, '')}. The results come in by themselves while Trellis is open.`, actions: [{ label: `Open ${far.name}`, go: () => open(far.id), main: true }], stepId: far.id, stepName: far.name };
  if (!mine.length) return { text: 'There are no steps yet.', actions: [{ label: 'Add a step', go: addStep, main: true }] };
  const coming = p.steps.filter((s) => s.link && v.states[s.id] === 'waiting'), begin = left.filter((s) => s.needs.every((n) => v.states[n] === 'accepted'));
  if (left.length && !begin.length && coming.length) return { text: `${names(left)} ${left.length > 1 ? 'wait' : 'waits'} for ${list(coming.map((s) => `${s.name} from ${origin(s)}`))}${v.queued.length ? ', and will start by itself' : ''}.`, actions: v.queued.length ? [{ label: 'Do not wait', go: () => act(() => app.stop(null)) }] : [{ label: 'Start when it is ready', go: go(null), main: true }] };
  const old = at('out-of-date'), waiting = at('waiting');
  if (left.length && !waiting.length) return { text: `${names(old)} ${old.length > 1 ? 'are' : 'is'} out of date, because something ${old.length > 1 ? 'they were' : 'it was'} made from changed.`, actions: [{ label: 'Read it', is: 'read', go: () => open(old[0]!.id) }, { label: old.length > 1 ? 'Redo them' : 'Run again', go: go(null), main: true }], ...(old.length === 1 ? { stepId: old[0]!.id, stepName: old[0]!.name } : {}) };
  if (left.length === 1) {
    const [n] = left as [Step], hist = draftHistory(p, n.id);
    const baseText = n.reviews ? `${list(modelsOf(n).map((c) => c.name))} will each review ${list(n.needs.map(name))}, without seeing the other reviews. Then you decide.`
      : n.ideas ? `${list(modelsOf(n).map((c) => c.name))} will each propose ideas from ${list(n.needs.map(name))}, and then you choose.`
      : `${n.worker!.name} will ${n.finds ? 'search for' : n.codes ? 'write the program for' : n.runs ? (p.steps.some((s) => s.codes && n.needs.includes(s.id)) ? 'report on' : 'write and run a program for') : n.picks ? 'work out the options for' : 'write'} ${n.name} from ${list(n.needs.map(name))}. ${n.checker ? `${n.checker.name} will check it, and then ${goesOn(p, n) ? 'it goes on by itself if every check passes' : 'you decide'}.` : 'Then you decide.'}`;
    const text = hist ? `${n.name}: ${hist.summary}. ${baseText}` : baseText;
    const actions: Action[] = [
      ...(hist ? [{ label: 'View last draft', go: () => open(n.id) }] : []),
      { label: 'Edit instructions', go: () => (openEdit ? openEdit(n.id) : open(n.id)) },
      { label: startActionLabel(n, !!hist), go: go(null), main: true },
    ];
    return { text, actions, stepId: n.id, stepName: n.name };
  }
  if (left.length) { return { text: `${left.length} steps are ready to be done${old.length ? `, and ${names(old)} ${old.length > 1 ? 'are' : 'is'} among them because something changed` : ''}. Work starts with ${names(begin)}, ${p.pilot ? 'and an AI decides wherever it would stop for you' : p.keys ? 'and stops at key decisions and wherever a check finds something' : 'and stops wherever you decide'}.`, actions: [{ label: 'Start', go: go(null), main: true }] }; }

  // All steps complete (UI-09): emphasize actual deliverables (Open paper, Open slides) and secondary View files.
  const openNotes = notices(p, v.flags).filter((x) => x.kind === 'warning');
  const exceptions = acceptedExceptions(p);
  const last = mine.filter((s) => !mine.some((x) => x.needs.includes(s.id)));
  const proposal = mine.find((s) => /^proposal(?: \d+)?$/i.test(s.name) && isTex(s.file));
  const paper = proposal ?? [...mine].reverse().find((s) => isTex(s.file) && !s.slides);
  const slides = [...mine].reverse().find((s) => s.slides);
  const readiness = Object.values(v.reviewNotes ?? {}).flat();
  const pending = v.submission
    ? (v.submission.blocked ? 'The checklist identifies blockers to submission.' : 'Submission requires applicant review.')
    : (readiness.length ? 'Review required before submission.' : '');
  const budget = readiness.find((x) => /priced|pricing|ceiling/i.test(x));
  const summaryNotes = [
    openNotes.length ? warningStepsText(openNotes.length) : '',
    exceptions.length ? `${exceptions.length} approved ${exceptions.length === 1 ? 'exception' : 'exceptions'}` : '',
  ].filter(Boolean).join(' and ');
  const actions: Action[] = [];
  const checklist = mine.find((s) => s.id === v.submission?.step);
  if (checklist && pending) actions.push({ label: 'Review checklist', go: () => open(checklist.id), main: !!v.submission?.blocked });
  if (paper) actions.push({ label: proposal ? 'Open proposal' : 'Open paper', is: 'read', go: () => open(paper.id), main: !v.submission?.blocked });
  if (slides) actions.push({ label: 'Open slides', is: 'read', go: () => open(slides.id), main: !paper });
  if (!paper && !slides && last.length && last.at(-1) !== checklist) actions.push({ label: `Open ${last.at(-1)!.name}`, is: 'read', go: () => open(last.at(-1)!.id), main: true });
  if (openFiles) actions.push({ label: 'View files', go: openFiles });
  else if (!device && last.length) actions.push({ label: 'Show in folder', go: () => act(() => app.show(last.at(-1)!.id)) });
  return { text: `${mine.length > 1 ? `All ${mine.length} steps are` : `${mine[0]!.name} is`} finished and saved in your project folder${summaryNotes ? `, with ${summaryNotes}` : ''}.${pending ? ' ' + pending : ''}${budget ? ' ' + budget : ''}`, actions };
}

// Include substitutes immediately, including while their responses are pending.
function contributors(step: Step, attempt?: Attempt) {
  const assigned = modelsOf(step);
  return [...assigned, ...(attempt?.doing ?? []).filter((d) => !assigned.some((c) => sameModel(c, d)))];
}

export type TeamMember = { name: string; provider: string; what: string };

/** Separates the upcoming/active step's team from past contributors (UI-11). */
export function teamBreakdown(v: ProjectView): { nextStep: Step | null; nextTeam: TeamMember[]; pastTeam: TeamMember[] } {
  const p = v.project, mine = p.steps.filter((s) => s.kind === 'agent');
  const running = mine.find((s) => ['working', 'checking'].includes(v.states[s.id]!));
  const waiting = mine.find((s) => ['needs-you', 'failed', 'stopped', 'out-of-date', 'waiting'].includes(v.states[s.id]!));
  const nextStep = running ?? waiting ?? null;

  const roleOf = (s: Step, i: number) => (s.ideas ? 'proposes ideas' : s.reviews ? 'reviews' : i ? 'checks' : 'writes');
  const nextTeam: TeamMember[] = [];
  const nextModels = new Set<string>();
  if (nextStep) {
    const a = ['working', 'checking'].includes(v.states[nextStep.id]!) ? p.attempts[nextStep.id] : undefined;
    for (const [i, c] of contributors(nextStep, a).entries()) {
      const d = a?.doing?.find((x) => sameModel(x, c));
      const what = d ? (d.end === 'failed' ? `did not finish ${d.what}` : d.end ? `finished ${d.what}` : d.what) : roleOf(nextStep, i);
      nextTeam.push({ name: c.name, provider: c.provider, what });
      nextModels.add(c.model);
    }
  }

  const pastMap = new Map<string, { name: string; provider: string; roles: Set<string> }>();
  for (const s of mine) {
    if (s === nextStep) continue;
    if (!p.versions[s.id]?.length && !(p.tries?.[s.id]?.length)) continue;
    for (const [i, c] of modelsOf(s).entries()) {
      const m = pastMap.get(c.model) ?? { name: c.name, provider: c.provider, roles: new Set<string>() };
      pastMap.set(c.model, m);
      m.roles.add(roleOf(s, i));
    }
  }
  const pastTeam: TeamMember[] = [...pastMap.entries()]
    .filter(([model]) => !nextModels.has(model))
    .map(([, m]) => ({ name: m.name, provider: m.provider, what: list([...m.roles]) }));

  return { nextStep, nextTeam, pastTeam };
}

/** Each model in the project, and what it is doing. */
export function team(v: ProjectView): TeamMember[] {
  const out = new Map<string, { name: string; provider: string; now: string[]; over: string[]; jobs: Set<string> }>();
  for (const s of v.project.steps) if (s.kind === 'agent') {
    const a = ['working', 'checking'].includes(v.states[s.id]!) ? v.project.attempts[s.id] : undefined;
    for (const [i, c] of contributors(s, a).entries()) {
      const m = out.get(c.model) ?? { name: c.name, provider: c.provider, now: [], over: [], jobs: new Set<string>() }, d = a?.doing?.find((x) => sameModel(x, c)); out.set(c.model, m); m.jobs.add(s.ideas ? 'proposes ideas' : s.reviews ? 'reviews' : i ? 'checks' : 'writes');
      if (d) (d.end ? m.over : m.now).push(d.end === 'failed' ? `did not finish ${d.what}` : d.end ? `finished ${d.what}` : d.what);
    }
  }
  return [...out.values()].map((m) => ({ name: m.name, provider: m.provider, what: list(m.now.length ? m.now : m.over.length ? m.over : [...m.jobs]) }));
}
