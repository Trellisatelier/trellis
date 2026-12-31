// Turns a ready-made plan into an ordinary proposal for one project.
import { cpus, totalmem } from 'node:os';
import { apply, preset, reviewersOf, thirdOf, usualTime } from '../shared/plan.ts';
import { TEMPLATES, templateSteps } from '../shared/templates.ts';
import type { AgentInfo, Change, ReviewLevel, Usual } from '../shared/types.ts';
import { usual } from './coordinator.ts';
import { Plain, type Store } from './project.ts';
import { library } from './skills.ts';

/** Other hardware that the person already named. Some words say it by themselves; others, such as "server", only beside a word for running something. */
export function hardwareIn(question: string): string {
  const sure = /\b(gpus?|tpus?|cuda|graphics cards?|slurm|hpc|supercomputers?|ssh|nvidia|dgx|jetson|raspberry pi|colab|runpod|ec2|[abhlv]\d{2,3}s?|rtx ?\d+|(gtx|quadro|tesla) ?\w*\d\w*)\b/i, maybe = /\b(clusters?|servers?|workstations?|nodes?|cloud|aws|azure|remote (machine|computer|host))\b/i, use = /\b(run|runs|running|train|training|execute|compute|submit|log ?in|access to|available|have|use|using)\b/i;
  return (question.match(/[^.!?\n]+(?:[.!?](?!\s|$)[^.!?\n]*)*[.!?]*/g) ?? []).map((x) => x.trim()).filter((x) => sure.test(x) || (maybe.test(x) && use.test(x))).join(' ').slice(0, 800);
}
const NAMED = (words: string, mac: string) => `This is what you wrote in your question: “${words}”
The experiment is planned for that, and not for this Mac (${mac}).

Not known yet. Fill in what you know. What you leave as it is stays open, and nobody will guess it:
- Which graphics cards, and how many: not known yet
- Memory: not known yet
- How long it can be used at a time: not known yet
- How you reach it, for example with ssh, and whether it starts jobs with Slurm: not known yet`;

export function propose(store: Store, id: string, agents: AgentInfo[], kept: Partial<Usual> = {}, level: ReviewLevel = 'basic'): void {
  if (id === 'quick') {
    const worker = store.project.coordinator;
    if (!worker) throw new Plain('Choose a model to write the draft.');
    const taken = new Set(store.project.steps.map((s) => s.name.toLowerCase()));
    let name = 'Draft';
    for (let i = 2; taken.has(name.toLowerCase()); i++) name = 'Draft ' + i;
    const changes: Change[] = [{ do: 'add', id: 'new-draft', set: {
      name, format: 'md', goal: 'Answer the request in Question using the attached material. State what remains uncertain.',
      needs: store.project.steps.map((s) => s.id), worker, checker: null, checks: ['The draft answers the request and supports its claims'],
      minutes: usualTime('md'), tries: 1, auto: false,
    } }];
    apply(store.project.steps, changes);
    store.tell({ who: 'app', text: 'One draft by ' + worker.name + '. Review the inputs before starting. You will check the draft yourself.', plan: { changes, state: 'open' } });
    return;
  }
  const t = TEMPLATES.find((x) => x.id === id); if (!t) throw new Plain('There is no such plan.');
  const files = store.project.steps.filter((s) => s.id !== 'question').map((s) => s.id), steps = templateSteps(t, level, !!files.length), there = new Set(['question', ...steps.map((s) => s.id)]);
  const worker = usual(agents, undefined, kept), checker = usual(agents, worker, kept), skills = library(), third = thirdOf(agents, worker, checker), mac = `${cpus()[0]?.model ?? 'this Mac'}, ${cpus().length} cores, ${Math.round(totalmem() / 2 ** 30)} GB of memory`, named = hardwareIn(store.read('question'));
  // An attachment such as Results.csv or Proposal.md already owns that name.
  // Keep the input intact and distinguish the generated step in this project.
  const taken = new Set(store.project.steps.map((s) => s.name.toLowerCase()));
  const namedSteps = steps.map((step) => {
    let name = step.name;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${step.name} ${n}`;
    taken.add(name.toLowerCase());
    return { ...step, name };
  });
  const changes = namedSteps.map(({ id, checked, opens, unlessFiles: _, skill, checks = [], minutes, starts, ...s }): Change => {
    // Use the provider's recommended full model and its strongest supported reasoning level.
    const best = (id === 'draft' || id === 'proposal') && preset(agents, worker, 'best');
    const levels = best && agents.find((a) => a.provider === best.provider)?.models.find((m) => m.id === best.model)?.efforts;
    const writer = best && levels ? { ...best, effort: ['max', 'xhigh', 'high', 'medium'].find((e) => levels.includes(e)) ?? best.effort } : worker;
    const k = skills.find((x) => x.id === skill);
    const needs = opens.flatMap((o) => o === 'files' ? files : there.has(o) ? [o === 'question' ? o : `new-${o}`] : []);
    return { do: 'add', id: `new-${id}`, set: {
      ...s, checks, needs, worker: writer, checker: checked ? checker : null,
      ...(s.format === 'ideas' ? { third } : s.format === 'review' ? { reviewers: reviewersOf(agents, worker, checker) } : {}),
      ...(starts ? { starts: named && id === 'hardware' ? NAMED(named, mac) : starts.replace('{mac}', mac) } : {}),
      minutes: minutes ?? usualTime(s.format), tries: 2, auto: !!s.auto,
      ...(k ? { skill: { id: k.id, name: k.name, sha: k.sha } } : {}),
    } };
  });
  apply(store.project.steps, changes);
  const asked = namedSteps.filter((s) => s.format === 'you').map((s) => s.name);
  store.tell({ who: 'app', text: `This is the plan “${t.name}”. Open any step to see what it will do and what its page looks like, and change what you like. Nothing runs until you approve.${t.lacks && !files.length ? ` ${t.lacks}` : ''}${asked.length ? ` You will be asked for ${asked.join(' and ')}.` : ''}`, plan: { changes, state: 'open' } });
}
