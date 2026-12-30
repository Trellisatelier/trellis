// Pure UI logic helpers shared across components and directly unit-testable in headless Node tests.
import { acceptedExceptions, draftHistory, forYou, need, notices, NUMBERS, preset, progress, QUOTES, thirdOf, warningStepsText, type Preset } from '../shared/plan.ts';
import { isTex, type AgentInfo, type Card, type Change, type Choice, type Evidence as Found, type FlagCounts, type Project, type ProjectView, type Result, type Step, type StepState } from '../shared/types.ts';
import { status } from './status.ts';

/** Which slide (1-indexed) occupies the largest vertical share of the viewport (UI-01). */
export function mostVisibleSlide(rects: { top: number; bottom: number }[], viewport: { top: number; bottom: number }): number {
  if (!rects.length) return 1;
  const mid = (viewport.top + viewport.bottom) / 2;
  let best = 1, bestArea = -1, bestDist = Infinity;
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i]!, area = Math.max(0, Math.min(r.bottom, viewport.bottom) - Math.max(r.top, viewport.top));
    const dist = Math.abs((r.top + r.bottom) / 2 - mid);
    if (area > bestArea + 0.5 || (Math.abs(area - bestArea) <= 0.5 && dist < bestDist)) {
      best = i + 1; bestArea = area; bestDist = dist;
    }
  }
  return best;
}

export type FlagItem = { key: string; block: number; words: string; unit: 'sentence' | 'number' | 'quote'; says: string };
/** Ordered unverified passages for flag-by-flag navigation, with unit counts matching the warnings summary (UI-03). */
export function collectFlags(got: Found | null): { items: FlagItem[]; counts: FlagCounts } {
  if (!got) return { items: [], counts: { sentences: 0, numbers: 0, quotes: 0, total: 0 } };
  const seen = new Set<string>(), items: FlagItem[] = [];
  let sentences = 0, numbers = 0, quotes = 0;
  got.blocks.forEach((b, block) => {
    for (const m of b.marks) {
      if (m.kind !== 'unverified') continue;
      const dedup = m.words || `${block}:${m.says}`;
      if (seen.has(dedup)) continue;
      seen.add(dedup);
      const unit: FlagItem['unit'] = m.says === 'Nothing in its files supports this'
        ? 'sentence'
        : m.says.startsWith('These words were not found') ? 'quote' : 'number';
      if (unit === 'number') numbers++;
      else if (unit === 'quote') quotes++;
      else sentences++;
      items.push({ key: `${block} ${m.kind} ${m.says}`, block, words: m.words, unit, says: m.says });
    }
  });
  return { items, counts: { sentences, numbers, quotes, total: items.length } };
}

/** Finds a span of `words` in flattened block text, respecting numeric token boundaries so e.g. "95" never highlights inside "p95" or "6.3" inside "GPT-6.3-Astra". */
export function findWordSpan(all: string, words: string): [number, number] | null {
  const want = words.replace(/[*_`\\]/g, '').replace(/\s+/g, ' ').trim();
  if (!want) return null;
  if (/^-?\d[\d,.]*(?:e[+-]?\d+)?$/i.test(want)) {
    let at = 0;
    while ((at = all.indexOf(want, at)) >= 0) {
      const before = at > 0 ? all.slice(Math.max(0, at - 4), at) : '';
      const prev = before.at(-1) ?? '';
      const after = all.slice(at + want.length, at + want.length + 3);
      const next = after[0] ?? '';
      const insideIdent = /[\p{L}\p{N}_.]/u.test(prev) || /[\p{L}][-\u2010-\u2015\u2212]$/u.test(before);
      const extendsNum = /\d/.test(next) || (next === '.' && /\d/.test(after[1] ?? '')) || (/^[-\u2010-\u2015\u2212][\p{L}]/u.test(after));
      if (!insideIdent && !extendsNum) return [at, at + want.length];
      at += want.length;
    }
  }
  const i = all.indexOf(want);
  return i >= 0 ? [i, i + want.length] : null;
}

/** Precise display titles for programmatic checks whose scope is narrower than the full Evidence audit. */
export function checkDisplayTitle(r: Pick<Result, 'check' | 'by'>): string {
  if (r.by === 'program' && r.check === NUMBERS) return 'Reported numbers match program outputs or inputs';
  if (r.by === 'program' && r.check === QUOTES) return 'Cited quotes match their named files';
  return r.check;
}

/** Explains scope differences when a programmatic number/quote check passed while Evidence still reports warnings on the step. */
export function checkScopeNote(r: Pick<Result, 'check' | 'by' | 'pass'>, flags?: FlagCounts): string | null {
  if (r.by !== 'program' || !r.pass || !flags) return null;
  if (r.check === NUMBERS && flags.numbers > 0) {
    return `Evidence still flags ${flags.numbers} ${flags.numbers === 1 ? 'number' : 'numbers'}: this check compares report-body values against program outputs and inputs, while Evidence also flags numbers lacking independent recomputation, traced to AI-assumed inputs, or in appended program notes.`;
  }
  if (r.check === QUOTES && flags.quotes > 0) {
    return `Evidence still flags ${flags.quotes} ${flags.quotes === 1 ? 'quote' : 'quotes'}: this check verifies explicit "…" [File] citations in the report body, while Evidence also flags quotes traced to AI-assumed inputs or outside the checked body.`;
  }
  return null;
}

const PY_STDLIB = new Set([
  'abc', 'argparse', 'array', 'ast', 'asyncio', 'base64', 'binascii', 'bisect', 'bz2', 'calendar', 'cmath', 'cmd',
  'code', 'codecs', 'collections', 'concurrent', 'configparser', 'contextlib', 'copy', 'csv', 'ctypes', 'dataclasses',
  'datetime', 'dbm', 'decimal', 'difflib', 'dis', 'doctest', 'email', 'enum', 'errno', 'faulthandler', 'fnmatch',
  'fractions', 'ftplib', 'functools', 'gc', 'getopt', 'glob', 'gzip', 'hashlib', 'heapq', 'hmac', 'html', 'http',
  'importlib', 'inspect', 'io', 'ipaddress', 'itertools', 'json', 'linecache', 'locale', 'logging', 'lzma', 'marshal',
  'math', 'mimetypes', 'mmap', 'modulefinder', 'multiprocessing', 'numbers', 'operator', 'optparse', 'os', 'pathlib',
  'pdb', 'pickle', 'pkgutil', 'platform', 'pprint', 'profile', 'pstats', 'queue', 'random', 're', 'runpy', 'sched',
  'secrets', 'select', 'selectors', 'shelve', 'shlex', 'shutil', 'signal', 'site', 'smtplib', 'socket', 'sqlite3',
  'ssl', 'stat', 'statistics', 'string', 'struct', 'subprocess', 'sys', 'sysconfig', 'tarfile', 'tempfile', 'textwrap',
  'threading', 'time', 'timeit', 'tokenize', 'tomllib', 'traceback', 'tracemalloc', 'types', 'typing', 'unicodedata',
  'unittest', 'urllib', 'uuid', 'venv', 'warnings', 'weakref', 'xml', 'zipapp', 'zipfile', 'zlib', '__future__',
  'trellis',
]);

/** Lists third-party Python top-level modules imported by one or more programs (excluding stdlib and bundled trellis.py). */
export function pythonThirdPartyImports(programs: readonly string[]): string[] {
  const found = new Set<string>();
  for (const src of programs) {
    for (const rawLine of src.split('\n')) {
      const line = rawLine.replace(/#.*$/, '').trim();
      if (!line) continue;
      const fromM = /^from\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(line);
      if (fromM) {
        if (!PY_STDLIB.has(fromM[1]!)) found.add(fromM[1]!);
        continue;
      }
      const impM = /^import\s+(.+)$/.exec(line);
      if (impM) {
        for (const part of impM[1]!.split(',')) {
          const mod = /^([A-Za-z_][A-Za-z0-9_]*)/.exec(part.trim())?.[1];
          if (mod && !PY_STDLIB.has(mod)) found.add(mod);
        }
      }
    }
  }
  return [...found].sort();
}

/** Accurate standalone execution note for Experiment > Code and numbers, noting third-party Python dependencies when imported. */
export function standalonePythonNote(opts: { single: boolean; programs: readonly string[] }): string {
  const pkgs = pythonThirdPartyImports(opts.programs);
  const subject = opts.single ? 'The program and trellis.py are saved in the project folder. It runs' : 'Both programs and trellis.py are saved in the project folder. They run';
  if (!pkgs.length) return `${subject} without Trellis in standard Python 3.`;
  return `${subject} without Trellis in Python 3 once ${pkgs.length === 1 ? 'its required package is' : 'their required packages are'} installed (${pkgs.join(', ')}).`;
}

/** Determines which actions belong in the step overflow menu so wide headers never duplicate inline buttons while compact widths keep all actions accessible. */
export function stepOverflowActions(opts: { compact: boolean; canShow: boolean; canEdit: boolean; canModels: boolean }): ('show' | 'edit' | 'models' | 'remove')[] {
  if (!opts.compact) return ['remove'];
  return [
    ...(opts.canShow ? ['show' as const] : []),
    ...(opts.canEdit ? ['edit' as const] : []),
    ...(opts.canModels ? ['models' as const] : []),
    'remove' as const,
  ];
}

/** Storage key for the collapsible mini-Weave bar on step/detail sheets. */
export const MINI_WEAVE_KEY = 'trellis.miniWeave';

/** Reads saved mini-Weave preference (defaults to collapsed so step content gets more focus room). */
export function readMiniWeavePref(storage: Pick<Storage, 'getItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined): boolean {
  try { return storage?.getItem(MINI_WEAVE_KEY) === 'open'; } catch { return false; }
}

/** Saves mini-Weave expand/collapse preference without failing if storage is unavailable. */
export function writeMiniWeavePref(open: boolean, storage: Pick<Storage, 'setItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined): void {
  try { storage?.setItem(MINI_WEAVE_KEY, open ? 'open' : 'collapsed'); } catch { /* ignore storage restrictions */ }
}

/** Mini-Weave stays visible when explicitly expanded, or automatically during plan preview / If-changed ripple. */
export function miniWeaveVisible(opts: { open: boolean; hasPreview: boolean; hasRipple: boolean }): boolean {
  return opts.open || opts.hasPreview || opts.hasRipple;
}

export type CoordinatorScope = {
  scope: 'overview' | 'current-step' | 'other-step' | 'project';
  badge: string | null;
  jumpStepId: string | null;
  jumpLabel: string | null;
};

/**
 * Clarifies whether the coordinator footer line describes the currently open step, another step
 * elsewhere in the project, or project-wide state, and provides a direct jump action when relevant.
 */
export function coordinatorNoticeScope(opts: {
  hasSheet: boolean;
  openStepId?: string | null;
  statusStepId?: string | null;
  statusStepName?: string | null;
}): CoordinatorScope {
  if (!opts.hasSheet) return { scope: 'overview', badge: null, jumpStepId: null, jumpLabel: null };
  if (opts.openStepId && opts.statusStepId && opts.statusStepId === opts.openStepId) {
    return { scope: 'current-step', badge: 'This step', jumpStepId: null, jumpLabel: null };
  }
  if (opts.statusStepId && opts.statusStepId !== opts.openStepId) {
    return {
      scope: 'other-step',
      badge: 'Elsewhere in project',
      jumpStepId: opts.statusStepId,
      jumpLabel: opts.statusStepName ? `Open ${opts.statusStepName}` : 'Open step',
    };
  }
  return { scope: 'project', badge: 'Project status', jumpStepId: null, jumpLabel: null };
}

// A phone puts personal decisions first without changing the order of the plan itself.
export function phoneSteps(view: ProjectView): Step[] {
  const waiting: Step[] = [], rest: Step[] = [];
  for (const step of view.project.steps) (forYou(view, step.id) ? waiting : rest).push(step);
  return [...waiting, ...rest];
}

/** Returns the set of step IDs directly connected to `id` (itself, its direct inputs, and steps that directly use it) for Weave path highlighting. */
export function connectedSteps(steps: readonly Step[], id: string | null | undefined): Set<string> {
  const related = new Set<string>();
  if (!id) return related;
  const target = steps.find((s) => s.id === id);
  if (!target) return related;
  related.add(target.id);
  for (const n of [...target.needs, ...Object.keys(target.feedback ?? {})]) related.add(n);
  for (const s of steps) if (s.needs.includes(target.id) || Object.hasOwn(s.feedback ?? {}, target.id)) related.add(s.id);
  return related;
}

export const LOOK: Record<StepState, string> = { accepted: 'on', waiting: 'off', working: 'work', checking: 'work', 'needs-you': 'ask', 'out-of-date': 'redo', stopped: 'redo', failed: 'redo', 'your-turn': 'ask', away: 'work' };
export const WORDS: Record<StepState, string> = { 'your-turn': 'Your turn', away: 'On your hardware', accepted: 'Approved', waiting: 'Not started', working: 'Working', checking: 'Being checked', 'needs-you': 'Needs approval', 'out-of-date': 'Out of date', stopped: 'Stopped', failed: 'Not finished' };

/** Explicit node state label, unifying Draft set aside across graph and sheet (UI-02, UI-08). */
export function nodeBadge(s: Step, st: StepState, opts: { outside?: ProjectView['outside']; queued?: string[]; decided?: string[]; offers?: ProjectView['offers']; turned?: string; histLabel?: string | null }): { label: string; look: string } {
  if (opts.outside?.[s.id] === 'edited') return { label: 'Edited by you', look: 'ask' };
  if (opts.outside?.[s.id] === 'missing') return { label: 'File missing', look: 'ask' };
  if (opts.turned === ' new') return { label: 'New', look: 'off' };
  if (opts.turned === ' cut') return { label: 'Removed', look: 'off' };
  if (opts.histLabel) return { label: opts.histLabel, look: 'redo' };
  if (st === 'waiting' && opts.queued?.includes(s.id)) return { label: 'Up next', look: 'work' };
  if (opts.offers?.[s.id]) return { label: 'Newer version', look: 'ask' };
  if (s.link && st === 'waiting') return { label: 'Not ready yet', look: 'off' };
  if (opts.decided?.includes(s.id)) return { label: 'AI decides', look: 'work' };
  if (st === 'accepted' && s.kind === 'you') return { label: 'Input ready', look: 'on' };
  return { label: WORDS[st], look: LOOK[st] };
}

export type RowTarget = { kind: 'step'; stepId: string; tab?: 'doc' | 'checks' } | { kind: 'notices' } | { kind: 'find' } | { kind: 'open' };
export type RowSummary = {
  category: 'needs-approval' | 'action-available' | 'working' | 'complete' | 'lost';
  badge: string;
  detail: string;
  actionLabel: string;
  target: RowTarget;
};

const nothing = () => {};
const isWorking = (v: ProjectView) => !!v.thinking || Object.values(v.states).some((s) => s === 'working' || s === 'checking');
/** One sentence about a project, the same as on its own page. */
export const projectLine = (v: ProjectView) => (v.thinking ? 'The coordinator is answering.' : v.project.chat.some((m) => m.plan?.state === 'open') ? 'The coordinator proposed a plan.' : status(v, nothing, nothing, nothing).text);

/** Filters All-projects cards by project name (case-insensitive multi-token match), preserving order without mutating input. */
export function filterProjectsByName<T extends Pick<Card, 'name'>>(cards: readonly T[], query: string): T[] {
  const trimmed = query.trim();
  if (!trimmed) return [...cards];
  const tokens = trimmed.toLowerCase().split(/\s+/).filter(Boolean);
  return cards.filter((c) => {
    const name = c.name.toLowerCase();
    return tokens.every((tok) => name.includes(tok));
  });
}

/** Clear status and single direct action for a project row, distinguishing pending approvals from available actions (UI-05). */
export function projectRowSummary(c: Card): RowSummary {
  if (!c.view) {
    const opening = c.note === 'Opening it…';
    return { category: 'lost', badge: opening ? 'Opening' : 'Not found', detail: opening ? c.note : `${c.note} Choose the folder to reconnect.`, actionLabel: 'Find folder', target: { kind: 'find' } };
  }
  const v = c.view, p = v.project, mine = p.steps.filter((s) => s.kind === 'agent');
  const needsYou = need(v);
  if (needsYou) {
    const ready = mine.find((s) => v.states[s.id] === 'needs-you' && forYou(v, s.id));
    const yours = p.steps.find((s) => v.states[s.id] === 'your-turn' && forYou(v, s.id));
    const awayId = Object.keys(v.outside)[0];
    const offerStep = p.steps.find((s) => v.offers[s.id]);
    const failedStep = mine.find((s) => v.states[s.id] === 'failed');
    const step = ready ?? yours ?? (awayId ? p.steps.find((s) => s.id === awayId) : undefined) ?? offerStep ?? failedStep;
    const actionLabel = ready ? (ready.picks ? 'Choose option' : 'Review draft') : yours ? `Add ${yours.name}` : p.chat.some((m) => m.plan?.state === 'open') ? 'Review plan' : step ? `Open ${step.name}` : 'Open project';
    return {
      category: 'needs-approval',
      badge: needsYou,
      detail: projectLine(v),
      actionLabel,
      target: step ? { kind: 'step', stepId: step.id } : { kind: 'open' },
    };
  }
  if (isWorking(v)) {
    return { category: 'working', badge: 'Working', detail: projectLine(v), actionLabel: 'Open project', target: { kind: 'open' } };
  }
  const setAsideStep = mine.find((s) => !!draftHistory(p, s.id));
  if (setAsideStep) {
    const hist = draftHistory(p, setAsideStep.id)!;
    return {
      category: 'action-available',
      badge: hist.label,
      detail: `${setAsideStep.name}: ${hist.summary}`,
      actionLabel: 'Review last attempt',
      target: { kind: 'step', stepId: setAsideStep.id, tab: 'doc' },
    };
  }
  const openWarnings = notices(p, v.flags).filter((x) => x.kind === 'warning');
  const exceptions = acceptedExceptions(p);
  const allDone = mine.length > 0 && mine.every((s) => v.states[s.id] === 'accepted');
  if (allDone && openWarnings.length > 0) {
    const warnCount = warningStepsText(openWarnings.length);
    const excText = exceptions.length ? ` · ${exceptions.length} approved ${exceptions.length === 1 ? 'exception' : 'exceptions'}` : '';
    return {
      category: 'action-available',
      badge: 'Complete',
      detail: `${warnCount}${excText}`,
      actionLabel: `Review ${warnCount}`,
      target: { kind: 'notices' },
    };
  }
  if (allDone) {
    const paper = [...mine].reverse().find((s) => isTex(s.file) && !s.slides);
    const slides = [...mine].reverse().find((s) => s.slides);
    const deliverable = paper ?? slides;
    const excText = exceptions.length ? ` · ${exceptions.length} approved ${exceptions.length === 1 ? 'exception' : 'exceptions'}` : '';
    return {
      category: 'complete',
      badge: 'Complete',
      detail: `${progress(p.steps, v.states)}${excText}`,
      actionLabel: paper ? 'Open paper' : slides ? 'Open slides' : 'Open project',
      target: deliverable ? { kind: 'step', stepId: deliverable.id } : { kind: 'open' },
    };
  }
  return {
    category: 'action-available',
    badge: 'Ready to run',
    detail: projectLine(v),
    actionLabel: 'Open project',
    target: { kind: 'open' },
  };
}

export type PresetDiffRow = { label: string; before: string; after: string };
export type PresetPreview = { kind: Preset; rows: PresetDiffRow[]; changes: Change[]; coordinator?: Choice };

const choiceText = (c: Choice | undefined | null) => (c ? `${c.name}${c.effort ? ` (${c.effort})` : ''}` : 'None');
const sameChoice = (a: Choice | undefined, b: Choice | undefined) => !b || (a?.model === b.model && a.effort === b.effort);

/** Computes the exact steps and coordinator that would change when applying a preset to a named project (UI-07). */
export function previewPreset(project: Project, agents: AgentInfo[], kind: Preset): PresetPreview {
  const steps = project.steps.filter((s) => s.kind === 'agent');
  const lead = project.coordinator && preset(agents, project.coordinator, kind);
  const rows: PresetDiffRow[] = [];
  const changes: Change[] = [];

  if (lead && !sameChoice(project.coordinator, lead)) {
    rows.push({ label: 'Coordinator', before: choiceText(project.coordinator), after: choiceText(lead) });
  }
  for (const s of steps) {
    const worker = preset(agents, s.worker!, kind);
    const checker = s.checker ? preset(agents, s.checker, kind) : undefined;
    const reviewers = s.reviewers?.map((c) => preset(agents, c, kind) ?? c);
    if (!worker || (s.checker && !checker)) continue;
    const changed = !sameChoice(s.worker, worker)
      || (!!s.checker && !sameChoice(s.checker, checker))
      || (!!reviewers && reviewers.some((c, i) => !sameChoice(s.reviewers![i], c)));
    if (!changed) continue;
    const fmt = (w?: Choice, ck?: Choice | null, revs?: Choice[]) =>
      revs?.length ? revs.map(choiceText).join(', ') : `${choiceText(w)}${ck ? ` / checked by ${choiceText(ck)}` : ''}`;
    rows.push({ label: s.name, before: fmt(s.worker, s.checker, s.reviewers), after: fmt(worker, checker, reviewers) });
    changes.push({
      do: 'change', id: s.id,
      set: {
        worker, checker: checker ?? null,
        ...(reviewers ? { reviewers } : {}),
        ...(s.third ? { third: thirdOf(agents, worker, checker ?? null, s.third) } : {}),
      },
    });
  }
  return { kind, rows, changes, ...(lead && !sameChoice(project.coordinator, lead) ? { coordinator: lead } : {}) };
}
