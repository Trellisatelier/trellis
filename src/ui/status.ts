// The one sentence that matters now, and what you can do about it. Written by code, not by an AI, so it is always true.
import { counted, forYou, lacking, leftToYou, modelsOf, notices, RAN, tally } from '../shared/plan.ts';
import { origin, type Attempt, type ProjectView, type Step } from '../shared/types.ts';
import { app, away as device, list } from './bridge.ts';

/** Who is at work now, as it was written down when each model was asked. The line under the work, the page of the step, the weave and the team list all read this. */
export const active = (a: Attempt | undefined) => (a && ['working', 'checking'].includes(a.state) ? (a.doing ?? []).filter((d) => !d.end) : []);
/** The same in words. If no model is, a program of Trellis is. */
export const nowDoing = (a: Attempt) => list(active(a).map((d) => `${d.name} is ${d.what}`)) || `Trellis: ${a.note}`;

export type Action = { label: string; go: () => void; main?: boolean; /** Recognized by this, because the words depend on the language. */ is?: 'stop' | 'read' };
export type Status = { text: string; actions: Action[] };

export function status(v: ProjectView, open: (id: string) => void, addStep: () => void, act: (f: () => Promise<unknown>) => void): Status {
  const p = v.project, mine = p.steps.filter((s) => s.kind === 'agent'), name = (id: string) => p.steps.find((s) => s.id === id)!.name, names = (x: Step[]) => list(x.map((s) => s.name));
  const at = (...x: string[]) => mine.filter((s) => x.includes(v.states[s.id]!)), go = (ids: string[] | null) => () => act(() => app.go(ids));
  const running = at('working', 'checking'), many = running.length + v.queued.length > 1, stop: Action[] = running.length ? [{ label: many ? 'Stop everything' : 'Stop', is: 'stop', go: () => act(() => app.stop(null)) }] : [];

  const away = Object.keys(v.outside)[0];
  if (away) return { text: v.outside[away] === 'edited' ? `${name(away)} was changed outside Trellis. Choose which version to use.` : `${name(away)} is no longer in the project folder.`, actions: [...stop, { label: 'See it', go: () => open(away), main: true }] };
  // while an AI decides, only what it left to you is yours
  const goOn: Action[] = p.pilot && (!v.flying || p.decisions?.at(-1)?.do === 'left') ? [{ label: 'Let AI go on', go: () => act(() => app.pilot(true)) }] : [];
  const ready = at('needs-you').find((s) => forYou(v, s.id)), back = v.flying && ready && leftToYou(p, p.attempts[ready.id]!.id);
  if (ready && back) return { text: `${back.by} left ${ready.name} to you. ${back.why}`, actions: [...stop, ...goOn, { label: ready.picks ? 'See the options' : 'Read it', is: ready.picks ? undefined : 'read', go: () => open(ready.id), main: true }] };
  if (ready) { const bad = p.attempts[ready.id]!.results.filter((r) => !r.pass).length; return { text: bad ? `${ready.name} is ${ready.finds ? 'ready' : 'written'}, but ${bad === 1 ? 'one check' : `${bad} checks`} did not pass. You decide what happens.` : ready.ideas ? `${ready.name}: the ideas are ready. You choose which one to follow.` : ready.picks ? `${ready.name} is a choice, and it is yours. The options are ready.` : ready.finds ? `${ready.name}: the search is finished. Choose which sources may be used.` : `${ready.name} is written. ${tally(p.attempts[ready.id]!.results)}${p.attempts[ready.id]!.unsupported?.length ? ` But ${p.attempts[ready.id]!.unsupported!.length === 1 ? 'one sentence has' : `${p.attempts[ready.id]!.unsupported!.length} sentences have`} no source.` : ''} It waits for your approval.`, actions: [...stop, ...goOn, { label: ready.picks ? 'See the options' : 'Read it', is: ready.picks ? undefined : 'read', go: () => open(ready.id), main: true }] }; }
  if (v.deciding) return { text: `${v.deciding.name} ${v.deciding.step ? `is deciding about ${name(v.deciding.step)}` : 'is reading the proposed plan and will decide about it'}.${running.length ? ` ${names(running)} ${running.length > 1 ? 'are' : 'is'} being worked on.` : ''}`, actions: running.length ? stop : [{ label: 'Stop', is: 'stop', go: () => act(() => app.stop(null)) }] };
  const newer = p.steps.find((s) => v.offers[s.id]);
  if (newer) return { text: `${newer.name} has a newer version in ${origin(newer)}. You decide whether this project uses it.`, actions: [...stop, { label: 'See it', go: () => open(newer.id), main: true }] };
  const yours = p.steps.find((s) => v.states[s.id] === 'your-turn' && forYou(v, s.id)), more = at('waiting', 'out-of-date').filter((s) => s.needs.every((n) => v.states[n] === 'accepted'));
  const far = p.steps.find((s) => v.states[s.id] === 'away');
  if (yours?.runs) return { text: `${yours.name} runs on your own hardware. Trellis can start it there with ssh, or you run it yourself and bring the results back.`, actions: [...stop, { label: `Open ${yours.name}`, go: () => open(yours.id), main: true }] };
  if (yours) return { text: `${yours.name} is yours to provide. ${yours.goal}`, actions: [...stop, ...goOn, ...(!running.length && more.length ? [{ label: 'Start the other steps', go: () => act(() => app.go(null)) }] : []), { label: `Add ${yours.name}`, go: () => open(yours.id), main: true }] };
  const down = at('failed', 'stopped')[0], left = at('waiting', 'out-of-date', 'failed', 'stopped');
  const code = down?.runs && p.attempts[down.id]!.results.some((r) => r.check === RAN && !r.pass) && p.steps.find((s) => s.codes && down.needs.includes(s.id));
  if (down && code) return { text: `${down.name}: ${p.attempts[down.id]!.note}`, actions: [...stop, { label: 'See it', go: () => open(down.id) }, { label: `Have ${code.name} corrected`, go: () => act(() => app.correct(down.id)), main: true }] };
  const lack = down?.ideas && v.states[down.id] === 'failed' ? lacking(p.attempts[down.id]) : null;
  if (down && lack?.short.length) return { text: `${down.name}: ${p.attempts[down.id]!.note}`, actions: [...stop, ...(lack.there > 1 ? [{ label: `Go on with ${lack.there} ideas`, go: () => act(() => app.enough(down.id)) }] : [{ label: 'See it', go: () => open(down.id) }]), { label: `Ask ${list(lack.short.map((r) => r.choice.name))} again`, go: go([down.id]), main: true }] };
  if (down) return { text: `${mine.length > 1 ? `${down.name}: ` : ''}${p.attempts[down.id]!.note}`, actions: [...stop, { label: 'See it', go: () => open(down.id) }, left.length > 1 && !running.length ? { label: 'Continue', go: go(null), main: true } : { label: 'Run again', go: go([down.id]), main: true }] };
  if (running.length) { const [r] = running as [Step], next = v.queued.map(name); return { text: `${running.length > 1 ? `${names(running)} are being worked on.` : `${nowDoing(p.attempts[r.id]!)}${mine.length > 1 && !active(p.attempts[r.id]).length ? `, for ${r.name}` : ''}.`}${next.length ? ` Then ${list(next)}.` : ''}`, actions: stop }; }
  if (far) return { text: `${far.name}: ${p.jobs![far.id]!.note.replace(/\.$/, '')}. The results come in by themselves while Trellis is open.`, actions: [{ label: `Open ${far.name}`, go: () => open(far.id), main: true }] };
  if (!mine.length) return { text: 'There are no steps yet.', actions: [{ label: 'Add a step', go: addStep, main: true }] };
  const coming = p.steps.filter((s) => s.link && v.states[s.id] === 'waiting'), begin = left.filter((s) => s.needs.every((n) => v.states[n] === 'accepted'));
  if (left.length && !begin.length && coming.length) return { text: `${names(left)} ${left.length > 1 ? 'wait' : 'waits'} for ${list(coming.map((s) => `${s.name} from ${origin(s)}`))}${v.queued.length ? ', and will start by itself' : ''}.`, actions: v.queued.length ? [{ label: 'Do not wait', go: () => act(() => app.stop(null)) }] : [{ label: 'Start when it is ready', go: go(null), main: true }] };
  const old = at('out-of-date'), waiting = at('waiting');
  if (left.length && !waiting.length) return { text: `${names(old)} ${old.length > 1 ? 'are' : 'is'} out of date, because something ${old.length > 1 ? 'they were' : 'it was'} made from changed.`, actions: [{ label: 'Read it', is: 'read', go: () => open(old[0]!.id) }, { label: old.length > 1 ? 'Redo them' : 'Run again', go: go(null), main: true }] };
  if (left.length === 1) { const [n] = left as [Step]; return { text: n.reviews ? `${list(modelsOf(n).map((c) => c.name))} will each review ${list(n.needs.map(name))}, without seeing the other reviews. Then you decide.` : n.ideas ? `${list(modelsOf(n).map((c) => c.name))} will each propose ideas from ${list(n.needs.map(name))}, and then you choose.` : `${n.worker!.name} will ${n.finds ? 'search for' : n.codes ? 'write the program for' : n.runs ? (p.steps.some((s) => s.codes && n.needs.includes(s.id)) ? 'report on' : 'write and run a program for') : n.picks ? 'work out the options for' : 'write'} ${n.name} from ${list(n.needs.map(name))}. ${n.checker ? `${n.checker.name} will check it, and then ${n.auto ? 'it goes on by itself if every check passes' : 'you decide'}.` : 'Then you decide.'}`, actions: [{ label: 'Change it first', go: () => open(n.id) }, { label: 'Start', go: go(null), main: true }] }; }
  if (left.length) { return { text: `${left.length} steps are ready to be done${old.length ? `, and ${names(old)} ${old.length > 1 ? 'are' : 'is'} among them because something changed` : ''}. Work starts with ${names(begin)}, ${p.pilot ? 'and an AI decides wherever it would stop for you' : 'and stops wherever you decide'}.`, actions: [{ label: 'Start', go: go(null), main: true }] }; }
  const notes = notices(p), last = mine.filter((s) => !mine.some((x) => x.needs.includes(s.id)));
  return { text: `${mine.length > 1 ? `All ${mine.length} steps are` : `${mine[0]!.name} is`} finished and saved in your project folder${notes.length ? `, with ${counted(notes)}` : ''}.`, actions: [{ label: 'Read it', is: 'read', go: () => open(last.at(-1)!.id), main: device }, ...(device ? [] : [{ label: 'Show in folder', go: () => act(() => app.show(last.at(-1)!.id)), main: true }])] };
}

/** Each model in the project, and what it is doing. */
export function team(v: ProjectView): { name: string; provider: string; what: string }[] {
  const out = new Map<string, { name: string; provider: string; now: string[]; over: string[]; jobs: Set<string> }>();
  for (const s of v.project.steps) if (s.kind === 'agent') {
    const a = ['working', 'checking'].includes(v.states[s.id]!) ? v.project.attempts[s.id] : undefined;
    for (const [i, c] of modelsOf(s).entries()) {
      const m = out.get(c.model) ?? { name: c.name, provider: c.provider, now: [], over: [], jobs: new Set<string>() }, d = a?.doing?.find((x) => x.model === c.model); out.set(c.model, m); m.jobs.add(s.ideas ? 'proposes ideas' : s.reviews ? 'reviews' : i ? 'checks' : 'writes');
      if (d) (d.end ? m.over : m.now).push(d.end === 'failed' ? `did not finish ${d.what}` : d.end ? `finished ${d.what}` : d.what);
    }
  }
  return [...out.values()].map((m) => ({ name: m.name, provider: m.provider, what: list(m.now.length ? m.now : m.over.length ? m.over : [...m.jobs]) }));
}
