import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { evidence } from '../src/engine/evidence.ts';
import { sha, type Store } from '../src/engine/project.ts';
import { RECOMPUTED } from '../src/shared/plan.ts';
import type { Result } from '../src/shared/types.ts';
import { make, step } from './make.ts';

const read: Result = { check: 'c', by: 'codex', pass: true, reason: 'ok' }, twice: Result = { check: RECOMPUTED, by: 'program', pass: true, reason: 'ok' };
function done(s: Store, id: string, text: string, more: { results?: Result[]; unsupported?: string[]; values?: object[]; why?: string } = {}) {
  const a = s.begin(id); writeFileSync(join(s.attemptDir(a), s.step(id).file), text);
  if (more.values) s.keepFiles(a, { 'results.json': Buffer.from(JSON.stringify({ values: more.values, figures: [] })) });
  s.update(a, { state: 'ready', sha: sha(text), results: more.results ?? [read], ...(more.unsupported ? { unsupported: more.unsupported } : {}) });
  s.approve(id, a.sha!, more.why ?? '');
}
const marks = (s: Store, id: string) => evidence(s, id, s.versions(id).length)!.blocks.map((b) => b.marks.map((m) => [m.kind, m.words, m.says, ...m.chain.map((c) => c.says)]));

test('a number is followed through every step back to the calculation, and one that appears from nowhere is named', () => {
  const dir = mkdtempSync(join(tmpdir(), 'trellis-why-')), notes = join(dir, 'Notes.md'); writeFileSync(notes, 'Parents were asked in 2024. 412 answered, and most said "we sleep better now".');
  const s = make(join(dir, 'P'), [notes]);
  s.change([{ do: 'add', id: 'analysis', set: step({ name: 'Analysis', needs: ['notes'], format: 'run' }) }, { do: 'add', id: 'findings', set: step({ name: 'Findings', needs: ['analysis'] }) }, { do: 'change', id: 'report', set: { needs: ['notes', 'findings'] } }]);
  done(s, 'analysis', 'It rose by 1.8 points.', { results: [twice, read], values: [{ name: 'difference', value: 1.7964, meaning: 'moved minus stayed' }] });
  done(s, 'findings', 'It rose by 1.8 points, or 7.25 days.', { unsupported: ['It rose by 1.8 points, or 7.25 days.'] });
  done(s, 'report', '# Report 9.9\n\nAttendance rose by **1.8** points.\n\nThey said "we sleep better now" [Notes.md], and 412 answered.\n\nThat is 7.25 days and 3.33 weeks.\n\nChildren everywhere are happier.\n\nWe thank the schools.', { unsupported: ['Children everywhere are happier.'] });
  const m = marks(s, 'report');
  assert.deepEqual(m[0], []); // a heading claims nothing
  assert.deepEqual(m[1], [['computed', '1.8', 'Calculated twice in Analysis', 'Findings, version 1', 'Analysis: difference, moved minus stayed']]);
  assert.deepEqual(m[2], [['sourced', 'we sleep better now', 'Word for word in Notes.md', 'Notes.md, which you provided'], ['sourced', '412', 'In Notes.md', 'Notes.md, which you provided']]);
  assert.deepEqual(m[3]!.map((x) => x.slice(0, 3)), [['unverified', '7.25', 'Findings is the first to state it, and none of its files contains it'], ['unverified', '3.33', 'In none of its files. The agent may have worked it out itself']]);
  assert.deepEqual(m[4], [['unverified', 'Children everywhere are happier.', 'Nothing in its files supports this']]); assert.equal(m[5]![0]![0], 'reviewed');
  assert.deepEqual(evidence(s, 'report', 1)!.behind.map((b) => b.says), ['Findings has 1 sentence without a source']);
});

test('what was let through stays visible in everything built on it', () => {
  const s = make(join(mkdtempSync(join(tmpdir(), 'trellis-why-')), 'P')); s.change([{ do: 'add', id: 'letter', set: step({ name: 'Letter', needs: ['report'] }) }]);
  done(s, 'report', 'It rose.', { results: [{ ...read, pass: false, check: 'It is careful' }], why: 'Only a first look' }); done(s, 'letter', 'Dear parents.');
  assert.deepEqual(evidence(s, 'letter', 1)!.behind, [{ step: 'report', says: 'Report was accepted although this did not pass: It is careful. Your reason: Only a first look' }]);
  assert.equal(evidence(s, 'letter', 1)!.reader, undefined); assert.equal(evidence(s, 'question', 1), null);
});

test('a LaTeX paper is read the same way', () => {
  const dir = mkdtempSync(join(tmpdir(), 'trellis-why-')), notes = join(dir, 'Notes.md'); writeFileSync(notes, 'It rose by 1.8 points.');
  const s = make(join(dir, 'P'), [notes], { format: 'tex' });
  done(s, 'report', '% file n = Notes.md\n\\documentclass{article}\n\\begin{document}\n\\section{Result}\nIt rose by \\textbf{1.8} points, and ``rose by 1.8 points\'\'~\\cite{n}.\n\nIt also rose by 44.4\\%.\n\\begin{thebibliography}{9}\\bibitem{n} \\emph{x}\\end{thebibliography}\\end{document}');
  assert.deepEqual(marks(s, 'report').flat().map((x) => x.slice(0, 2)), [['sourced', 'rose by 1.8 points'], ['sourced', '1.8'], ['unverified', '44.4']]);
});

test('a sum written out in the text is repeated by a program', () => {
  const dir = mkdtempSync(join(tmpdir(), 'trellis-why-')), notes = join(dir, 'Notes.md'); writeFileSync(notes, 'From 90.1 to 92.4.'); const s = make(join(dir, 'P'), [notes]);
  done(s, 'report', 'A gain of 92.4 − 90.1 = 2.3 points, not 92.4 - 90.1 = 2.9 points.'); assert.deepEqual(marks(s, 'report')[0]!.filter((m) => /^2/.test(m[1]!)), [['computed', '2.3', 'A program repeated the sum 92.4 - 90.1 = 2.3'], ['unverified', '2.9', 'In none of its files. The agent may have worked it out itself']]);
});
