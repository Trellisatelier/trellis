// Fixture and mock tests for marked/targeted revision with strict boundary enforcement.
// Never calls live models or modifies existing user projects.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import type { Agents } from '../src/agents/agent.ts';
import { evidence } from '../src/engine/evidence.ts';
import { Store, sha } from '../src/engine/project.ts';
import { Runner } from '../src/engine/run.ts';
import { BOUNDED_EDIT, checkBoundedEdit, checkRevisionConsistency, resolveTargetSpan, REVISION_CONSISTENCY } from '../src/shared/revision.ts';
import { formatSlideDeck, type SlideDeck } from '../src/shared/slides.ts';
import type { Choice, RevisionTarget } from '../src/shared/types.ts';

const CLAUDE: Choice = { provider: 'claude', model: 'claude-test', name: 'Claude Test', effort: 'medium' };
const CODEX: Choice = { provider: 'codex', model: 'codex-test', name: 'Codex Test', effort: 'medium' };
const dirs: string[] = [];
const fresh = (tag: string) => { const d = mkdtempSync(join(tmpdir(), `trellis-rev-${tag}-`)); dirs.push(d); return d; };
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

describe('Targeted (marked) revision: resolution, boundary enforcement, and approval preservation', () => {
  test('maps PDF line breaks, ligatures and formatting without guessing between identical rendered phrases', () => {
    const source = String.raw`\begin{document}
A \emph{difficult} evaluation compares school-based schedules.
We compare schedules. We \textbf{compare} schedules.
The trial ran in 2020--2022~\cite{b}.
\begin{thebibliography}{9}
\bibitem{a} First.
\bibitem{b} Second.
\end{thebibliography}
\end{document}`;
    const locate = (quote: string) => resolveTargetSpan(source, { kind: 'passage', quote, page: 1, version: 1 }, 'paper');
    const match = locate('A diﬃcult evalu-\nation compares');
    assert.ok(match.ok);
    assert.equal(match.matched, 'A \\emph{difficult} evaluation compares');
    const real = locate('school-\nbased schedules.');
    assert.ok(real.ok);
    assert.equal(real.matched, 'school-based schedules.');
    const cited = locate('The trial ran in 2020–2022 [2].');
    assert.ok(cited.ok);
    assert.equal(cited.matched, 'The trial ran in 2020--2022~\\cite{b}.');
    assert.equal(locate('The trial ran in 2020–2022 [1].').ok, false);
    const repeated = locate('We compare schedules.');
    assert.ok(!repeated.ok && repeated.code === 'ambiguous');
  });

  test('resolves unique passages and slide regions while honestly rejecting ambiguous, missing, or unsupported targets', () => {
    const paper = '# Paper\n\nIntro paragraph mentioning baseline once.\n\nResults paragraph with unique finding alpha-42.\n\nDiscussion mentioning baseline again.\n';

    const ok = resolveTargetSpan(paper, { kind: 'passage', quote: 'unique finding alpha-42', label: 'Results', version: 1 }, 'paper');
    assert.equal(ok.ok, true);
    if (ok.ok) assert.equal(ok.matched, 'unique finding alpha-42');

    // Ambiguous selection must be rejected rather than silently broadened or guessed
    const ambig = resolveTargetSpan(paper, { kind: 'passage', quote: 'baseline', version: 1 }, 'paper');
    assert.equal(ambig.ok, false);
    if (!ambig.ok) { assert.equal(ambig.code, 'ambiguous'); assert.match(ambig.reason, /2 times/); }

    // Missing passage must be rejected honestly
    const missing = resolveTargetSpan(paper, { kind: 'passage', quote: 'not in this paper at all', version: 1 }, 'paper');
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.code, 'not-found');

    // Too-short selection rejected
    const tiny = resolveTargetSpan(paper, { kind: 'passage', quote: 'ab', version: 1 }, 'paper');
    assert.equal(tiny.ok, false);
    if (!tiny.ok) assert.equal(tiny.code, 'unsupported');

    // Visual box on PDF paper is honestly flagged as unsupported
    const pdfBox = resolveTargetSpan(paper, { kind: 'region', page: 1, region: { x: 0.1, y: 0.2, w: 0.5, h: 0.3 }, version: 1 }, 'paper');
    assert.equal(pdfBox.ok, false);
    if (!pdfBox.ok) { assert.equal(pdfBox.code, 'unsupported'); assert.match(pdfBox.reason, /Evidence/); }

    // LaTeX Beamer slide region resolves strictly to the target frame
    const beamer = '\\documentclass{beamer}\n\\begin{document}\n\\begin{frame}{Intro}Slide one.\\end{frame}\n\\begin{frame}{Chart}Small chart.\\end{frame}\n\\begin{frame}{Wrap}Slide three.\\end{frame}\n\\end{document}\n';
    const frame2 = resolveTargetSpan(beamer, { kind: 'region', page: 2, label: 'Chart', region: { x: 0.2, y: 0.3, w: 0.6, h: 0.5 }, version: 1 }, 'slides-tex');
    assert.equal(frame2.ok, true);
    if (frame2.ok) {
      assert.equal(frame2.matched, '\\begin{frame}{Chart}Small chart.\\end{frame}');
      assert.match(frame2.scopeLabel, /Slide 2 \(Chart\)/);
    }
    const badFrame = resolveTargetSpan(beamer, { kind: 'region', page: 9, region: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 }, version: 1 }, 'slides-tex');
    assert.equal(badFrame.ok, false);
    if (!badFrame.ok) assert.equal(badFrame.code, 'not-found');
  });

  test('checkBoundedEdit passes only when unselected prefix and suffix remain byte-for-byte identical', () => {
    const before = 'Header line.\n\nKeep paragraph A.\n\nTarget sentence to tighten.\n\nKeep paragraph B.\n';
    const span = resolveTargetSpan(before, { kind: 'passage', quote: 'Target sentence to tighten.', version: 1 }, 'paper');
    assert.equal(span.ok, true);
    if (!span.ok) return;

    const cleanAfter = before.replace('Target sentence to tighten.', 'Tighter target sentence.');
    assert.equal(checkBoundedEdit(before, cleanAfter, span).pass, true);

    const driftedBefore = cleanAfter.replace('Keep paragraph A.', 'Quietly edited paragraph A.');
    const rBefore = checkBoundedEdit(before, driftedBefore, span);
    assert.equal(rBefore.pass, false);
    assert.match(rBefore.reason, /before/);

    const driftedAfter = cleanAfter.replace('Keep paragraph B.', 'Quietly edited paragraph B.');
    const rAfter = checkBoundedEdit(before, driftedAfter, span);
    assert.equal(rAfter.pass, false);
    assert.match(rAfter.reason, /after/);

    const unchanged = checkBoundedEdit(before, before, span);
    assert.equal(unchanged.pass, false);
    assert.match(unchanged.reason, /unchanged/);
  });

  test('Runner.revise enforces boundary, carries context, rejects invalid targets eagerly, and preserves approved version until explicit approval', async () => {
    const dir = fresh('runner');
    const srcFile = join(dir, 'Notes.md');
    writeFileSync(srcFile, 'Baseline used 142.5 J and DVFS used 118.2 J.\n');
    const store = Store.create({ folder: join(dir, 'P'), name: 'Targeted-Rev', question: 'Test', files: [srcFile], coordinator: CLAUDE });
    const inId = store.project.steps[0]!.id;
    store.change([{ do: 'add', id: 'paper', set: { name: 'Paper', goal: 'Write paper.', needs: [inId], checks: ['Clear prose'], worker: CLAUDE, checker: CODEX, minutes: 10, tries: 1, auto: true, format: 'md' } }]);
    const paperId = store.project.steps.find((s) => s.name === 'Paper')!.id;

    const v1Text = '# Paper\n\nIntro paragraph stays untouched.\n\nResults paragraph: baseline used 142.5 J.\n\nConclusion stays untouched.\n';
    const a0 = store.begin(paperId);
    writeFileSync(join(store.attemptDir(a0), store.step(paperId).file), v1Text);
    store.update(a0, { state: 'ready', sha: sha(v1Text), results: [{ check: 'Clear prose', by: 'codex', pass: true, reason: 'ok' }] });
    store.approve(paperId, a0.sha!);
    assert.equal(store.versions(paperId).length, 1);

    // 1. Ambiguous target is rejected BEFORE invoking any agent or creating an attempt
    let modelCalls = 0;
    const prompts: string[] = [];
    let mode: 'bounded' | 'drifted' = 'drifted';
    const stub = { info: async () => { throw new Error('unused'); }, limits: async () => true };
    const agents: Agents = {
      claude: {
        ...stub,
        async ask(j) {
          modelCalls++;
          prompts.push(j.prompt);
          if (mode === 'drifted') {
            return { document: v1Text.replace('Intro paragraph stays untouched.', 'Drifted intro.').replace('Results paragraph: baseline used 142.5 J.', 'Results paragraph: baseline consumed 142.5 J.'), remarks: '' };
          }
          return { document: v1Text.replace('Results paragraph: baseline used 142.5 J.', 'Results paragraph: baseline consumed 142.5 J.'), remarks: '' };
        },
      },
      codex: {
        ...stub,
        async ask(j) {
          const checks = [...j.prompt.matchAll(/^(check-\d+): /gm)].map((m) => ({ id: m[1]!, pass: true, reason: 'ok', quote: '' }));
          return { checks, unsupported: [] };
        },
      },
    };
    const runner = new Runner(agents);

    assert.throws(() => runner.revise(store, paperId, 'Edit it', { kind: 'passage', quote: 'stays untouched', version: 1 }), /2 times/);
    assert.throws(() => runner.revise(store, paperId, 'Edit it', { kind: 'passage', quote: 'Results paragraph', version: 'draft' }), /document has changed/);
    assert.equal(modelCalls, 0);
    assert.equal(store.project.attempts[paperId], undefined);

    // 2. When writer drifts outside marked passage, BOUNDED_EDIT fails, auto-approval is blocked, and approved v1 stays untouched
    const target: RevisionTarget = { kind: 'passage', quote: 'Results paragraph: baseline used 142.5 J.', page: 1, label: 'Results', version: 1 };
    mode = 'drifted';
    runner.revise(store, paperId, 'Change "used" to "consumed"', target);
    while (runner.busy) await new Promise((r) => setTimeout(r, 10));
    assert.equal(store.versions(paperId).length, 1, 'Approved version must stay untouched when boundary check fails');
    assert.equal(store.read(paperId, 1), v1Text);
    const badDraft = store.project.attempts[paperId]!;
    assert.equal(badDraft.state, 'ready');
    const boundFail = badDraft.results.find((r) => r.check === BOUNDED_EDIT);
    assert.ok(boundFail && !boundFail.pass, 'BOUNDED_EDIT must fail when unselected text changed');
    assert.match(prompts[0]!, /STRICT TARGETED REVISION BOUNDARY/);
    assert.match(prompts[0]!, /version 1/);
    store.discard(paperId, 'Drifted outside selection');

    // 3. Turn off auto so we verify approved v1 stays intact until explicit user approval even when BOUNDED_EDIT passes
    store.change([{ do: 'change', id: paperId, set: { auto: false } }]);
    mode = 'bounded';
    runner.revise(store, paperId, 'Change "used" to "consumed"', target);
    while (runner.busy) await new Promise((r) => setTimeout(r, 10));
    const goodDraft = store.project.attempts[paperId]!;
    assert.equal(goodDraft.state, 'ready');
    const boundPass = goodDraft.results.find((r) => r.check === BOUNDED_EDIT);
    assert.ok(boundPass?.pass, 'BOUNDED_EDIT must pass when only the marked passage changed');
    assert.equal(store.versions(paperId).length, 1, 'Approved v1 stays untouched until explicit approval');
    assert.equal(store.read(paperId, 1), v1Text);

    // Explicit approval publishes v2 while keeping v1 in history
    store.approve(paperId, goodDraft.sha!);
    assert.equal(store.versions(paperId).length, 2);
    assert.equal(store.read(paperId, 1), v1Text);
    assert.match(store.read(paperId, 2), /baseline consumed 142\.5 J\./);
    assert.match(store.read(paperId, 2), /Intro paragraph stays untouched\./);
    assert.match(store.read(paperId, 2), /Conclusion stays untouched\./);
  });

  test('resolves and bounds visual region revisions on editable slide decks to the target slide only', () => {
    const deck: SlideDeck = {
      title: 'DVFS Talk',
      theme: 'linen',
      slides: [
        { id: 's1', layout: 'title', title: 'DVFS Overview', subtitle: 'Energy savings' },
        { id: 's2', layout: 'figure', title: 'Energy Chart', figure: { file: 'energy.png', caption: 'Small label' } },
        { id: 's3', layout: 'summary', title: 'Takeaways', points: ['DVFS works well'] },
      ],
    };
    const raw = formatSlideDeck(deck);
    const span = resolveTargetSpan(raw, { kind: 'region', page: 2, label: 'Energy Chart', region: { x: 0.1, y: 0.25, w: 0.8, h: 0.55 }, version: 1 }, 'slides-deck');
    assert.equal(span.ok, true);
    if (!span.ok) return;
    assert.match(span.matched, /"id": "s2"/);
    assert.ok(!span.matched.includes('"id": "s1"'));
    assert.ok(!span.matched.includes('"id": "s3"'));

    const revised = raw.replace('"caption": "Small label"', '"caption": "Larger, readable chart labels"');
    assert.equal(checkBoundedEdit(raw, revised, span).pass, true);
    const leaked = revised.replace('"DVFS Overview"', '"Changed Slide 1"');
    assert.equal(checkBoundedEdit(raw, leaked, span).pass, false);
  });

  test('post-revision consistency check flags stale numbers, broken LaTeX refs, and renamed slide titles without altering unselected content', async () => {
    const paperBefore = [
      '\\section{Abstract}',
      'We observe a 142.5 J baseline and refer to Table~\\ref{tab:main}.',
      '',
      '\\section{Results}',
      'The baseline energy was 142.5 J across all workloads.\\label{tab:main}',
      '',
      '\\section{Conclusion}',
      'Overall energy fell from 142.5 J to 118.2 J.',
    ].join('\n');

    const targetQuote = 'The baseline energy was 142.5 J across all workloads.\\label{tab:main}';
    const span = resolveTargetSpan(paperBefore, { kind: 'passage', quote: targetQuote, label: 'Results', version: 1 }, 'paper');
    assert.equal(span.ok, true);
    if (!span.ok) return;

    const paperAfter = paperBefore.replace(targetQuote, 'The baseline energy was 130.0 J across all workloads.');
    assert.equal(checkBoundedEdit(paperBefore, paperAfter, span).pass, true, 'Only the marked passage changed');

    const consistency = checkRevisionConsistency(paperBefore, paperAfter, span, 'paper');
    assert.equal(consistency.result.check, REVISION_CONSISTENCY);
    assert.equal(consistency.result.pass, false);
    assert.ok(consistency.conflicts.some((c) => c.kind === 'stale-number' && c.location === 'Abstract' && c.detail.includes('142.5')));
    assert.ok(consistency.conflicts.some((c) => c.kind === 'stale-number' && c.location === 'Conclusion' && c.detail.includes('142.5')));
    assert.ok(consistency.conflicts.some((c) => c.kind === 'broken-ref' && c.location === 'Abstract' && c.detail.includes('tab:main')));

    // Consistent edit passes cleanly with 0 conflicts
    const cleanAfter = paperBefore.replace(targetQuote, 'Measured baseline energy was 142.5 J across every workload.\\label{tab:main}');
    const cleanCheck = checkRevisionConsistency(paperBefore, cleanAfter, span, 'paper');
    assert.equal(cleanCheck.result.pass, true);
    assert.equal(cleanCheck.conflicts.length, 0);

    // End-to-end Runner.revise on editable slide deck: flags stale number & title mismatch,
    // does NOT auto-retry or alter unselected slides, and preserves approved v1 until user decides
    const dir = fresh('consistency');
    const store = Store.create({ folder: join(dir, 'P'), name: 'Rev-Consistency', question: 'Show the measured baseline of 142.5 J.', files: [], coordinator: CLAUDE });
    const qId = store.project.steps[0]!.id;
    store.change([{ do: 'add', id: 's', set: { name: 'Deck', goal: 'Design slides.', needs: [qId], checks: ['Clear'], worker: CLAUDE, checker: CODEX, minutes: 10, tries: 3, auto: true, format: 'slides' } }]);
    const stepId = store.project.steps.find((s) => s.name === 'Deck')!.id;

    const deckV1: SlideDeck = {
      title: 'DVFS Talk',
      theme: 'linen',
      slides: [
        { id: 's1', layout: 'bullets', title: 'Agenda', points: ['See Energy Findings for 142.5 J baseline'] },
        { id: 's2', layout: 'bullets', title: 'Energy Findings', points: ['Baseline consumes 142.5 J'] },
      ],
    };
    const deckV1Str = formatSlideDeck(deckV1);
    const deckRevised = formatSlideDeck({
      ...deckV1,
      slides: [
        deckV1.slides[0]!,
        { id: 's2', layout: 'bullets', title: 'Power Measurements', points: ['Baseline consumes 130.0 J'] },
      ],
    });

    let workerCalls = 0;
    const stub = { info: async () => { throw new Error('unused'); }, limits: async () => true };
    const agents: Agents = {
      claude: {
        ...stub,
        async ask() {
          workerCalls++;
          return { document: workerCalls === 1 ? deckV1Str : deckRevised, remarks: '' };
        },
      },
      codex: {
        ...stub,
        async ask(j) {
          const checks = [...j.prompt.matchAll(/^(check-\d+): /gm)].map((m) => ({ id: m[1]!, pass: true, reason: 'ok', quote: '' }));
          return { checks, unsupported: [] };
        },
      },
    };
    const runner = new Runner(agents);
    await runner.start(store, stepId);
    assert.equal(store.versions(stepId).length, 1);

    runner.revise(store, stepId, 'Update slide 2 title and baseline to 130.0 J', {
      kind: 'region',
      page: 2,
      label: 'Energy Findings',
      region: { x: 0.05, y: 0.05, w: 0.9, h: 0.9 },
      version: 1,
    });
    while (runner.busy) await new Promise((r) => setTimeout(r, 10));

    const a = store.project.attempts[stepId]!;
    assert.equal(workerCalls, 2, 'Must NOT auto-retry worker on consistency conflict');
    assert.equal(a.state, 'ready', 'Draft waits for human review instead of auto-approving');
    assert.equal(store.versions(stepId).length, 1, 'Approved v1 stays untouched until user approves');
    assert.equal(a.results.find((r) => r.check === BOUNDED_EDIT)?.pass, true);
    assert.equal(a.results.find((r) => r.check === REVISION_CONSISTENCY)?.pass, false);
    assert.ok(a.conflicts?.some((c) => c.kind === 'stale-number' && c.location.includes('Slide 1')));
    assert.ok(a.conflicts?.some((c) => c.kind === 'title-mismatch' && c.location.includes('Slide 1')));
    assert.ok(store.draft(stepId).includes('See Energy Findings for 142.5 J baseline'), 'Unselected Slide 1 must stay byte-for-byte unchanged');
  });

  test('maps realistic LaTeX Evidence paragraphs (citations, p95 math/formatting, escapes, tables) to exact raw source while failing closed on ambiguity or boundary crossings', () => {
    const dir = fresh('realistic-tex');
    const expNotes = join(dir, 'Experiment.md');
    writeFileSync(expNotes, 'The program processed all 4 rows and passed all of its planned checks. Tail p95 latency was 12.4 ms with 18% power reduction.\n');
    const store = Store.create({ folder: join(dir, 'P'), name: 'Tex-Map', question: 'Evaluate DVFS', files: [expNotes], coordinator: CLAUDE });
    const inId = store.project.steps.find((s) => s.name === 'Experiment')!.id;
    store.change([{ do: 'add', id: 'paper', set: { name: 'Paper', goal: 'Write paper.', needs: [inId], checks: [], worker: CLAUDE, checker: CODEX, minutes: 10, tries: 1, auto: false, format: 'tex' } }]);
    const paperId = store.project.steps.find((s) => s.name === 'Paper')!.id;

    const realisticTex = [
      '\\documentclass{article}',
      '% file experiment = Experiment.md',
      '\\begin{document}',
      '\\section{What was found}',
      '',
      'Under DVFS, tail $p_{95}$ latency stayed at \\textbf{12.4~ms}---cutting power by 18\\% without violating SLA targets~\\cite{experiment}.',
      '',
      'The program processed all 4 rows and passed all of its planned checks~\\cite{experiment}.',
      '',
      '\\begin{tabular}{ll}',
      '\\toprule',
      '\\textbf{Load} & \\textbf{Reduction} \\\\',
      '\\midrule',
      'High & 18\\% \\\\',
      '\\bottomrule',
      '\\end{tabular}',
      '',
      '\\section{Notes}',
      'Repeated note mentioning \\textbf{p95} once.',
      '',
      'Repeated note mentioning $p_{95}$ once.',
      '\\end{document}',
    ].join('\n');

    const a = store.begin(paperId);
    writeFileSync(join(store.attemptDir(a), store.step(paperId).file), realisticTex);
    store.update(a, { state: 'ready', sha: sha(realisticTex), results: [{ check: 'PDF', by: 'program', pass: true, reason: 'ok' }] });
    store.approve(paperId, a.sha!);

    // 1. Evidence produces cleaned blocks AND carries verbatim raw LaTeX
    const ev = evidence(store, paperId, 1)!;
    const checksBlock = ev.blocks.find((b) => b.text.includes('The program processed all 4 rows'));
    assert.ok(checksBlock, 'Expected Evidence block for checks sentence');
    assert.match(checksBlock.text, /\[experiment\]/);
    assert.equal(checksBlock.raw, 'The program processed all 4 rows and passed all of its planned checks~\\cite{experiment}.');

    const p95Block = ev.blocks.find((b) => /p_?95/.test(b.text) && b.text.includes('12.4 ms'));
    assert.ok(p95Block, 'Expected Evidence block for p95 paragraph');
    assert.ok(p95Block.raw?.includes('$p_{95}$'));

    const tableBlock = ev.blocks.find((b) => b.text.includes('| Load | Reduction |'));
    assert.ok(tableBlock, 'Expected rendered Markdown table block');
    assert.ok(tableBlock.raw?.startsWith('\\begin{tabular}'));

    // 2. Clicking "Mark to revise" (passing both quote and rawQuote) resolves cleanly and enforces strict boundary
    const rChecksRaw = resolveTargetSpan(realisticTex, { kind: 'passage', quote: checksBlock.text, rawQuote: checksBlock.raw, label: 'What was found', version: 1 }, 'paper');
    assert.equal(rChecksRaw.ok, true);
    if (rChecksRaw.ok) {
      assert.equal(rChecksRaw.matched, checksBlock.raw);
      const edited = realisticTex.slice(0, rChecksRaw.start) + 'The verification script processed all 4 rows and passed every planned check~\\cite{experiment}.' + realisticTex.slice(rChecksRaw.end);
      assert.equal(checkBoundedEdit(realisticTex, edited, rChecksRaw).pass, true);
    }

    // 3. Even WITHOUT rawQuote (e.g., mouse selection of rendered Evidence text), realistic LaTeX projection resolves exact raw source spans!
    const rChecksRendered = resolveTargetSpan(realisticTex, { kind: 'passage', quote: 'The program processed all 4 rows and passed all of its planned checks [experiment]', label: 'What was found', version: 1 }, 'paper');
    assert.equal(rChecksRendered.ok, true, 'Rendered citation passage must map cleanly without rawQuote');
    if (rChecksRendered.ok) {
      assert.equal(rChecksRendered.matched, 'The program processed all 4 rows and passed all of its planned checks~\\cite{experiment}');
    }

    const rP95Rendered = resolveTargetSpan(realisticTex, { kind: 'passage', quote: 'p95 latency stayed at 12.4 ms-cutting power by 18% without violating SLA targets [experiment].', version: 1 }, 'paper');
    assert.equal(rP95Rendered.ok, true, 'Rendered p95/math/bold/escape/citation passage must map cleanly');
    if (rP95Rendered.ok) {
      assert.equal(rP95Rendered.matched, '$p_{95}$ latency stayed at \\textbf{12.4~ms}---cutting power by 18\\% without violating SLA targets~\\cite{experiment}.');
    }

    const rTableRendered = resolveTargetSpan(realisticTex, { kind: 'passage', quote: tableBlock.text, version: 1 }, 'paper');
    assert.equal(rTableRendered.ok, true, 'Rendered GFM Markdown table must map cleanly to raw LaTeX tabular');
    if (rTableRendered.ok) {
      assert.ok(rTableRendered.matched.startsWith('\\begin{tabular}'));
      assert.ok(rTableRendered.matched.endsWith('\\end{tabular}'));
    }

    // 4. Fail closed on ambiguity even when LaTeX formatting differs (\textbf{p95} vs $p_{95}$)
    const ambig = resolveTargetSpan(realisticTex, { kind: 'passage', quote: 'Repeated note mentioning p95 once.', version: 1 }, 'paper');
    assert.equal(ambig.ok, false);
    if (!ambig.ok) {
      assert.equal(ambig.code, 'ambiguous');
      assert.match(ambig.reason, /2 times/);
    }

    // 5. Fail closed when a partial selection cuts across an inline math boundary awkwardly ("95 latency stayed")
    const crossed = resolveTargetSpan(realisticTex, { kind: 'passage', quote: '95 latency stayed at 12.4 ms', version: 1 }, 'paper');
    assert.equal(crossed.ok, false);
    if (!crossed.ok) {
      assert.equal(crossed.code, 'unsupported');
      assert.match(crossed.reason, /LaTeX command or table boundary/);
    }
  });

  test('renders \\ref and \\frac math cleanly in Paper Evidence without fabricating numbers while preserving exact source mapping and fail-closed boundaries', () => {
    const dir = fresh('tex-ref-frac');
    const expNotes = join(dir, 'Experiment.md');
    writeFileSync(expNotes, 'The program processed all 4 rows and passed all of its planned checks. Baseline energy was 142.5 J and DVFS energy was 118.2 J.\n');
    const store = Store.create({ folder: join(dir, 'P'), name: 'Ref-Frac', question: 'Measure DVFS savings', files: [expNotes], coordinator: CLAUDE });
    const inId = store.project.steps.find((s) => s.name === 'Experiment')!.id;
    store.change([{ do: 'add', id: 'paper', set: { name: 'Paper', goal: 'Write paper.', needs: [inId], checks: [], worker: CLAUDE, checker: CODEX, minutes: 10, tries: 1, auto: false, format: 'tex' } }]);
    const paperId = store.project.steps.find((s) => s.name === 'Paper')!.id;

    const tex = [
      '\\documentclass{article}',
      '% file experiment = Experiment.md',
      '\\begin{document}',
      '\\section{How it was studied}',
      '',
      'Relative energy savings are defined as $\\frac{E_{\\text{base}} - E_{\\text{dvfs}}}{E_{\\text{base}}}$ with average ratio $\\frac{1}{N} \\sum_{i=1}^{N} x_i$ and spread $\\sqrt{\\frac{a + b}{n}}$ using \\left(paired\\right) runs.',
      '',
      '\\section{What was found}',
      '',
      'The program processed all 4 rows and passed all of its planned checks~\\cite{experiment}, as summarized in Table~\\ref{tab:rows} and Figure~\\ref{fig:energy} (see Eq.~\\eqref{eq:savings2}).',
      '',
      '\\section{Repeat check}',
      'Duplicate formula $\\frac{1}{2}$ appears here.',
      '',
      'Duplicate formula $\\frac{1}{2}$ appears again.',
      '\\end{document}',
    ].join('\n');

    const a = store.begin(paperId);
    writeFileSync(join(store.attemptDir(a), store.step(paperId).file), tex);
    store.update(a, { state: 'ready', sha: sha(tex), results: [{ check: 'PDF', by: 'program', pass: true, reason: 'ok' }] });
    store.approve(paperId, a.sha!);

    const ev = evidence(store, paperId, 1)!;
    const methodBlock = ev.blocks.find((b) => b.text.includes('Relative energy savings are defined as'));
    const foundBlock = ev.blocks.find((b) => b.text.includes('The program processed all 4 rows'));
    assert.ok(methodBlock && foundBlock);

    // 1. Clean readable rendering: no raw \ref, \eqref, \frac, \sqrt, \left, \right, \sum
    assert.doesNotMatch(foundBlock.text, /\\(?:eq)?ref\b/);
    assert.match(foundBlock.text, /Table \[tab:rows\] and Figure \[fig:energy\]/);
    assert.match(foundBlock.text, /Eq\. \[eq:savings2\]/);
    assert.doesNotMatch(foundBlock.text, /Table 1|Figure 1|Figure 2/, 'Must never fabricate reference numbers');

    assert.doesNotMatch(methodBlock.text, /\\(?:frac|sqrt|left|right|sum)\b/);
    assert.match(methodBlock.text, /\(E_base - E_dvfs\) \/ E_base/);
    assert.match(methodBlock.text, /1\/N ∑/);
    assert.match(methodBlock.text, /√\(\(a \+ b\) \/ n\)/);
    assert.match(methodBlock.text, /\(paired\)/);

    // Source file itself is never altered by Evidence rendering
    assert.equal(store.read(paperId, 1), tex);

    // Numeric label keys like eq:savings2 do not trigger false unverified number flags
    const unverifiedNums = foundBlock.marks.filter((m) => m.kind === 'unverified').map((m) => m.words);
    assert.deepEqual(unverifiedNums, []);

    // 2. Exact source mapping works both with b.raw AND via rendered text selection (without rawQuote)
    const rFoundRaw = resolveTargetSpan(tex, { kind: 'passage', quote: foundBlock.text, rawQuote: foundBlock.raw, label: 'What was found', version: 1 }, 'paper');
    assert.equal(rFoundRaw.ok, true);
    if (rFoundRaw.ok) assert.equal(rFoundRaw.matched, foundBlock.raw);

    const rFoundRendered = resolveTargetSpan(tex, { kind: 'passage', quote: 'The program processed all 4 rows and passed all of its planned checks [experiment], as summarized in Table [tab:rows] and Figure [fig:energy] (see Eq. [eq:savings2]).', version: 1 }, 'paper');
    assert.equal(rFoundRendered.ok, true);
    if (rFoundRendered.ok) {
      assert.equal(rFoundRendered.matched, 'The program processed all 4 rows and passed all of its planned checks~\\cite{experiment}, as summarized in Table~\\ref{tab:rows} and Figure~\\ref{fig:energy} (see Eq.~\\eqref{eq:savings2}).');
      const edited = tex.slice(0, rFoundRendered.start) + 'All 4 rows passed planned checks~\\cite{experiment}, shown in Table~\\ref{tab:rows} and Figure~\\ref{fig:energy}.' + tex.slice(rFoundRendered.end);
      assert.equal(checkBoundedEdit(tex, edited, rFoundRendered).pass, true);
    }

    const rMethodRendered = resolveTargetSpan(tex, { kind: 'passage', quote: 'Relative energy savings are defined as (E_base - E_dvfs) / E_base', version: 1 }, 'paper');
    assert.equal(rMethodRendered.ok, true);
    if (rMethodRendered.ok) {
      assert.equal(rMethodRendered.matched, 'Relative energy savings are defined as $\\frac{E_{\\text{base}} - E_{\\text{dvfs}}}{E_{\\text{base}}}$');
    }

    const rFracOnly = resolveTargetSpan(tex, { kind: 'passage', quote: '(E_base - E_dvfs) / E_base', version: 1 }, 'paper');
    assert.equal(rFracOnly.ok, true);
    if (rFracOnly.ok) {
      assert.equal(rFracOnly.matched, '$\\frac{E_{\\text{base}} - E_{\\text{dvfs}}}{E_{\\text{base}}}$');
    }

    // 3. Fail closed on partial fraction cut (boundary crossing) and on ambiguity
    const badCut = resolveTargetSpan(tex, { kind: 'passage', quote: 'E_dvfs) / E_base', version: 1 }, 'paper');
    assert.equal(badCut.ok, false);
    if (!badCut.ok) assert.equal(badCut.code, 'unsupported');

    const ambigFrac = resolveTargetSpan(tex, { kind: 'passage', quote: 'Duplicate formula 1/2 appears', version: 1 }, 'paper');
    assert.equal(ambigFrac.ok, false);
    if (!ambigFrac.ok) assert.equal(ambigFrac.code, 'ambiguous');
  });

  test('UI keeps marking failure feedback visible locally at the clicked Evidence block and docked outside scroll area in Sheet', () => {
    const sheetSrc = readFileSync(join(import.meta.dirname, '../src/ui/Sheet.tsx'), 'utf8');
    const evidenceSrc = readFileSync(join(import.meta.dirname, '../src/ui/Evidence.tsx'), 'utf8');

    const markNoticeAt = sheetSrc.indexOf('mark-notice');
    const scrAt = sheetSrc.indexOf('<div className="scr"');
    assert.ok(markNoticeAt > 0 && scrAt > 0 && markNoticeAt < scrAt, 'Sheet.tsx must render markError outside .scr so it stays visible when scrolled');
    assert.match(sheetSrc, /mark-notice" role="alert"/, 'Mark failure banner must use role="alert"');
    assert.match(evidenceSrc, /onMarkPassage\(quote, section, b\.raw\)/, 'Evidence must forward raw block text to onMarkPassage');
    assert.match(evidenceSrc, /mark-inline-err/, 'Evidence must render local error feedback right next to the clicked Mark to revise button');
    assert.match(evidenceSrc, /role=\{localNote\.ok \? 'status' : 'alert'\}/, 'Local inline mark feedback must announce errors as alerts');
  });
});
