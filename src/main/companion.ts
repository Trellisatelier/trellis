// The iOS wire format is versioned separately from the Electron bridge. See docs/devices.md.
import { createHash } from 'node:crypto';
import { apply, atMost, forYou, redone } from '../shared/plan.ts';
import { TEMPLATES } from '../shared/templates.ts';
import type { Api, Attempt, Card, Message, Project, ProjectView, Step } from '../shared/types.ts';

export const version = 1;
export function invitation(routes: string[], pin: string, code: string, until: number) {
  const fields = new URLSearchParams({ v: String(version), pin, code, until: String(until) });
  for (const route of routes) fields.append('at', route);
  return `trellis://join#${fields}`;
}

const word = (x: unknown): x is string => typeof x === 'string' && x.trim().length > 0;
const words = (x: unknown): x is string[] => Array.isArray(x) && x.every(word);
type Command = { method: keyof Api | 'history'; args: unknown[]; project?: string; matches?: (current: Project) => boolean };

// Only these operations can reach the existing remote seat. Never dispatch an arbitrary IPC name.
export function command(path: string, body: unknown): Command | undefined {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return;
  const { folder, text, about, ids, id, sha, reason, keep, which, project, files, how, answer, step } = body as Record<string, unknown>;
  if (path === '/v1/projects') return { method: 'all', args: [] };
  if (path === '/v1/open' && word(folder)) return { method: 'openAt', args: [folder] };
  if (path === '/v1/create' && word(text) && words(files) && (how === 'plan' || TEMPLATES.some(t => t.id === how))) {
    return { method: 'create', args: [{ question: text.trim(), files }, how, false] };
  }
  // A delayed command from the old screen must not affect a different project with the same step IDs.
  if (!word(project)) return;
  switch (path) {
    case '/v1/history': return { project, method: 'history', args: [] };
    case '/v1/approval': {
      const { ai } = body as Record<string, unknown>;
      if (typeof ai === 'boolean' && word(sha)) {
        return { project, method: 'pilot', args: [ai], matches: p => !!p.pilot !== ai && approvalDigest(p) === sha };
      }
      break;
    }
    case '/v1/extend': {
      const { attempt, until } = body as Record<string, unknown>;
      if (word(id) && word(attempt) && Number.isSafeInteger(until)) {
        return { project, method: 'moreTime', args: [id], matches: p => {
          const a = p.attempts[id];
          return a?.id === attempt && deadline(a) === until;
        } };
      }
      break;
    }
    case '/v1/hush': return { project, method: 'hush', args: [] };
    case '/v1/files': if (words(files) && files.length) return { project, method: 'addFiles', args: [files] }; break;
    case '/v1/give': {
      if (!word(id)) break;
      const matches = (p: Project) => p.steps.some(s => s.id === id && s.kind === 'you' && !!s.goal && !s.link);
      if (word(text) && files == null) return { project, method: 'give', args: [id, text], matches };
      if (text == null && words(files) && files.length === 1) return { project, method: 'give', args: [id, null, files[0]], matches };
      break;
    }
    case '/v1/decide':
    case '/v1/amend': {
      if (!word(id) || !word(sha)) break;
      const matches = (p: Project) => {
        const plan = p.chat.find(m => m.id === id)?.plan;
        return plan?.state === 'open' && planDigest(p, plan) === sha;
      };
      if (path === '/v1/decide' && (answer === 'approve' || answer === 'no' || answer === 'start')) {
        return { project, method: 'decide', args: [id, answer], matches };
      }
      if (path === '/v1/amend' && word(step) && word(text)) {
        return { project, method: 'amend', args: [id, [{ do: 'change', id: step, set: { goal: text.trim() } }]], matches };
      }
      break;
    }
    case '/v1/revise':
    case '/v1/retry':
    case '/v1/discard': {
      if (!word(id) || !word(sha)) break;
      const matches = (p: Project) => {
        const attempt = p.attempts[id];
        return attempt ? attempt.state === 'ready' && attempt.sha === sha
          : path === '/v1/revise' && p.versions[id]?.at(-1)?.sha === sha;
      };
      if (path === '/v1/retry') return { project, method: 'retryReview', args: [id], matches };
      if (path === '/v1/discard') return { project, method: 'discard', args: [id, ''], matches };
      if (word(text) && text.length <= 2000) return { project, method: 'revise', args: [id, text], matches };
      break;
    }
    case '/v1/pages':
    case '/v1/evidence':
    case '/v1/text':
      if (word(id) && (which === 'draft' || (word(which) && /^[1-9]\d{0,8}$/.test(which)))) {
        const n = which === 'draft' ? which : Number(which);
        if (path === '/v1/text') return { project, method: 'read', args: [id, n] };
        if (word(sha)) return { project, method: path === '/v1/pages' ? 'pages' : 'evidence', args: [id, n],
          matches: p => (n === 'draft' ? p.attempts[id]?.sha : p.versions[id]?.[n - 1]?.sha) === sha };
      }
      break;
    case '/v1/message': if (word(text) && (about == null || word(about))) return { project, method: 'say', args: [text, about ?? null] }; break;
    case '/v1/run': if (ids === null || (Array.isArray(ids) && ids.length && words(ids))) return { project, method: 'go', args: [ids] }; break;
    case '/v1/stop': if (id === null || word(id)) return { project, method: 'stop', args: [id] }; break;
    case '/v1/approve':
      if (word(id) && word(sha) && typeof reason === 'string' && (keep == null || words(keep))) {
        return { project, method: 'approve', args: [id, sha, reason, keep ?? null] };
      }
  }
}

function describe(step: Step, detail: boolean) {
  const { id, name, kind, file, needs, goal, worker, checker, third, reviewers, checks, starts, auto, lock, minutes, tries,
    picks, finds, runs, codes, slides, reviews, paper, skill, limit } = step;
  return { id, name, kind, file, needs, ...(detail && { goal, starts, checks, auto, lock, minutes, tries,
    worker: worker && { name: worker.name }, checker: checker?.name, third: third?.name, reviewers: reviewers?.map(r => r.name),
    skill: skill?.name, limit: limit && atMost(limit), picks, finds, runs, codes, slides, reviews, paper }) };
}

// Extending the same attempt twice must require seeing the new deadline.
function deadline(a: Attempt) {
  if (!a.clock || (a.state !== 'working' && a.state !== 'checking')) return;
  return Math.round(Date.parse(a.clock.at) + a.clock.minutes * 60_000);
}

// Bind delegation to the workflow and work being reviewed. Taking back control
// should still work if an agent makes progress while the dialog is open.
function approvalDigest(p: Project) {
  const scope = p.pilot ? p.pilot.since : [
    p.steps, p.chat.find(m => m.plan?.state === 'open')?.plan?.changes,
    p.steps.map(({ id }) => [p.attempts[id]?.id, p.attempts[id]?.sha, p.versions[id]?.at(-1)?.sha]),
    p.events.length,
  ];
  return createHash('sha256').update(JSON.stringify([p.id, scope])).digest('hex');
}

// A proposal can be edited on another device without changing the message ID.
type Plan = NonNullable<Message['plan']>;
function planDigest(p: Project, plan: Plan) {
  return createHash('sha256').update(JSON.stringify([p.steps, plan.changes])).digest('hex');
}
function preview(p: Project, plan: Plan) {
  const { state, by } = plan;
  if (state !== 'open') return { state, by };
  try {
    const after = apply(p.steps, plan.changes);
    const before = new Map(p.steps.map(s => [s.id, s]));
    const steps = after.map(s => ({ ...describe(s, true),
      change: !before.has(s.id) ? 'New' : JSON.stringify(before.get(s.id)) !== JSON.stringify(s) ? 'Changed' : undefined }));
    const removed = p.steps.filter(s => !after.some(next => next.id === s.id)).map(s => s.name);
    const again = redone(p.steps, after, id => !!p.versions[id]?.length).map(s => s.name);
    return { state, sha: planDigest(p, plan), steps, removed, again };
  } catch { return { state }; } // A proposal the Mac cannot preview must not be actionable here.
}

// The list refreshes whenever any project changes. Keep the v1 shape, but send
// conversation and review details only for the project the device has open.
function snapshot(view: ProjectView, detail: boolean) {
  const { folder, states, queued, thinking, flying, project } = view;
  const steps = project.steps.map(step => describe(step, detail));
  const attempts = detail ? Object.fromEntries(Object.entries(project.attempts).map(([key, a]) => [key, {
    id: a.id, until: deadline(a), tryNo: a.tryNo, note: a.note, sha: a.sha, pdf: a.pdf, unsupported: a.unsupported, conflicts: a.conflicts?.map(({ detail }) => ({ detail })),
    results: a.results.map(({ check, reason, pass, seen, quote }) => ({ check, reason, pass, seen, quote })),
  }])) : {};
  const versions = detail ? Object.fromEntries(Object.entries(project.versions).map(([key, history]) =>
    [key, history.map(({ n, sha, text, pdf, model, at, results, unsupported }) => ({ n, sha, text, pdf, model, at, results, unsupported }))])) : {};
  const chat = detail ? project.chat.map(({ id, who, text, plan }) => ({ id, who, text, plan: plan && preview(project, plan) })) : [];
  const attention = project.steps.filter(({ id }) =>
    states[id] === 'failed' || view.outside[id] || view.offers[id] ||
    ((states[id] === 'needs-you' || states[id] === 'your-turn') && forYou(view, id))
  ).map(s => s.id);
  const approval = detail ? {
    ai: !!project.pilot, sha: approvalDigest(project), models: project.pilot?.by.map(c => c.name) ?? [],
    events: project.events.length, decisions: project.decisions?.length ?? 0,
  } : undefined;
  return { folder, states, queued, flying, thinking: detail ? thinking : null, hasPlan: project.chat.some(m => m.plan?.state === 'open'),
    attention, deciding: detail ? view.deciding : undefined, approval,
    outside: detail ? view.outside : undefined, offers: detail ? view.offers : undefined,
    inProgress: !!thinking || !!view.deciding || !!queued.length || Object.values(states).some(s => ['working', 'checking', 'away'].includes(s)),
    reviewingPlan: !!view.deciding && !view.deciding.step,
    project: { id: project.id, name: project.name, steps, attempts, versions, chat } };
}

/** Both replies and live updates use the same wire format. An unknown event stays on the Mac. */
export function companionValue(channel: string, value: unknown) {
  switch (channel) {
    case 'all': return (value as Card[]).map(({ folder, name, note, view }) => ({ folder, name, note, view: view && snapshot(view, false) }));
    case 'changed': return value === null ? null : snapshot(value as ProjectView, true);
  }
}

// Read this only on demand. A history request must not advance the project.
export function companionHistory({ events, decisions }: Project) {
  return {
    events: events.map(({ at, who, what }) => ({ at, who, what })),
    decisions: (decisions ?? []).map(({ at, step, name, do: action, what, by, why, n }) => ({ at, step, name, action, what, by, why, n })),
  };
}
