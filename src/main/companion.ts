// The iOS wire format is versioned separately from the Electron bridge. See docs/devices.md.
import type { Api, Card, ProjectView } from '../shared/types.ts';

export const version = 1;
export function invitation(routes: string[], pin: string, code: string, until: number) {
  const fields = new URLSearchParams({ v: String(version), pin, code, until: String(until) });
  for (const route of routes) fields.append('at', route);
  return `trellis://join#${fields}`;
}

const word = (x: unknown): x is string => typeof x === 'string' && x.trim().length > 0;
const words = (x: unknown) => Array.isArray(x) && x.every(word);
type Command = { method: keyof Api; args: unknown[]; project?: string };

// Only these operations can reach the existing remote seat. Never dispatch an arbitrary IPC name.
export function command(path: string, body: unknown): Command | undefined {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return;
  const { folder, text, about, ids, id, sha, reason, keep, which, project } = body as Record<string, unknown>;
  if (path === '/v1/projects') return { method: 'all', args: [] };
  if (path === '/v1/open' && word(folder)) return { method: 'openAt', args: [folder] };
  // A delayed command from the old screen must not affect a different project with the same step IDs.
  if (!word(project)) return;
  switch (path) {
    case '/v1/text':
      if (word(id) && (which === 'draft' || (word(which) && /^[1-9]\d{0,8}$/.test(which)))) {
        return { project, method: 'read', args: [id, which === 'draft' ? which : Number(which)] };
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

// The list refreshes whenever any project changes. Keep the v1 shape, but send
// conversation and review details only for the project the device has open.
function snapshot(view: ProjectView, detail: boolean) {
  const { folder, states, queued, thinking, flying, project } = view;
  const steps = project.steps.map(({ id, name, kind, file, needs, goal, worker, picks, finds, runs, codes, slides, reviews, paper }) => ({
    id, name, kind, file, needs,
    ...(detail && { goal, worker: worker && { name: worker.name }, picks, finds, runs, codes, slides, reviews, paper }),
  }));
  const attempts = detail ? Object.fromEntries(Object.entries(project.attempts).map(([key, a]) => [key, {
    id: a.id, note: a.note, sha: a.sha, unsupported: a.unsupported, conflicts: a.conflicts?.map(({ detail }) => ({ detail })),
    results: a.results.map(({ check, reason, pass, seen }) => ({ check, reason, pass, seen })),
  }])) : {};
  const versions = detail ? Object.fromEntries(Object.entries(project.versions).map(([key, history]) =>
    [key, history.map(({ n, sha }) => ({ n, sha }))])) : {};
  const chat = detail ? project.chat.map(({ id, who, text, plan }) => ({ id, who, text, plan: plan && { state: plan.state } })) : [];
  return { folder, states, queued, flying, thinking: detail ? thinking : null,
    project: { id: project.id, name: project.name, steps, attempts, versions, chat } };
}

/** Both replies and live updates use the same wire format. An unknown event stays on the Mac. */
export function companionValue(channel: string, value: unknown) {
  switch (channel) {
    case 'all': return (value as Card[]).map(({ folder, name, note, view }) => ({ folder, name, note, view: view && snapshot(view, false) }));
    case 'changed': return value === null ? null : snapshot(value as ProjectView, true);
  }
}
