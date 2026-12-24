import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkNumbers } from '../src/engine/checks.ts';
import { evidence, flagCounts } from '../src/engine/evidence.ts';
import { sha, type Store } from '../src/engine/project.ts';
import { writeChoice } from '../src/shared/choice.ts';
import { RECOMPUTED } from '../src/shared/plan.ts';
import type { Result } from '../src/shared/types.ts';
import { make, step } from './make.ts';

const read: Result = { check: 'c', by: 'codex', pass: true, reason: 'ok' }, twice: Result = { check: RECOMPUTED, by: 'program', pass: true, reason: 'ok' };
function done(s: Store, id: string, text: string, more: { results?: Result[]; unsupported?: string[]; values?: object[]; why?: string; keep?: string[] } = {}) {
  const a = s.begin(id); writeFileSync(join(s.attemptDir(a), s.step(id).file), text);
  if (more.values) s.keepFiles(a, { 'results.json': Buffer.from(JSON.stringify({ values: more.values, figures: [] })) });
  s.update(a, { state: 'ready', sha: sha(text), results: more.results ?? [read], ...(more.unsupported ? { unsupported: more.unsupported } : {}) });
  s.approve(id, a.sha!, more.why ?? '', more.keep);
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

test('model and software version identifiers are not flagged as unverified numbers, while real unsourced claims still are', () => {
  const dir = mkdtempSync(join(tmpdir(), 'trellis-why-')), notes = join(dir, 'Notes.md');
  writeFileSync(notes, 'We study LLM inference power efficiency.');
  const s = make(join(dir, 'P'), [notes]);
  s.change([{
    do: 'add',
    id: 'research-ideas',
    set: step({
      name: 'Research ideas',
      format: 'ideas',
      checks: [],
      needs: ['notes'],
      worker: { provider: 'codex', model: 'gpt-6.3-astra', name: 'Codex GPT-6.3-Astra', effort: 'high' },
      checker: { provider: 'claude', model: 'claude-opus-5-6', name: 'Claude Opus 5.6', effort: 'high' },
      third: { provider: 'gemini', model: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', effort: 'high' },
    }),
  }]);
  const ideasId = s.project.steps.find((x) => x.name === 'Research ideas')!.id;

  // 1. Brainstorm step citing Codex GPT-6.3-Astra, Claude Opus 5.6, and software versions has zero false-positive number flags.
  const cleanIdeas = writeChoice({
    question: 'Which inference power strategy should we study?',
    finding: 'Three models proposed distinct directions using Python 3.12, PyTorch 2.5, CUDA 12.4, and vLLM 0.8.',
    options: [
      {
        name: 'Deadline-aware tool-return batching',
        what: 'Codex GPT-6.3-Astra and Codex GPT-6.2-Sol compare batching policies on Llama-3.1-70B and Qwen-2.5 with Ubuntu 24.04.',
        by: 'Codex GPT-6.3-Astra',
        good: 'Works with Gemini 2.5 Pro and GPT-4.5 evaluation harnesses.',
        risk: 'Requires tuning across PCIe 5.0 and NVLink 4.0 setups.',
      },
      {
        name: 'Idle GPU clock gating',
        what: 'Claude Opus 5.6 suggests lowering clocks between tool calls on macOS 15.3 and Linux 6.8.',
        by: 'Claude Opus 5.6',
        good: 'Simple to implement in PyTorch 2.5.',
        risk: 'Clock transition latency may matter.',
      },
    ],
    views: [
      { who: 'Codex GPT-6.3-Astra', pick: 'A', why: 'Strongest experimental leverage.' },
      { who: 'Claude Opus 5.6', pick: 'A', why: 'Cleanest ablation design.' },
    ],
  });
  done(s, ideasId, cleanIdeas, { keep: ['A'] });
  const cleanEv = evidence(s, ideasId, 1)!;
  assert.deepEqual(flagCounts(cleanEv), { sentences: 0, numbers: 0, quotes: 0, total: 0 });
  assert.equal(cleanEv.blocks.flatMap((b) => b.marks).filter((m) => m.kind === 'unverified').length, 0);

  // 2. Genuine unsourced numerical claims are still caught, even when they reuse the same digits as a model identifier.
  done(s, 'report', [
    'Codex GPT-6.3-Astra reduced p99 latency by 6.3 ms on Llama-3.1-70B.',
    '',
    'Claude Opus 5.6 lowered GPU power by 5.6% with sub-2.5ms overhead and a drop of -3.25 points.',
    '',
    'Python 3.12 gave a 3.12x speedup across 999 requests weighing 5.3kg.',
  ].join('\n'));
  const reportEv = evidence(s, 'report', 1)!;
  const unverifiedNums = reportEv.blocks.flatMap((b) => b.marks).filter((m) => m.kind === 'unverified').map((m) => m.words);
  assert.deepEqual(unverifiedNums, ['6.3', '5.6', '2.5', '3.25', '3.12', '999', '5.3']);
  assert.equal(flagCounts(reportEv).numbers, 7);

  // 3. checkNumbers agrees: model/version identifiers pass, genuine unsourced numbers fail.
  const src = [{ file: 'Notes.md', text: 'We study LLM inference power efficiency.' }];
  assert.ok(checkNumbers('Codex GPT-6.3-Astra, Codex GPT-6.1 Terra, Claude Opus 5.6, GPT-4.5, Llama-3.1-70B, Python 3.12, PyTorch 2.5, CUDA 12.4, and vLLM 0.8.', src).pass);
  assert.ok(!checkNumbers('Codex GPT-6.3-Astra reduced latency by 6.3 ms.', src).pass);
  assert.ok(!checkNumbers('Codex GPT-6.1 Terra reduced latency by 6.1 ms.', src).pass);
  assert.ok(!checkNumbers('Claude Opus 5.6 cut energy by 5.6%.', src).pass);
  assert.ok(!checkNumbers('Overhead stayed sub-2.5ms across 999 prompts.', src).pass);
});

test('percentile labels (p95, p99, p99.9) and Codex GPT-6.1 Terra / Claude Opus 5.6 are not flagged, while measured claims still are', () => {
  const dir = mkdtempSync(join(tmpdir(), 'trellis-pct-')), notes = join(dir, 'Notes.md');
  writeFileSync(notes, 'Baseline energy was 142.5 J.');
  const s = make(join(dir, 'P'), [notes]);
  done(s, 'report', [
    'Codex GPT-6.1 Terra and Claude Opus 5.6 report p50, p95, p99, p99.9, P95, p-95, and the 95th percentile with a 95% confidence interval.',
    '',
    'The p95 latency was 18.4 ms, and p95 latency dropped 95% relative to baseline.',
  ].join('\n'));
  const ev = evidence(s, 'report', 1)!;
  assert.deepEqual(ev.blocks[0]!.marks.filter((m) => m.kind === 'unverified'), []);
  assert.deepEqual(ev.blocks[1]!.marks.filter((m) => m.kind === 'unverified').map((m) => m.words), ['18.4', '95']);
  assert.equal(flagCounts(ev).numbers, 2);

  const src = [{ file: 'Notes.md', text: 'Baseline energy was 142.5 J.' }];
  assert.ok(checkNumbers('We report p95, p99, p99.9, and the 95th percentile with a 95% CI; baseline is 142.5 J.', src).pass);
  assert.ok(!checkNumbers('The p95 latency was 18.4 ms.', src).pass);
  assert.ok(!checkNumbers('The p95 latency dropped 95%.', src).pass);
});

test('Slides and Paper Evidence render clean text and Markdown tables while preserving source/flag alignment and Contents headings', () => {
  const dir = mkdtempSync(join(tmpdir(), 'trellis-tex-ev-')), notes = join(dir, 'Notes.md');
  writeFileSync(notes, 'Baseline used 142.5 J and DVFS used 118.2 J. Researchers noted "clock scaling saves energy".');
  const s = make(join(dir, 'P'), [notes], { name: 'Paper', format: 'tex' });
  s.change([{ do: 'add', id: 'slides', set: step({ name: 'Slides', format: 'deck', needs: ['notes'] }) }]);

  // 1. Slides with raw Beamer formatting commands
  const slidesTex = [
    '% file n = Notes.md',
    '\\documentclass{beamer}',
    '\\begin{document}',
    '\\begin{frame}{Key Results}',
    '\\Large\\bfseries Summary\\par',
    '\\vspace{1.5em}',
    '\\begin{itemize}',
    '\\setlength\\itemsep{0.7em}',
    '\\item Baseline used 142.5 J while DVFS used 118.2 J.\\addlinespace',
    '\\item \\textcolor{blue}{Unverified drop} of 27.9\\% in p95 power, and ``clock scaling saves energy\'\'~\\cite{n}.',
    '\\end{itemize}',
    '\\end{frame}',
    '\\end{document}',
  ].join('\n');
  done(s, 'slides', slidesTex);
  const slidesEv = evidence(s, 'slides', 1)!;
  const slidesRendered = slidesEv.blocks.map((b) => b.text).join('\n\n');
  assert.match(slidesRendered, /### Key Results/);
  assert.match(slidesRendered, /Summary/);
  assert.match(slidesRendered, /Baseline used 142\.5 J/);
  assert.doesNotMatch(slidesRendered, /\\(?:Large|par|vspace|bfseries|setlength|itemsep|addlinespace|textcolor)\b/);
  const slidesMarks = slidesEv.blocks.flatMap((b) => b.marks).map((m) => [m.kind, m.words]);
  assert.deepEqual(slidesMarks, [['sourced', 'clock scaling saves energy'], ['sourced', '142.5'], ['sourced', '118.2'], ['unverified', '27.9']]);

  // 2. Paper with section heading (for Contents navigation) and booktabs/multicolumn/cmidrule table
  const paperTex = [
    '% file n = Notes.md',
    '\\documentclass{article}',
    '\\begin{document}',
    '\\section{What was found}',
    '\\begin{table}[t]',
    '\\centering',
    '\\caption{DVFS summary}',
    '\\small',
    '\\setlength{\\tabcolsep}{4pt}',
    '\\begin{tabular}{lrrr}',
    '\\toprule',
    '\\multicolumn{2}{c}{Configuration} & \\multicolumn{2}{c}{Results} \\\\',
    '\\cmidrule(lr){1-2}\\cmidrule(lr){3-4}',
    'Mode & Freq (MHz) & Energy (J) & p95 (ms) \\\\',
    '\\midrule',
    'Baseline & 1800 & 142.5 & 18.4 \\\\',
    'DVFS & 1200 & 118.2 & 19.1 \\\\',
    '\\bottomrule',
    '\\end{tabular}',
    '\\end{table}',
    '\\end{document}',
  ].join('\n');
  done(s, 'paper', paperTex);
  const paperEv = evidence(s, 'paper', 1)!;
  assert.equal(paperEv.blocks[0]!.text, '### What was found', 'Contents heading stays an exact heading block');
  const tableText = paperEv.blocks.slice(1).map((b) => b.text).join('\n');
  assert.match(tableText, /\| Configuration \|\s*\| Results \|\s*\|/);
  assert.match(tableText, /\| --- \| --- \| --- \| --- \|/);
  assert.match(tableText, /\| Baseline \| 1800 \| 142\.5 \| 18\.4 \|/);
  assert.match(tableText, /\| DVFS \| 1200 \| 118\.2 \| 19\.1 \|/);
  assert.doesNotMatch(tableText, /\\(?:small|setlength|tabcolsep|multicolumn|cmidrule|toprule|midrule|bottomrule)\b/);
  assert.ok(!tableText.includes(' & '), 'Raw LaTeX & column separators must be converted to Markdown table pipes');
  const paperMarks = paperEv.blocks.flatMap((b) => b.marks).map((m) => [m.kind, m.words]);
  assert.ok(paperMarks.some(([k, w]) => k === 'sourced' && w === '142.5'));
  assert.ok(paperMarks.some(([k, w]) => k === 'sourced' && w === '118.2'));
  assert.ok(paperMarks.some(([k, w]) => k === 'unverified' && w === '18.4'));
  assert.ok(paperMarks.some(([k, w]) => k === 'unverified' && w === '19.1'));
  assert.ok(!paperMarks.some(([, w]) => w === '95'), 'p95 header cell must not be flagged as 95');

  // 3. Paper prose with \ref and \frac renders cleanly without fabricating numbers or altering source
  const mathRefTex = [
    '\\documentclass{article}',
    '\\begin{document}',
    '\\section{How it was studied}',
    'Savings are $\\frac{142.5 - 118.2}{142.5}$ as shown in Table~\\ref{tab:rows} and Figure~\\ref{fig:energy}.',
    '\\end{document}',
  ].join('\n');
  done(s, 'paper', mathRefTex);
  const mathEv = evidence(s, 'paper', 2)!;
  const body = mathEv.blocks.map((b) => b.text).join('\n');
  assert.doesNotMatch(body, /\\(?:ref|frac)\b/);
  assert.match(body, /\(142\.5 - 118\.2\) \/ 142\.5/);
  assert.match(body, /Table \[tab:rows\] and Figure \[fig:energy\]/);
  assert.doesNotMatch(body, /Table 1|Figure 1/);
  const mathMarks = mathEv.blocks.flatMap((b) => b.marks).map((m) => [m.kind, m.words]);
  assert.ok(mathMarks.some(([k, w]) => k === 'sourced' && w === '142.5'));
  assert.ok(mathMarks.some(([k, w]) => k === 'sourced' && w === '118.2'));
});
