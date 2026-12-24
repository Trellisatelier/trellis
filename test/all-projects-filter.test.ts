import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { filterProjectsByName } from '../src/ui/review.ts';
import type { Card } from '../src/shared/types.ts';

const allSrc = readFileSync(new URL('../src/ui/All.tsx', import.meta.url), 'utf8');
const cssSrc = readFileSync(new URL('../src/ui/screens.css', import.meta.url), 'utf8');

const card = (name: string, folder: string): Card => ({ name, folder, note: '', view: null });

test('filterProjectsByName filters case-insensitively by project name only, supports multi-word queries, and never mutates input', () => {
  const sample: Card[] = [
    card('GPU-Power-Efficiency-Study', '/Users/test/Projects/GPU-Power-Efficiency-Study'),
    card('Cluster-DVFS-Sample', '/Users/test/Projects/Cluster-DVFS-Sample'),
    card('Climate Model Benchmark', '/Users/test/Projects/alpha-secret-folder'),
  ];
  const snapshot = JSON.stringify(sample);

  // Empty / whitespace returns all projects in original order
  assert.deepEqual(filterProjectsByName(sample, '').map((c) => c.name), sample.map((c) => c.name));
  assert.deepEqual(filterProjectsByName(sample, '   ').map((c) => c.name), sample.map((c) => c.name));

  // Case-insensitive substring match
  assert.deepEqual(filterProjectsByName(sample, 'dvfs').map((c) => c.name), ['Cluster-DVFS-Sample']);
  assert.deepEqual(filterProjectsByName(sample, 'EFFICIENCY').map((c) => c.name), ['GPU-Power-Efficiency-Study']);

  // Multi-token match (all tokens must match project name)
  assert.deepEqual(filterProjectsByName(sample, 'gpu power').map((c) => c.name), ['GPU-Power-Efficiency-Study']);
  assert.deepEqual(filterProjectsByName(sample, 'climate bench').map((c) => c.name), ['Climate Model Benchmark']);
  assert.deepEqual(filterProjectsByName(sample, 'climate dvfs'), []);

  // Matches project name only, not unrelated folder path segments
  assert.deepEqual(filterProjectsByName(sample, 'alpha-secret'), []);

  // No matches returns empty array cleanly
  assert.deepEqual(filterProjectsByName(sample, 'nonexistent-project-xyz'), []);

  // Input array is never mutated
  assert.equal(JSON.stringify(sample), snapshot);
});

test('All.tsx wires accessible filter input, keyboard shortcuts, Escape clear, empty state, and aligned Loom/overflow menus', () => {
  // Accessible search input reusing Trellis search box styling
  assert.match(allSrc, /className="every-search"/);
  assert.match(allSrc, /className="set-search-box"/);
  assert.match(allSrc, /type="search"/);
  assert.match(allSrc, /aria-label="Filter projects by name"/);
  assert.match(allSrc, /placeholder="Filter projects…"/);
  assert.match(allSrc, /aria-label="Clear project filter"/);

  // Keyboard shortcuts (`/` and Cmd/Ctrl+K) + Escape clears active filter cleanly
  assert.match(allSrc, /e\.key\.toLowerCase\(\) === 'k'/);
  assert.match(allSrc, /if \(query\) \{ e\.preventDefault\(\); setQuery\(''\); \}/);

  // Status count and clean no-match empty state with Clear search button
  assert.match(allSrc, /Showing \{visibleCards\.length\} of \{all\.length\}/);
  assert.match(allSrc, /No projects match “\{trimmed\}”\./);
  assert.match(allSrc, />Clear search<\/button>/);

  // Filtered rows, miniature Loom, and per-row overflow (`⋯`) buttons all render from the same filtered visible list
  assert.match(allSrc, /visibleSummaries\.map\(\(\{ c, sum \}\) =>/);
  assert.match(allSrc, /visibleCards\.length > 0 && <Loom all=\{visibleAfter\} before=\{visibleCards\} \/>/);
  assert.match(allSrc, /visibleCards\.map\(\(c, i\) => <button key=\{c\.folder\} type="button" className="ib bin"/);

  // Project-wide counts & coordinator footer remain intact based on `all`
  assert.match(allSrc, /const summaries = all\.map\(\(c\) => \(\{ c, sum: projectRowSummary\(c\) \}\)\);/);
});

test('All projects search box reflows responsively at narrow and Large/Larger widths', () => {
  assert.match(cssSrc, /\.every-tools \{ display: flex; flex-wrap: wrap;/);
  assert.match(cssSrc, /\.every-search \{ display: flex; align-items: center;/);
  assert.match(cssSrc, /\.every-empty \{[^}]*display: grid;/);
  assert.match(cssSrc, /@media \(max-width: 840px\)[\s\S]*?\.every-tools \{ justify-content: flex-start; flex-basis: 100%; \}/);
  assert.match(cssSrc, /@media \(max-width: 960px\)[\s\S]*?:root:is\(\[data-size=l\], \[data-size=xl\]\) \.every-tools \{ justify-content: flex-start; flex-basis: 100%; \}/);
});
