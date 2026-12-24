import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { colors, contrast, THEMES, USUAL } from '../src/ui/look.ts';
import { previewPreset } from '../src/ui/review.ts';
import { nextSearchIndex, searchSettings } from '../src/ui/settingsSearch.ts';
import type { AgentInfo, Project } from '../src/shared/types.ts';

const settingsSrc = readFileSync(new URL('../src/ui/Settings.tsx', import.meta.url), 'utf8');
const skillsSrc = readFileSync(new URL('../src/ui/Skills.tsx', import.meta.url), 'utf8');
const devicesSrc = readFileSync(new URL('../src/ui/Devices.tsx', import.meta.url), 'utf8');
const lookSrc = readFileSync(new URL('../src/ui/look.ts', import.meta.url), 'utf8');
const cssSrc = readFileSync(new URL('../src/ui/screens.css', import.meta.url), 'utf8');

function extractMediaBlock(css: string, query: string): string {
  const blocks: string[] = [];
  let from = 0;
  while (true) {
    const idx = css.indexOf(query, from);
    if (idx === -1) break;
    let depth = 0, start = -1, end = -1;
    for (let i = idx; i < css.length; i++) {
      if (css[i] === '{') { if (depth === 0) start = i; depth++; }
      else if (css[i] === '}') { depth--; if (depth === 0) { end = i + 1; break; } }
    }
    assert.ok(start >= 0 && end > start, `unclosed media block for "${query}"`);
    blocks.push(css.slice(start, end));
    from = end;
  }
  assert.ok(blocks.length > 0, `expected CSS media query "${query}"`);
  return blocks.join('\n');
}

test('(1) Skills list/detail stacks cleanly at ~720pt narrow width and Large/Larger size while preserving wide two-column layout', () => {
  // Wide layout preserved: two-column grid with sticky detail
  assert.match(cssSrc, /\.skills \{ display: grid; grid-template-columns: minmax\(250px, 370px\) minmax\(0, 1fr\); gap: 32px; align-items: start; \}/);
  assert.match(cssSrc, /\.in \.skills > div:last-child \{ position: sticky; top: 0; max-height: calc\(100vh - 100px\); overflow-y: auto; \}/);

  // dress() exposes data-size on root so Large (1.12x) and Larger (1.25x) can trigger responsive stacking earlier
  assert.match(lookSrc, /dataset,\s*\{[^}]*size:\s*look\.size/);

  // Narrow (~720pt -> 720px Standard, ~643px Large) stacks list and detail cleanly with full readable summaries & detail
  const narrow840 = extractMediaBlock(cssSrc, '@media (max-width: 840px)');
  assert.match(narrow840, /\.in \.skills \{ grid-template-columns: minmax\(0, 1fr\);/);
  assert.match(narrow840, /\.in \.skills > div:first-child \{ max-height: none; overflow-y: visible;/);
  assert.match(narrow840, /\.in \.skills > div:last-child \{ position: static; max-height: none; overflow-y: visible; \}/);
  assert.match(narrow840, /\.skd td \{ overflow-wrap: anywhere; \}/);

  // Large/Larger size stacks Skills up to 960px too
  const large960 = extractMediaBlock(cssSrc, '@media (max-width: 960px)');
  assert.match(large960, /:root:is\(\[data-size=l\], \[data-size=xl\]\) \.in \.skills \{ grid-template-columns: minmax\(0, 1fr\);/);
  assert.match(large960, /:root:is\(\[data-size=l\], \[data-size=xl\]\) \.in \.skills > div:last-child \{ position: static; max-height: none; overflow-y: visible; \}/);

  // Skills markup preserves Library list/detail structure and aria-pressed selection
  assert.match(skillsSrc, /className="skills"/);
  assert.match(skillsSrc, /aria-pressed=\{on\}/);
});

test('(2) Project folders reflows rows at narrow/Large widths and labels active project with non-action "Current project" status', () => {
  // Replaces plain "Open now" with non-interactive status badge "Current project", preserving Open button for other projects
  assert.doesNotMatch(settingsSrc, />Open now</);
  assert.match(settingsSrc, /view\?\.folder === x\.folder \? <span className="cur-proj">Current project<\/span> : <button className="b sm" onClick=\{\(\) => void act\(async \(\) => onGo\(await app\.openAt\(x\.folder\)\)\)\}>Open<\/button>/);

  // Non-action status styling (not a button)
  assert.match(cssSrc, /\.cur-proj \{[^}]*cursor: default;/);

  // Wide layout preserves orderly table with wrapped paths
  assert.match(settingsSrc, /<table className="proj-folders">/);
  assert.match(cssSrc, /\.proj-folders \.pf-path \{ overflow-wrap: anywhere; \}/);

  // Narrow (<=840px, including 720pt) and Large/Larger (<=960px) reflow rows into stacked full-width cards with wrapped actions
  const narrow840 = extractMediaBlock(cssSrc, '@media (max-width: 840px)');
  assert.match(narrow840, /\.proj-folders tr \{ display: flex; flex-direction: column;/);
  assert.match(narrow840, /\.proj-folders \.pf-acts \.row \{ flex-wrap: wrap;/);
  assert.match(narrow840, /\.dfl \{ flex-wrap: wrap; \}/);

  const large960 = extractMediaBlock(cssSrc, '@media (max-width: 960px)');
  assert.match(large960, /:root:is\(\[data-size=l\], \[data-size=xl\]\) \.proj-folders tr \{ display: flex; flex-direction: column;/);

  // <=700px (e.g. 720pt at Large = 643px) excludes .proj-folders from generic block-table override so flex card gap stays intact
  const phone700 = extractMediaBlock(cssSrc, '@media (max-width: 700px)');
  assert.match(phone700, /table:not\(\.data table, \.nums, \.proj-folders\)/);
});

test('(3) Project override matrix uses short "Step" header with selected-project context and preserves App defaults vs Project overrides scope', () => {
  // Short "Step" column header instead of "Step in {projectName}"
  assert.doesNotMatch(settingsSrc, /<th>Step in \{targetProject\.name\}<\/th>/);
  assert.match(settingsSrc, /<table className="models overrides"><thead><tr><th>Step<\/th><th>Does the work<\/th><th>Checks it<\/th><\/tr><\/thead>/);

  // Selected-project context strip directly above the table
  assert.match(settingsSrc, /<div className="override-ctx">\s*<b>\{targetProject\.name\}<\/b>/);
  assert.match(cssSrc, /\.override-ctx \{[^}]*background: var\(--tint\);/);
  assert.match(cssSrc, /\.models\.overrides :is\(th, td\) \{ padding-block: 10px; \}/);

  // Scope distinction preserved between App defaults (new projects/steps) and Project overrides (selected project, next run)
  assert.match(settingsSrc, /<h2>App defaults<\/h2>\s*<p className="g">Applies to new projects and newly added steps\. Does not change existing projects\.<\/p>/);
  assert.match(settingsSrc, /<h2>Project overrides<\/h2>\s*<p className="g">Applies only to the selected project\. Changes take effect on the next run; finished work stays as it is\.<\/p>/);

  // Fixture check: previewPreset still computes exact per-project override diff without mutating the project
  const agents: AgentInfo[] = [
    { provider: 'claude', ok: true, note: '', models: [{ id: 'c-hi', name: 'Claude High', about: 'For complex work', efforts: ['low', 'medium', 'high'], effort: 'high' }, { id: 'c-lo', name: 'Claude Low', about: 'Most efficient', efforts: ['low', 'medium'], effort: 'low' }] },
    { provider: 'codex', ok: true, note: '', models: [{ id: 'x-hi', name: 'Codex High', about: 'For complex work', efforts: ['low', 'medium', 'high'], effort: 'high' }, { id: 'x-lo', name: 'Codex Low', about: 'Most efficient', efforts: ['low', 'medium'], effort: 'low' }] },
  ];
  const project: Project = {
    format: 1,
    id: 'fixture-proj',
    name: 'GPU-Power-Efficiency-Study',
    createdAt: '2026-12-24T00:00:00Z',
    coordinator: { provider: 'claude', model: 'c-hi', name: 'Claude High', effort: 'high' },
    steps: [
      { id: 'q', name: 'Question', file: 'Question.md', kind: 'you', needs: [] },
      { id: 'plan', name: 'Plan', file: 'Plan.md', kind: 'agent', needs: ['q'], worker: { provider: 'codex', model: 'x-hi', name: 'Codex High', effort: 'high' }, checker: { provider: 'claude', model: 'c-hi', name: 'Claude High', effort: 'high' } },
    ],
    versions: {},
    attempts: {},
    events: [],
    removed: [],
    chat: [],
  };
  const before = JSON.stringify(project);
  const diff = previewPreset(project, agents, 'saving');
  assert.ok(diff.rows.length > 0);
  assert.equal(JSON.stringify(project), before, 'previewPreset must not mutate project');
});

test('(4) Appearance theme tiles distinguish selection (non-color checkmark badge + aria-pressed) from keyboard focus ring across all themes', () => {
  // Accessible button semantics & non-color checkmark badge shown only when selected
  assert.match(settingsSrc, /<button type="button" className="tile" aria-pressed=\{on\} onClick=\{onClick\}>/);
  assert.match(settingsSrc, /className="tile-lbl"/);
  assert.match(settingsSrc, /\{on && <span className="tile-mark" aria-hidden="true"><svg /);

  // Distinct CSS rules for selected state vs keyboard focus ring (and both combined)
  assert.match(cssSrc, /\.tile\[aria-pressed=true\] \{[^}]*border-color: var\(--ac\);/);
  assert.match(cssSrc, /\.tile:focus-visible \{[^}]*outline: 2\.5px solid var\(--ink\); outline-offset: 3px;/);
  assert.match(cssSrc, /\.tile\[aria-pressed=true\]:focus-visible \{[^}]*outline: 2\.5px solid var\(--ink\); outline-offset: 3px;/);
  assert.match(cssSrc, /\.tile-mark \{[^}]*background: var\(--ac\); color: var\(--onac\);/);

  // Non-color checkmark icon maintains >= 4.5:1 contrast on accent background across every theme including High contrast
  for (const theme of Object.keys(THEMES)) {
    const { stage } = colors({ ...USUAL, theme });
    assert.ok(contrast(stage.onac, stage.ac) >= 4.5, `${theme}: checkmark contrast on tile-mark`);
    assert.ok(contrast(stage.ink, stage.bg) >= (theme === 'contrast' ? 7 : 4.5), `${theme}: focus ring contrast on stage`);
  }

  // Wide layout keeps 4-column tile grid; narrow (<=840px) & Large (<=960px) reflow to 2 columns
  assert.match(cssSrc, /\.tiles \{ display: grid; grid-template-columns: repeat\(4, minmax\(0, 1fr\)\);/);
  assert.match(extractMediaBlock(cssSrc, '@media (max-width: 840px)'), /\.tiles \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \}/);
  assert.match(extractMediaBlock(cssSrc, '@media (max-width: 960px)'), /:root:is\(\[data-size=l\], \[data-size=xl\]\) \.tiles \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \}/);
});

test('(5) Settings search keeps inline Cmd-K badge, open-popover keyboard hints, and screen-reader description without permanent hint clutter below the input', () => {
  // No permanently visible keyboard hint paragraph below the compact search box
  assert.doesNotMatch(settingsSrc, /className="set-search-keys/);
  assert.doesNotMatch(cssSrc, /\.set-search-keys\s*\{/);

  // Inline Cmd-K shortcut badge + visually hidden aria-describedby instructions preserve discoverability and screen-reader access
  assert.match(settingsSrc, /aria-describedby="settings-search-keys"/);
  assert.match(settingsSrc, /<kbd className="set-kbd" aria-hidden="true">\{K`⌘K`\}<\/kbd>/);
  assert.match(settingsSrc, /<span id="settings-search-keys" className="sr-only">/);
  assert.match(cssSrc, /\.sr-only \{[^}]*clip-path: inset\(50%\);/);

  // Open dropdown keeps role="listbox" clean of non-option footer elements while showing keyboard hints only when open
  assert.match(settingsSrc, /<div id="settings-search-list" className="set-search-opts" role="listbox" aria-label="Matching settings">/);
  assert.match(settingsSrc, /<div className="set-search-foot g" aria-hidden="true">/);
  assert.match(settingsSrc, /<kbd>\{K`↑↓`\}<\/kbd> Move/);
  assert.match(settingsSrc, /<kbd>\{K`Enter`\}<\/kbd> Jump/);
  assert.match(settingsSrc, /<kbd>\{K`Esc`\}<\/kbd> \{query \? 'Clear' : 'Close'\}/);

  // Underlying search and keyboard navigation behavior unchanged
  const res = searchSettings('theme');
  assert.equal(res.state, 'results');
  assert.equal(res.matches[0]!.id, 'look-theme');
  assert.equal(nextSearchIndex(0, res.matches.length, 'ArrowDown'), res.matches.length > 1 ? 1 : 0);
  assert.equal(nextSearchIndex(0, res.matches.length, 'ArrowUp'), res.matches.length - 1);
});

test('(6) Skills header balances intro and Add actions at half-screen width without orphan wrapping', () => {
  assert.match(skillsSrc, /className=\{`sh skills-sh\$\{highlightedId === 'skills-library' \? ' setting-hit' : ''\}`\}/);
  assert.match(cssSrc, /\.skills-sh \{ flex-wrap: wrap; gap: 12px 20px; \}/);
  assert.match(cssSrc, /\.skills-sh > div:first-child \{ flex: 1 1 360px; max-width: 58ch; \}/);
  assert.match(cssSrc, /\.skills-sh > div:first-child p \{ text-wrap: pretty; \}/);
  assert.match(cssSrc, /\.skills-sh > \.row \{ flex: 0 0 auto; flex-wrap: wrap; \}/);
});

test('(7) Devices adds modest spacing between device rows and Tailscale heading while preserving pairing layout and search target', () => {
  assert.match(devicesSrc, /className=\{`tailscale-sec\$\{highlighted \? ' setting-hit' : ''\}`\} data-setting-id="devices-tailscale"/);
  assert.match(cssSrc, /\.tailscale-sec \{ margin-top: 24px; \}/);
  assert.match(cssSrc, /\.tailscale-sec > h2 \{ margin: 0 0 10px; \}/);
  assert.match(cssSrc, /\.pair \.tailscale-sec \{ margin-top: 0; \}/);
});

test('(8) Compact Settings search lives inside the left Settings nav column and expands/clamps popover across standard, Large, narrow, and wide widths', () => {
  // Search sits inside <nav className="setn"> (NOT a grid-spanning row above it)
  const navStart = settingsSrc.indexOf('<nav className="setn" aria-label="Settings">');
  const navEnd = settingsSrc.indexOf('</nav>', navStart);
  assert.ok(navStart >= 0 && navEnd > navStart, 'expected <nav className="setn"> block');
  const navBlock = settingsSrc.slice(navStart, navEnd);
  assert.match(navBlock, /className="set-search"/, 'search box must live inside <nav className="setn">');
  assert.match(navBlock, /placeholder="Search…"/, 'compact field uses concise placeholder');
  assert.match(navBlock, /aria-label="Search settings"/, 'full accessible label preserved');
  assert.match(navBlock, /aria-describedby="settings-search-keys"/);

  // CSS: compact field aligned to left column (no grid-column: 1 / -1), nav buttons scoped to direct children, popover expands safely above content
  assert.doesNotMatch(cssSrc, /\.set-search \{[^}]*grid-column: 1 \/ -1/);
  assert.match(cssSrc, /\.setn \{[^}]*z-index: 15;/);
  assert.match(cssSrc, /\.setn > button \{/, 'nav button styles must target direct children so search buttons are unaffected');
  assert.match(cssSrc, /\.set-search \{ position: relative; width: 100%;/);
  assert.match(cssSrc, /\.set-search-drop \{[^}]*inset-inline-start: 0;[^}]*width: min\(440px, calc\(100vw - 52px\)\); max-width: calc\(100vw - 32px\);/);

  // Narrow (<=880px, covering 720pt Standard=720px and 720pt Large=643px) reflows search inside .setn and clamps popover to viewport
  const narrow880 = extractMediaBlock(cssSrc, '@media (max-width: 880px)');
  assert.match(narrow880, /\.setn \.set-search \{ flex: 1 0 100%; max-width: 100%;/);
  assert.match(narrow880, /\.setn \.set-search-drop \{ width: 100%; max-width: 100%; \}/);

  // Medium/Large wide (<=1180px, e.g. 1200pt at Large=1071px) keeps comfortable left column width for compact search
  const med1180 = extractMediaBlock(cssSrc, '@media (max-width: 1180px)');
  assert.match(med1180, /\.setg \{ grid-template-columns: 172px minmax\(0, 1fr\);/);
});
