// Searchable registry and keyboard navigation helpers for Trellis Settings.
// Pure logic (no DOM/Electron runtime required for matching/ranking) so every path is unit-testable.

export type SettingsCategory = 'agents' | 'skills' | 'look' | 'folders' | 'devices' | 'updates';

export const CATEGORY_LABELS: Record<SettingsCategory, string> = {
  agents: 'Agents and models',
  skills: 'Skills',
  look: 'Appearance',
  folders: 'Project folders',
  devices: 'Devices',
  updates: 'Updates',
};

export type SettingEntry = {
  id: string;
  label: string;
  category: SettingsCategory;
  categoryLabel: string;
  description: string;
  keywords: string[];
  onlyHere?: boolean;
};

const entry = (
  id: string,
  category: SettingsCategory,
  label: string,
  description: string,
  keywords: string[],
  onlyHere = false,
): SettingEntry => ({
  id,
  category,
  categoryLabel: CATEGORY_LABELS[category],
  label,
  description,
  keywords,
  ...(onlyHere ? { onlyHere: true } : {}),
});

const kw = (s: TemplateStringsArray) => s[0]!.split('|');

export const SETTINGS_INDEX: readonly SettingEntry[] = [
  // Agents and models
  entry('agents-accounts', 'agents', 'Connected agents and accounts', 'Sign in, disconnect, check usage allowance, or connect API services', kw`claude|codex|gemini|antigravity|sign in|login|disconnect|account|allowance|limits|quota|api key|openrouter|grok|kimi|bedrock|custom|service|provider`),
  entry('agents-defaults', 'agents', 'App defaults', 'Default coordinator, worker, and checker models for new projects and steps', kw`default|models|coordinator|worker|checker|does the work|checks it|thinking|effort|new projects`),
  entry('agents-overrides', 'agents', 'Project overrides', 'Per-project model assignments and bulk presets without changing other projects', kw`override|project models|preset|best|balanced|saving|bulk|per-step|thinking|effort`),

  // Skills
  entry('skills-library', 'skills', 'Skills library', 'Browse, add from folder or GitHub, renew, or remove reusable step skills', kw`skill|instructions|github|folder|writing|figures|templates|library`),

  // Appearance
  entry('look-theme', 'look', 'Theme', 'Choose Linen, Daylight, Loom, Midnight, Pine, Slate, High contrast, or Match computer', kw`theme|dark|light|linen|daylight|loom|midnight|pine|slate|high contrast|contrast|auto|match computer|color scheme`),
  entry('look-width', 'look', 'Page width', 'How much of the window an open step uses (Usual, Wide, Full)', kw`width|page width|usual|wide|full|layout|sheet`),
  entry('look-colors', 'look', 'Agent colors', 'Color palette for agents, including Clearest for color blindness', kw`agent colors|colors|color blind|colorblind|clearest|standard|soft|palette`),
  entry('look-strand', 'look', 'Strands', 'How pipeline connections are drawn (Threads, Solid, Fine)', kw`strands|weave|threads|solid|fine|lines|graph|connections`),
  entry('look-pages', 'look', 'Pages', 'White or theme-matched document pages for dark themes', kw`pages|white|match theme|dark paper|dark mode`),
  entry('look-info', 'look', 'Step details', 'Show full details or names only under each step in the Weave', kw`step details|names only|full|labels|graph`),
  entry('look-size', 'look', 'Size', 'Scale everything in the window (Standard, Large, Larger)', kw`size|zoom|scale|text size|standard|large|larger|bigger`),
  entry('look-motion', 'look', 'Motion', 'Control animation speed (Full, Calm, Off) alongside system reduced motion', kw`motion|animation|reduced motion|calm|off|full|still`),
  entry('look-font-app', 'look', 'App font', 'Font for buttons, labels, and Settings', kw`app font|ui font|font|typeface|schibsted|system`),
  entry('look-font-reading', 'look', 'Reading font', 'Font for documents and agent writing (Serif, Easy to read, installed fonts)', kw`reading font|document font|font|serif|easy to read|atkinson|hyperlegible|prose`),
  entry('look-language', 'look', 'Language', 'Display language for the window and agent conversation language', kw`language|locale|translation|english|chinese|japanese|korean|german|spanish|french|arabic|russian|polish|portuguese|vietnamese`),
  entry('look-font-code', 'look', 'Code font', 'Monospace font for programs and code output', kw`code font|monospace|menlo|sf mono|program font|font`),
  entry('look-reset', 'look', 'Reset appearance', 'Restore Appearance theme, size, motion, and font choices to defaults', kw`reset|restore defaults|default appearance`),

  // Project folders
  entry('folders-home', 'folders', 'Default project folder', 'Where new Trellis projects are saved on this computer', kw`folder|default folder|directory|save|location|home|new projects|storage|path`),
  entry('folders-projects', 'folders', 'Your projects', 'Open, reveal in Finder, relocate, or remove projects in your list', kw`projects|finder|open|remove|recent|missing folder`),
  entry('folders-how', 'folders', 'How Trellis uses a folder', 'How edits, copies, linked results, and moved project folders behave', kw`how trellis uses|folder rules|backup|moved folder|outside edits`),

  // Devices (only on the host computer)
  entry('devices-add', 'devices', 'Add a device', 'Connect a phone, tablet, or other computer to use this Trellis', kw`device|phone|tablet|remote|qr|network|mobile|pair|connect|ios|iphone|ipad|pause access|rename device`, true),
  entry('devices-tailscale', 'devices', 'Tailscale', 'Reach Trellis from anywhere over your private Tailscale network', kw`tailscale|vpn|anywhere|remote|private network`, true),

  // Updates
  entry('updates-app', 'updates', 'App updates', 'Check for newer stable Trellis releases and see how to update safely', kw`update|updates|version|upgrade|release|releases|homebrew|brew|dmg|latest|new version|check for updates`),
];

const companionUpdates = entry('updates-app', 'updates', 'Trellis Companion updates', 'Check for updates in the App Store and see installed versions', kw`iphone|ipad|ios|build|appstore|app store|store|app|automatic updates|upgrade|release|latest|mac`);
const QUICK_IDS = ['look-theme', 'look-size', 'look-motion', 'look-language', 'agents-defaults', 'folders-home'];

export type SettingsSearchResult = {
  query: string;
  state: 'empty' | 'results' | 'no-results';
  matches: SettingEntry[];
  suggestions: SettingEntry[];
};

function scoreEntry(item: SettingEntry, tokens: string[], full: string): number {
  const label = item.label.toLowerCase();
  const cat = item.categoryLabel.toLowerCase();
  const desc = item.description.toLowerCase();
  const kws = item.keywords.map((k) => k.toLowerCase());
  const haystack = `${label} ${cat} ${desc} ${kws.join(' ')}`;

  for (const tok of tokens) {
    if (!haystack.includes(tok)) return 0;
  }

  let score = 0;
  if (label === full) score += 1000;
  else if (label.startsWith(full)) score += 600;
  else if (label.includes(full)) score += 420;

  if (kws.some((k) => k === full)) score += 360;
  else if (kws.some((k) => k.startsWith(full))) score += 260;

  for (const tok of tokens) {
    if (label === tok) score += 180;
    else if (label.split(/\s+/).some((w) => w.startsWith(tok))) score += 120;
    else if (label.includes(tok)) score += 80;
    else if (kws.some((k) => k === tok)) score += 90;
    else if (kws.some((k) => k.startsWith(tok))) score += 60;
    else if (cat.includes(tok)) score += 40;
    else score += 20;
  }
  return score;
}

/** Searches named settings across categories without mutating any preference state. */
export function searchSettings(query: string, opts: { away?: boolean; companion?: boolean } = {}): SettingsSearchResult {
  const pool = SETTINGS_INDEX
    .filter((item) => !(opts.away && item.onlyHere))
    .map((item) => opts.companion && item.id === companionUpdates.id ? companionUpdates : item);
  const trimmed = query.trim();
  const suggestions = QUICK_IDS.map((id) => pool.find((x) => x.id === id)).filter((x): x is SettingEntry => !!x);
  if (!trimmed) {
    return { query: '', state: 'empty', matches: [], suggestions };
  }
  const full = trimmed.toLowerCase();
  const tokens = full.split(/\s+/).filter(Boolean);
  const ranked = pool
    .map((item, idx) => ({ item, idx, score: scoreEntry(item, tokens, full) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .map((x) => x.item);
  return {
    query: trimmed,
    state: ranked.length ? 'results' : 'no-results',
    matches: ranked,
    suggestions,
  };
}

/** Keyboard navigation index helper for ArrowDown, ArrowUp, Home, and End. */
export function nextSearchIndex(current: number, count: number, key: string): number {
  if (count <= 0) return -1;
  if (key === 'ArrowDown') return current < 0 ? 0 : (current + 1) % count;
  if (key === 'ArrowUp') return current <= 0 ? count - 1 : current - 1;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return current;
}

/** Finds a setting container by `data-setting-id`, scrolls to it, and focuses its control without altering its value. */
export function focusSettingInContainer(
  container: Pick<ParentNode, 'querySelector'> | null,
  settingId: string,
  reducedMotion = false,
): { found: boolean; focused: HTMLElement | null; target: HTMLElement | null } {
  if (!container) return { found: false, focused: null, target: null };
  const target = container.querySelector<HTMLElement>(`[data-setting-id="${settingId}"]`);
  if (!target) return { found: false, focused: null, target: null };
  target.scrollIntoView?.({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' });
  const focusable =
    target.querySelector<HTMLElement>('button[aria-pressed="true"]:not(:disabled)') ??
    target.querySelector<HTMLElement>('select:not(:disabled), input:not(:disabled), button:not(:disabled), [tabindex]:not([tabindex="-1"])');
  const el = focusable ?? target;
  if (el === target && target.getAttribute('tabindex') === null) target.setAttribute('tabindex', '-1');
  el.focus?.({ preventScroll: true });
  return { found: true, focused: el, target };
}
