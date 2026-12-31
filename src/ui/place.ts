// Per-project reading place persistence (UI-06): remembers step, tab, view mode, slide page, and scroll offset.
import type { Step } from '../shared/types.ts';
import type { How, Tab } from './Sheet.tsx';

export type SavedSheet =
  | { kind: 'step'; id: string; tab?: Tab; how?: How; slide?: number; scroll?: number }
  | { kind: 'notices' }
  | { kind: 'talk' }
  | { kind: 'files' }
  | { kind: 'pilot' }
  | { kind: 'activity' };

export type ProjectPlace = {
  open: SavedSheet | null;
  label: string;
  at: number;
};

type StoreLike = Pick<Storage, 'getItem' | 'setItem'>;
const KEY = 'trellis:places:v1';

function readAll(store?: StoreLike | null): Record<string, ProjectPlace> {
  try {
    const raw = (store ?? (typeof localStorage !== 'undefined' ? localStorage : null))?.getItem(KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, ProjectPlace>) : {};
  } catch {
    return {};
  }
}

function writeAll(all: Record<string, ProjectPlace>, store?: StoreLike | null): void {
  try {
    (store ?? (typeof localStorage !== 'undefined' ? localStorage : null))?.setItem(KEY, JSON.stringify(all));
  } catch {
    // ignore storage quota / privacy errors
  }
}

export function loadPlace(folder: string, store?: StoreLike | null): ProjectPlace | null {
  if (!folder) return null;
  return readAll(store)[folder] ?? null;
}

export function savePlace(folder: string, place: ProjectPlace, store?: StoreLike | null): void {
  if (!folder) return;
  const all = readAll(store);
  all[folder] = place;
  writeAll(all, store);
}

export function movePlace(folder: string, target: string, store?: StoreLike | null): void {
  if (folder === target) return;
  const all = readAll(store);
  if (all[folder]) all[target] = all[folder];
  else delete all[target];
  delete all[folder];
  writeAll(all, store);
}

export function clearPlace(folder: string, store?: StoreLike | null): void {
  if (!folder) return;
  const all = readAll(store);
  delete all[folder];
  writeAll(all, store);
}

const TAB_NAMES: Record<Tab, string> = { doc: '', checks: 'Checks', links: 'Connections', if: 'If changed', history: 'History' };

/** Human-readable label for a saved place, e.g. "Research methodology → Evidence" or "Slides · slide 7". */
export function describePlace(open: SavedSheet | null, steps: Step[]): string {
  if (!open) return 'Overview';
  if (open.kind === 'notices') return 'Warnings & exceptions';
  if (open.kind === 'talk') return 'Conversation';
  if (open.kind === 'files') return 'Project files';
  if (open.kind === 'pilot') return 'Approval mode';
  if (open.kind === 'activity') return 'Activity log';
  const s = steps.find((x) => x.id === open.id);
  const name = s?.name ?? open.id;
  if (open.tab && open.tab !== 'doc') return `${name} → ${TAB_NAMES[open.tab]}`;
  if (open.how === 'why') return `${name} → Evidence`;
  if (open.how === 'text') return `${name} → Source`;
  if (open.slide && open.slide > 1) return `${name} · slide ${open.slide}`;
  return name;
}
