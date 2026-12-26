import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CHOICES, chosen, USUAL } from '../src/ui/look.ts';
import {
  CATEGORY_LABELS,
  focusSettingInContainer,
  nextSearchIndex,
  searchSettings,
  SETTINGS_INDEX,
  type SettingsCategory,
} from '../src/ui/settingsSearch.ts';

function withMockStorage<T>(initial: Record<string, string>, fn: (store: Map<string, string>) => T): T {
  const store = new Map<string, string>(Object.entries(initial));
  const prev = (globalThis as { localStorage?: unknown }).localStorage;
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); },
  };
  try {
    return fn(store);
  } finally {
    if (prev === undefined) delete (globalThis as { localStorage?: unknown }).localStorage;
    else (globalThis as { localStorage?: unknown }).localStorage = prev;
  }
}

test('Companion updates are searchable on iOS without changing desktop or browser results', () => {
  for (const query of ['TestFlight', 'companion version', 'iOS update', 'automatic updates', 'beta build']) {
    const result = searchSettings(query, { away: true, companion: true });
    assert.equal(result.matches[0]?.id, 'updates-app', query);
    assert.match(result.matches[0]!.description, /TestFlight/);
  }
  assert.equal(searchSettings('TestFlight', { away: true }).state, 'no-results');
  assert.equal(searchSettings('TestFlight').state, 'no-results');
  assert.equal(searchSettings('Homebrew').matches[0]?.id, 'updates-app');
});

test('Settings search matches named settings across all categories with accurate category labels', () => {
  const cases: Array<{ query: string; topId: string; category: SettingsCategory }> = [
    { query: 'theme', topId: 'look-theme', category: 'look' },
    { query: 'high contrast', topId: 'look-theme', category: 'look' },
    { query: 'motion', topId: 'look-motion', category: 'look' },
    { query: 'language', topId: 'look-language', category: 'look' },
    { query: 'reading font', topId: 'look-font-reading', category: 'look' },
    { query: 'app defaults', topId: 'agents-defaults', category: 'agents' },
    { query: 'project overrides', topId: 'agents-overrides', category: 'agents' },
    { query: 'skills', topId: 'skills-library', category: 'skills' },
    { query: 'default project folder', topId: 'folders-home', category: 'folders' },
    { query: 'tailscale', topId: 'devices-tailscale', category: 'devices' },
    { query: 'updates', topId: 'updates-app', category: 'updates' },
  ];

  for (const c of cases) {
    const res = searchSettings(c.query);
    assert.equal(res.state, 'results', `expected results for "${c.query}"`);
    assert.ok(res.matches.length > 0, `expected non-empty matches for "${c.query}"`);
    assert.equal(res.matches[0]!.id, c.topId, `expected top match "${c.topId}" for "${c.query}", got "${res.matches[0]!.id}"`);
    assert.equal(res.matches[0]!.category, c.category);
    assert.equal(res.matches[0]!.categoryLabel, CATEGORY_LABELS[c.category]);
  }

  // Multi-word and keyword queries
  const preset = searchSettings('bulk preset');
  assert.equal(preset.state, 'results');
  assert.ok(preset.matches.some((m) => m.id === 'agents-overrides'));

  const colorblind = searchSettings('color blind');
  assert.equal(colorblind.state, 'results');
  assert.equal(colorblind.matches[0]!.id, 'look-colors');

  // Remote/away mode hides host-only Devices settings
  const awayTailscale = searchSettings('tailscale', { away: true });
  assert.equal(awayTailscale.state, 'no-results');
  assert.equal(awayTailscale.matches.length, 0);
});

test('Settings search provides useful empty and no-results states', () => {
  const empty = searchSettings('   ');
  assert.equal(empty.state, 'empty');
  assert.equal(empty.query, '');
  assert.equal(empty.matches.length, 0);
  assert.ok(empty.suggestions.length >= 4, 'empty state should provide quick-jump suggestions');
  for (const s of empty.suggestions) {
    assert.equal(s.categoryLabel, CATEGORY_LABELS[s.category]);
    assert.ok(s.label.length > 0 && s.description.length > 0);
  }

  const none = searchSettings('zzzz-nonexistent-setting-xyz');
  assert.equal(none.state, 'no-results');
  assert.equal(none.query, 'zzzz-nonexistent-setting-xyz');
  assert.equal(none.matches.length, 0);
  assert.ok(none.suggestions.length > 0);
});

test('Settings search keyboard navigation supports ArrowDown, ArrowUp, Home, End, and empty lists', () => {
  assert.equal(nextSearchIndex(-1, 5, 'ArrowDown'), 0);
  assert.equal(nextSearchIndex(0, 5, 'ArrowDown'), 1);
  assert.equal(nextSearchIndex(4, 5, 'ArrowDown'), 0); // wrap forward
  assert.equal(nextSearchIndex(0, 5, 'ArrowUp'), 4);   // wrap backward
  assert.equal(nextSearchIndex(-1, 5, 'ArrowUp'), 4);
  assert.equal(nextSearchIndex(3, 5, 'Home'), 0);
  assert.equal(nextSearchIndex(1, 5, 'End'), 4);
  assert.equal(nextSearchIndex(2, 5, 'Tab'), 2);       // unrelated keys unchanged
  assert.equal(nextSearchIndex(0, 0, 'ArrowDown'), -1);
});

test('Every searchable setting ID maps to a real data-setting-id target in Settings UI components', () => {
  const settingsSrc = readFileSync(new URL('../src/ui/Settings.tsx', import.meta.url), 'utf8');
  const skillsSrc = readFileSync(new URL('../src/ui/Skills.tsx', import.meta.url), 'utf8');
  const devicesSrc = readFileSync(new URL('../src/ui/Devices.tsx', import.meta.url), 'utf8');
  const updatesSrc = readFileSync(new URL('../src/ui/Updates.tsx', import.meta.url), 'utf8');
  const combined = `${settingsSrc}\n${skillsSrc}\n${devicesSrc}\n${updatesSrc}`;

  const dynamicLookIds = new Set(Object.keys(CHOICES).map((k) => `look-${k}`));
  for (const entry of SETTINGS_INDEX) {
    if (dynamicLookIds.has(entry.id)) {
      assert.match(settingsSrc, /const sid = `look-\$\{k\}`/, 'dynamic Appearance CHOICES rows should bind look-${k}');
    } else {
      assert.ok(
        combined.includes(`data-setting-id="${entry.id}"`) || combined.includes(`settingId="${entry.id}"`),
        `missing data-setting-id target for searchable setting "${entry.id}"`,
      );
    }
  }
});

test('focusSettingInContainer scrolls, focuses, honors reduced motion, and never mutates setting values', () => {
  type FakeEl = {
    tag: string;
    scrolledWith: unknown;
    focusedWith: unknown;
    clicked: boolean;
    changed: boolean;
    attrs: Map<string, string>;
    children?: Record<string, FakeEl | null>;
    scrollIntoView: (opts: unknown) => void;
    focus: (opts?: unknown) => void;
    click: () => void;
    getAttribute: (k: string) => string | null;
    setAttribute: (k: string, v: string) => void;
    querySelector: (sel: string) => FakeEl | null;
  };

  const makeEl = (tag: string, children: Record<string, FakeEl | null> = {}): FakeEl => {
    const el: FakeEl = {
      tag,
      scrolledWith: null,
      focusedWith: null,
      clicked: false,
      changed: false,
      attrs: new Map(),
      children,
      scrollIntoView(opts) { el.scrolledWith = opts; },
      focus(opts) { el.focusedWith = opts ?? true; },
      click() { el.clicked = true; },
      getAttribute(k) { return el.attrs.get(k) ?? null; },
      setAttribute(k, v) { el.attrs.set(k, v); },
      querySelector(sel) { return el.children?.[sel] ?? null; },
    };
    return el;
  };

  withMockStorage({ 'trellis.look': JSON.stringify({ ...USUAL, theme: 'pine', size: 'large', motion: 'calm' }) }, (store) => {
    const beforeLook = chosen();
    const beforeRaw = store.get('trellis.look');

    // Run several searches and keyboard navigations first
    const r1 = searchSettings('motion');
    assert.equal(r1.matches[0]!.id, 'look-motion');
    nextSearchIndex(0, r1.matches.length, 'ArrowDown');

    // 1. Target with active aria-pressed button (e.g., Motion segmented control) under reduced motion
    const activeBtn = makeEl('button');
    const motionTarget = makeEl('div', {
      'button[aria-pressed="true"]:not(:disabled)': activeBtn,
    });
    const container = {
      querySelector: (sel: string) => (sel === '[data-setting-id="look-motion"]' ? motionTarget : null),
    };
    const res1 = focusSettingInContainer(container as unknown as ParentNode, 'look-motion', true);
    assert.equal(res1.found, true);
    assert.equal(res1.focused, activeBtn as unknown as HTMLElement);
    assert.deepEqual(motionTarget.scrolledWith, { behavior: 'auto', block: 'center' });
    assert.deepEqual(activeBtn.focusedWith, { preventScroll: true });
    assert.equal(activeBtn.clicked, false, 'focusing a setting must never click it');

    // 2. Target with <select> under normal motion
    const selectEl = makeEl('select');
    const langTarget = makeEl('div', {
      'button[aria-pressed="true"]:not(:disabled)': null,
      'select:not(:disabled), input:not(:disabled), button:not(:disabled), [tabindex]:not([tabindex="-1"])': selectEl,
    });
    const container2 = {
      querySelector: (sel: string) => (sel === '[data-setting-id="look-language"]' ? langTarget : null),
    };
    const res2 = focusSettingInContainer(container2 as unknown as ParentNode, 'look-language', false);
    assert.equal(res2.found, true);
    assert.equal(res2.focused, selectEl as unknown as HTMLElement);
    assert.deepEqual(langTarget.scrolledWith, { behavior: 'smooth', block: 'center' });
    assert.deepEqual(selectEl.focusedWith, { preventScroll: true });

    // 3. Read-only informational setting falls back to focusing the container with tabindex="-1"
    const infoTarget = makeEl('div', {});
    const container3 = {
      querySelector: (sel: string) => (sel === '[data-setting-id="folders-how"]' ? infoTarget : null),
    };
    const res3 = focusSettingInContainer(container3 as unknown as ParentNode, 'folders-how', false);
    assert.equal(res3.found, true);
    assert.equal(res3.focused, infoTarget as unknown as HTMLElement);
    assert.equal(infoTarget.getAttribute('tabindex'), '-1');
    assert.deepEqual(infoTarget.focusedWith, { preventScroll: true });

    // 4. Missing target fails gracefully
    const res4 = focusSettingInContainer(container3 as unknown as ParentNode, 'does-not-exist', false);
    assert.equal(res4.found, false);
    assert.equal(res4.focused, null);

    // Preferences remain completely unchanged
    assert.deepEqual(chosen(), beforeLook);
    assert.equal(store.get('trellis.look'), beforeRaw);
  });
});

test('Settings.tsx and screens.css wire combobox accessibility, Escape/Enter handling, and visible highlight styling', () => {
  const settingsSrc = readFileSync(new URL('../src/ui/Settings.tsx', import.meta.url), 'utf8');
  const cssSrc = readFileSync(new URL('../src/ui/screens.css', import.meta.url), 'utf8');

  assert.match(settingsSrc, /role="combobox"/);
  assert.match(settingsSrc, /aria-label="Search settings"/);
  assert.match(settingsSrc, /aria-controls="settings-search-list"/);
  assert.match(settingsSrc, /aria-activedescendant=/);
  assert.match(settingsSrc, /role="listbox"/);
  assert.match(settingsSrc, /role="option"/);
  assert.match(settingsSrc, /e\.key === 'Escape'/);
  assert.match(settingsSrc, /e\.stopPropagation\(\)/);
  assert.match(settingsSrc, /e\.key === 'Enter'/);
  assert.match(settingsSrc, /No settings match/);
  assert.match(settingsSrc, /Clear search/);
  assert.match(settingsSrc, /setting-hit/);

  assert.match(cssSrc, /\.set-search\s*\{/);
  assert.match(cssSrc, /\.setting-hit\s*\{/);
  assert.match(cssSrc, /\.set-opt-cat\s*\{/);
});
