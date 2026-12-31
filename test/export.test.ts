import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { buildZip, collectExportBundle, exportStepZip, texDependencies } from '../src/engine/export.ts';
import { Store } from '../src/engine/project.ts';
import { deckToHtml, formatSlideDeck, type SlideDeck } from '../src/shared/slides.ts';
import type { Choice } from '../src/shared/types.ts';

const CLAUDE: Choice = { provider: 'claude', model: 'claude-test', name: 'Claude Test', effort: 'medium' };
const CODEX: Choice = { provider: 'codex', model: 'codex-test', name: 'Codex Test', effort: 'medium' };
const root = mkdtempSync(join(tmpdir(), 'trellis-export-'));
const fresh = (name: string) => { const d = join(root, name); mkdirSync(d, { recursive: true }); return d; };
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

after(() => rmSync(root, { recursive: true, force: true }));

describe('User-directed ZIP export for Paper and Slides', () => {
  test('texDependencies extracts includegraphics, bibliography, and input references without comments', () => {
    const tex = `
% \\includegraphics{commented_out.png}
\\includegraphics[width=0.8\\linewidth]{figures/power_chart.png}
\\includegraphics{latency_plot}
\\bibliography{refs,extra_refs}
\\input{sections/appendix}
`;
    const deps = texDependencies(tex);
    assert.deepEqual(deps.sort(), ['extra_refs.bib', 'figures/power_chart.png', 'latency_plot', 'refs.bib', 'sections/appendix.tex']);
  });

  test('exports LaTeX Paper ZIP with original .tex, .pdf, figures, companion .bib, manifest, and reports missing deps honestly', () => {
    const dir = fresh('paper');
    const store = Store.create({ folder: join(dir, 'P'), name: 'Paper-Proj', question: 'Q', files: [], coordinator: CLAUDE });
    const qId = store.project.steps[0]!.id;
    store.change([{ do: 'add', id: 'paper', set: { name: 'Paper', goal: 'Write paper', needs: [qId], checks: [], worker: CLAUDE, checker: CODEX, minutes: 10, tries: 2, auto: false, format: 'tex' } }]);
    const paperId = store.project.steps.find((s) => s.name === 'Paper')!.id;

    const tex = `\\documentclass{article}\n\\begin{document}\n\\includegraphics{figures/chart.png}\n\\includegraphics{figures/missing_plot.png}\n\\bibliography{refs}\n\\end{document}\n`;
    const a = store.begin(paperId);
    const s = store.step(paperId);
    writeFileSync(join(store.attemptDir(a), s.file), tex);
    store.keepPdf(a, Buffer.from('%PDF-1.4 fake-pdf-bytes'));
    store.keepFiles(a, { 'figures/chart.png': Buffer.from('PNG-BYTES') });
    const textSha = sha256(tex);
    store.update(a, { state: 'ready', sha: textSha, results: [{ check: 'PDF', by: 'program', pass: true, reason: 'ok' }] });
    store.approve(paperId, textSha);

    // Place a companion refs.bib next to Paper.tex in documents/
    const bibPath = join(store.at(s), '..', 'refs.bib');
    writeFileSync(bibPath, '@article{k2026, title={DVFS}}\n');
    const beforeProjectJson = readFileSync(join(store.folder, '.trellis', 'project.json'), 'utf8');

    const zipPath = join(dir, 'Paper-v1-files.zip');
    const summary = exportStepZip(store, paperId, 1, zipPath);
    assert.ok(existsSync(zipPath));
    assert.ok(summary.included.includes('Paper.tex'));
    assert.ok(summary.included.includes('Paper.pdf'));
    assert.ok(summary.included.includes('figures/chart.png'));
    assert.ok(summary.included.includes('refs.bib'));
    assert.ok(summary.included.includes('EXPORT_MANIFEST.txt'));
    assert.ok(summary.missing.some((m) => m.includes('figures/missing_plot.png')), 'Missing figure must be reported honestly');
    assert.equal(summary.unsupported.length, 0);

    // Verify ZIP integrity with macOS unzip -t and inspect contents
    const verifyOut = execFileSync('unzip', ['-t', zipPath], { encoding: 'utf8' });
    assert.match(verifyOut, /No errors detected/);
    const listOut = execFileSync('unzip', ['-l', zipPath], { encoding: 'utf8' });
    assert.match(listOut, /Paper\.tex/);
    assert.match(listOut, /Paper\.pdf/);
    assert.match(listOut, /figures\/chart\.png/);
    assert.match(listOut, /refs\.bib/);
    assert.match(listOut, /EXPORT_MANIFEST\.txt/);

    // Exporting must NEVER modify project data
    assert.equal(readFileSync(join(store.folder, '.trellis', 'project.json'), 'utf8'), beforeProjectJson);
  });

  test('exports LaTeX Slides ZIP reporting missing PPTX honestly, and includes .pptx when one actually exists', () => {
    const dir = fresh('slides-tex');
    const store = Store.create({ folder: join(dir, 'P'), name: 'Slides-Tex', question: 'Q', files: [], coordinator: CLAUDE });
    const qId = store.project.steps[0]!.id;
    store.change([{ do: 'add', id: 'deck', set: { name: 'Slides', goal: 'Make slides', needs: [qId], checks: [], worker: CLAUDE, checker: CODEX, minutes: 10, tries: 2, auto: false, format: 'deck' } }]);
    const slidesId = store.project.steps.find((s) => s.name === 'Slides')!.id;

    const tex = `\\documentclass{beamer}\n\\begin{document}\n\\begin{frame}{Intro}\\includegraphics{chart.png}\\end{frame}\n\\end{document}\n`;
    const a = store.begin(slidesId);
    writeFileSync(join(store.attemptDir(a), store.step(slidesId).file), tex);
    store.keepPdf(a, Buffer.from('%PDF-1.4 slide-pdf'));
    store.keepFiles(a, { 'chart.png': Buffer.from('PNG-CHART') });
    const textSha = sha256(tex);
    store.update(a, { state: 'ready', sha: textSha, results: [{ check: 'PDF', by: 'program', pass: true, reason: 'ok' }] });
    store.approve(slidesId, textSha);

    // Case 1: no .pptx exists -> must NOT fabricate one, must report in unsupported
    const zipNoPptx = join(dir, 'slides-no-pptx.zip');
    const sum1 = exportStepZip(store, slidesId, 1, zipNoPptx);
    assert.ok(sum1.included.includes('Slides.tex'));
    assert.ok(sum1.included.includes('Slides.pdf'));
    assert.ok(sum1.included.includes('chart.png'));
    assert.ok(!sum1.included.some((f) => f.endsWith('.pptx')), 'Must never fabricate a fake .pptx');
    assert.ok(sum1.unsupported.some((u) => /pptx/i.test(u)), 'Must honestly report PPTX is not generated');

    // Case 2: user actually placed a Slides.pptx beside Slides.tex -> included cleanly
    const pptxPath = join(store.at(store.step(slidesId)), '..', 'Slides.pptx');
    writeFileSync(pptxPath, Buffer.from('PK-REAL-PPTX-FIXTURE'));
    const zipWithPptx = join(dir, 'slides-with-pptx.zip');
    const sum2 = exportStepZip(store, slidesId, 1, zipWithPptx);
    assert.ok(sum2.included.includes('Slides.pptx'));
    assert.equal(sum2.unsupported.length, 0);
    assert.match(execFileSync('unzip', ['-t', zipWithPptx], { encoding: 'utf8' }), /No errors detected/);
  });

  test('exports AI-designed editable Slides (.slides.json) for draft and approved versions, reporting missing figures and PPTX honestly', () => {
    const dir = fresh('slides-json');
    const store = Store.create({ folder: join(dir, 'P'), name: 'Editable-Slides', question: 'Q', files: [], coordinator: CLAUDE });
    const qId = store.project.steps[0]!.id;
    store.change([{ do: 'add', id: 'es', set: { name: 'Talk Slides', goal: 'Design slides', needs: [qId], checks: [], worker: CLAUDE, checker: CODEX, minutes: 10, tries: 2, auto: false, format: 'slides' } }]);
    const slidesId = store.project.steps.find((s) => s.name === 'Talk Slides')!.id;

    const deck: SlideDeck = {
      title: 'DVFS Efficiency',
      theme: 'linen',
      slides: [
        { id: 's1', layout: 'title', title: 'DVFS Efficiency', subtitle: 'Overview' },
        { id: 's2', layout: 'figure', title: 'Energy Chart', figure: { file: 'energy.png', caption: 'Energy' } },
        { id: 's3', layout: 'figure', title: 'Missing Asset', figure: { file: 'not_saved.png', caption: 'Missing' } },
      ],
    };
    const json = formatSlideDeck(deck);
    const a = store.begin(slidesId);
    writeFileSync(join(store.attemptDir(a), store.step(slidesId).file), json);
    store.keepFiles(a, { 'energy.png': Buffer.from('PNG-ENERGY'), 'slides.html': Buffer.from(deckToHtml(deck), 'utf8') });
    const textSha = sha256(json);
    store.update(a, { state: 'ready', sha: textSha, results: [{ check: 'Deck', by: 'program', pass: true, reason: 'ok' }] });

    // Export ready draft
    const draftZip = join(dir, 'draft.zip');
    const draftSum = exportStepZip(store, slidesId, 'draft', draftZip);
    assert.ok(draftSum.included.includes('Talk-Slides.slides.json'));
    assert.ok(draftSum.included.includes('slides.html'));
    assert.ok(draftSum.included.includes('energy.png'));
    assert.ok(draftSum.missing.some((m) => m.includes('not_saved.png')));
    assert.ok(draftSum.unsupported.some((u) => /pptx/i.test(u)));
    assert.match(execFileSync('unzip', ['-t', draftZip], { encoding: 'utf8' }), /No errors detected/);

    // Rejects unsupported step kinds honestly (e.g., Question.md)
    assert.throws(() => collectExportBundle(store, qId, 1), /only supported for Paper and Slides/i);
  });

  test('buildZip handles empty files, UTF-8 filenames, and binary payloads cleanly', () => {
    const dir = fresh('raw-zip');
    const zip = buildZip([
      { name: 'empty.txt', data: Buffer.alloc(0) },
      { name: 'résumé/数据.txt', data: Buffer.from('hello world '.repeat(50), 'utf8') },
      { name: 'bin.dat', data: Buffer.from([0, 1, 2, 255, 128, 64]) },
    ]);
    const path = join(dir, 'raw.zip');
    writeFileSync(path, zip);
    assert.match(execFileSync('unzip', ['-t', path], { encoding: 'utf8' }), /No errors detected/);
  });
});

test('proposals have editable section copies and export exactly the selected version', () => {
  const dir = fresh('proposal');
  const store = Store.create({ folder: join(dir, 'P'), name: 'Grant', question: 'Q', files: [], coordinator: CLAUDE });
  store.change([{ do: 'add', id: 'proposal', set: { name: 'Proposal', goal: 'Write proposal', needs: ['question'], checks: [], worker: CLAUDE, checker: CODEX, minutes: 10, tries: 1, auto: false, format: 'tex' } }]);
  const s = store.project.steps.find((s) => s.name === 'Proposal')!;
  const source = [
    '\\documentclass{article}', '\\newcommand{\\ignored}{\\section{Macro}}', '\\begin{document}',
    '% \\section{Comment}', '\\section[Short]{First \\emph{aim}}', 'The first aim.',
    '\\begin{verbatim}', '\\section{Example}', '\\end{verbatim}',
    '\\subsection{Details}', '\\includegraphics{figures/image.png}', '\\section*{First aim}',
    '\\begin{thebibliography}{9}', '\\bibitem{a} Article.', '\\end{thebibliography}', '\\end{document}', '',
  ].join('\r\n');
  const draft = (tex: string) => {
    const a = store.begin(s.id);
    writeFileSync(join(store.attemptDir(a), s.file), tex);
    store.keepFiles(a, { 'figures/image.png': Buffer.from('image') });
    store.update(a, { state: 'ready', sha: sha256(tex) });
  };
  draft(source);
  const names = ['Sections/01-First-aim.tex', 'Sections/02-First-aim.tex', 'Sections/References.tex'];
  function check(which: number | 'draft', expected: string) {
    const bundle = collectExportBundle(store, s.id, which);
    const files = Object.fromEntries(bundle.entries.map((e) => [e.name, e.data.toString()]));
    const main = files['Proposal.tex']!;
    assert.deepEqual(texDependencies(main), names);
    assert.equal(main.replace(/\\input\{([^}]+)\}%\r\n/g, (_, path) => files[path]!), expected);
    assert.equal(files['Proposal-original.tex'], expected);
    assert.ok(files[names[0]!]!.includes('\\subsection{Details}'));
    assert.ok(files[names[2]!]!.includes('\\bibitem{a}'));
    assert.ok(!bundle.missing.some((item) => item.includes('.tex')));
  }
  check('draft', source);
  store.approve(s.id, sha256(source));
  const copy = join(store.folder, 'documents', 'Proposal', 'v1');
  assert.equal(readFileSync(store.at(s), 'utf8'), source);
  assert.equal(readFileSync(join(copy, 'figures/image.png'), 'utf8'), 'image');
  assert.deepEqual(texDependencies(readFileSync(join(copy, s.file), 'utf8')), names);
  writeFileSync(join(copy, names[0]!), 'Author edit');
  const revised = source.replace('The first aim.', 'Revised aim.');
  draft(revised);
  check('draft', revised);
  store.approve(s.id, sha256(revised));
  check(1, source);
  check(2, revised);
  assert.equal(readFileSync(join(copy, names[0]!), 'utf8'), 'Author edit');
  assert.ok(readFileSync(join(copy, '..', 'v2', names[0]!), 'utf8').includes('Revised aim.'));
  assert.equal(Store.open(store.folder).read(s.id, 1), source);
  assert.deepEqual(store.outside(), {});
});
