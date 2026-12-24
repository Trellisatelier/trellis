// Regression tests for all 12 usability review issues (UI-01 through UI-12).
// Runs entirely headless using isolated temporary projects — never touches user projects or opens Electron windows.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import type { Agents } from '../src/agents/agent.ts';
import { draftStep } from '../src/engine/coordinator.ts';
import { evidence, flagCounts } from '../src/engine/evidence.ts';
import { Store } from '../src/engine/project.ts';
import { Runner } from '../src/engine/run.ts';
import { acceptedExceptions, draftHistory, flagBreakdown, notices, NUMBERS, QUOTES, REVIEW_VERDICTS, reviewSummary, reviewVerdict, warningStepsText } from '../src/shared/plan.ts';
import type { AgentInfo, Attempt, Card, Choice, Given, Result, Step, Try } from '../src/shared/types.ts';
import { weave } from '../src/ui/layout.ts';
import { clearPlace, describePlace, loadPlace, savePlace } from '../src/ui/place.ts';
import { checkDisplayTitle, checkScopeNote, collectFlags, connectedSteps, coordinatorNoticeScope, findWordSpan, MINI_WEAVE_KEY, miniWeaveVisible, mostVisibleSlide, nodeBadge, previewPreset, projectRowSummary, pythonThirdPartyImports, readMiniWeavePref, standalonePythonNote, stepOverflowActions, writeMiniWeavePref } from '../src/ui/review.ts';
import { pastTense, startActionLabel, status, teamBreakdown } from '../src/ui/status.ts';

const tempDirs: string[] = [];
function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), `trellis-ui-review-${prefix}-`));
  tempDirs.push(dir);
  return dir;
}
after(() => {
  for (const d of tempDirs) rmSync(d, { recursive: true, force: true });
});

const sha = (text: string) => createHash('sha256').update(text).digest('hex');

function finishDraft(store: Store, id: string, text: string, results: Result[], opts?: { unsupported?: string[]; given?: Given }): string {
  const s = store.step(id), a = store.begin(id);
  writeFileSync(join(store.attemptDir(a), s.file), text);
  const hash = sha(text);
  store.update(a, {
    state: 'ready',
    sha: hash,
    results,
    ...(opts?.unsupported ? { unsupported: opts.unsupported } : {}),
    ...(opts?.given ? { given: opts.given } : {}),
  });
  return hash;
}

const CODEX: Choice = { provider: 'codex', model: 'gpt-5-codex', name: 'Codex GPT-5', effort: 'high' };
const CLAUDE: Choice = { provider: 'claude', model: 'claude-sonnet-4-6', name: 'Claude Sonnet', effort: 'high' };
const GEMINI: Choice = { provider: 'gemini', model: 'gemini-3-pro', name: 'Gemini Pro', effort: 'high' };

const AGENTS: AgentInfo[] = [
  {
    provider: 'codex', ok: true, note: '',
    models: [
      { id: 'gpt-5-codex', name: 'Codex GPT-5', effort: 'high', efforts: ['low', 'medium', 'high'] },
      { id: 'gpt-5-mini', name: 'Codex Mini', about: 'Fast and efficient', effort: 'low', efforts: ['low', 'medium'] },
    ],
  },
  {
    provider: 'claude', ok: true, note: '',
    models: [
      { id: 'claude-sonnet-4-6', name: 'Claude Sonnet', effort: 'high', efforts: ['low', 'medium', 'high'] },
      { id: 'claude-haiku-4-5', name: 'Claude Haiku', about: 'Fast and affordable', effort: 'low', efforts: ['low', 'medium'] },
    ],
  },
  {
    provider: 'gemini', ok: true, note: '',
    models: [
      { id: 'gemini-3-pro', name: 'Gemini Pro', effort: 'high', efforts: ['low', 'medium', 'high'] },
      { id: 'gemini-3-flash', name: 'Gemini Flash', about: 'Fast and efficient', effort: 'low', efforts: ['low', 'medium'] },
    ],
  },
];

const noop = () => {};

describe('UI-01: Slide scroll tracking and shared current page', () => {
  test('mostVisibleSlide selects slide 7 when slide 7 fills the viewport, then Next=8 and Back=7', () => {
    const rects = Array.from({ length: 9 }, (_, i) => ({ top: i * 520 - 3120, bottom: i * 520 + 500 - 3120 }));
    const current = mostVisibleSlide(rects, { top: 0, bottom: 560 });
    assert.equal(current, 7);
    const next = Math.min(9, current + 1);
    const back = Math.max(1, next - 1);
    assert.equal(next, 8);
    assert.equal(back, 7);
  });

  test('mostVisibleSlide handles partial overlap and empty lists safely', () => {
    assert.equal(mostVisibleSlide([], { top: 0, bottom: 500 }), 1);
    const rects = [
      { top: -400, bottom: 100 },
      { top: 120, bottom: 620 },
      { top: 640, bottom: 1140 },
    ];
    assert.equal(mostVisibleSlide(rects, { top: 0, bottom: 500 }), 2);
  });
});

describe('UI-02: Set-aside multi-attempt status consistency across graph, Program, Checks, History', () => {
  test('reports "Draft set aside · 5 attempts · No approved version" consistently and distinguishes next-run limit', () => {
    const dir = tempDir('ui02');
    const inFile = join(dir, 'method.md');
    writeFileSync(inFile, '# Methodology\nTest methodology.\n');
    const store = Store.create({ folder: join(dir, 'P'), name: 'GPU-Power-Study', question: 'Test question', files: [inFile], coordinator: CLAUDE });
    const inputId = store.project.steps[0]!.id;
    store.change([{
      do: 'add', id: 'code',
      set: { name: 'Experiment code', goal: 'Write reproducible Python code.', needs: [inputId], checks: ['Implements baselines'], worker: CODEX, checker: GEMINI, minutes: 60, tries: 2, auto: false, format: 'code' },
    }]);
    const codeId = store.project.steps.find((s) => s.codes)!.id;

    const results5: Result[] = [
      { check: 'Python can read the program', pass: true, reason: 'Syntax ok', by: 'program' },
      { check: 'Every line of code belongs to a described stage', pass: true, reason: 'Staged ok', by: 'program' },
      { check: 'Stage 1', pass: true, reason: 'Matches', by: 'gemini', model: GEMINI.name },
      { check: 'Stage 2', pass: true, reason: 'Matches', by: 'gemini', model: GEMINI.name },
      { check: 'Implements baselines', pass: false, reason: 'The reviewer was not given Research methodology.', by: 'gemini', model: GEMINI.name },
      { check: 'Matches hardware', pass: false, reason: 'Experiment environment file was missing from context.', by: 'gemini', model: GEMINI.name },
      { check: 'Dry-run mode', pass: false, reason: 'Missing --dry-run CLI flag.', by: 'gemini', model: GEMINI.name },
    ];
    (store.project.tries ??= {})[codeId] = Array.from({ length: 5 }, (_, i): Try => ({
      attempt: `att-${i + 1}`,
      no: i + 1,
      at: new Date(Date.now() - (5 - i) * 60_000).toISOString(),
      to: 1,
      model: CODEX.name,
      why: i === 4 ? 'set-aside' : 'corrected',
      sha: `sha-${i + 1}`,
      from: { [inputId]: 1 },
      given: { name: GEMINI.name, files: ['Experiment-code.py'], pages: 0, of: 0 },
      results: i === 4 ? results5 : [{ check: 'Implements baselines', pass: false, reason: 'Incomplete', by: 'gemini', model: GEMINI.name }],
    }));

    const hist = draftHistory(store.project, codeId);
    assert.ok(hist);
    assert.equal(hist.attempts, 5);
    assert.equal(hist.label, 'Draft set aside');
    assert.equal(hist.summary, 'Draft set aside · 5 attempts · No approved version');
    assert.equal(hist.setAside, true);

    const view = store.view();
    const badge = nodeBadge(store.step(codeId)!, view.states[codeId]!, { histLabel: hist.label });
    assert.equal(badge.label, 'Draft set aside');
    assert.equal(badge.look, 'redo');

    const st = status(view, noop, noop, noop);
    assert.match(st.text, /Draft set aside · 5 attempts · No approved version/);
    assert.deepEqual(st.actions.map((a) => a.label), ['View last draft', 'Edit instructions', 'Generate code draft']);
  });
});

describe('UI-03: Warnings jump to flagged text, unit breakdown, and separate approved exceptions', () => {
  test('counts sentences and numbers accurately, flags Evidence jump, and surfaces human-approved exceptions', () => {
    const dir = tempDir('ui03');
    const srcFile = join(dir, 'notes.md');
    writeFileSync(srcFile, 'Baseline power is 250 W.\n');
    const store = Store.create({ folder: join(dir, 'P'), name: 'Cluster-DVFS-Sample', question: 'Analyze DVFS', files: [srcFile], coordinator: CLAUDE });
    const srcId = store.project.steps.find((s) => s.file.includes('notes'))!.id;
    store.change([
      { do: 'add', id: 'bg', set: { name: 'Background', goal: 'Summarize context.', needs: [srcId], checks: [], worker: CLAUDE, checker: CODEX, minutes: 30, tries: 2, auto: false, format: 'md' } },
      { do: 'add', id: 'code', set: { name: 'Code', goal: 'Write script.', needs: [srcId], checks: ['Unit test passes'], worker: CODEX, checker: CLAUDE, minutes: 30, tries: 2, auto: false, format: 'code' } },
    ]);
    const bgId = store.project.steps.find((s) => s.name === 'Background')!.id;
    const codeId = store.project.steps.find((s) => s.name === 'Code')!.id;

    // Approve Background with 1 unverified sentence AND 1 unverified number (999%)
    const bgText = 'Our cluster achieves 999% speedup automatically.\n\nThis unsupported claim has no backing source.';
    const bgSha = finishDraft(store, bgId, bgText, [{ check: 'Every quote matches its source', pass: true, reason: 'No quotes', by: 'program' }], { unsupported: ['This unsupported claim has no backing source.'] });
    store.approve(bgId, bgSha);

    // Approve Code with an accepted failed check (human override)
    const codeSha = finishDraft(store, codeId, 'print("ok")\n', [{ check: 'Unit test passes', pass: false, reason: 'GPU absent on laptop', by: 'claude', model: CLAUDE.name }]);
    store.approve(codeId, codeSha, 'Verified dry-run locally; GPU runs on cluster.');

    const ev = evidence(store, bgId, 1);
    const counts = flagCounts(ev);
    assert.equal(counts.sentences, 1);
    assert.equal(counts.numbers, 1);
    assert.equal(counts.total, 2);
    assert.equal(flagBreakdown(counts), '1 sentence, 1 number');

    const collected = collectFlags(ev);
    assert.equal(collected.counts.total, 2);
    assert.equal(collected.items.length, 2);

    const view = store.view();
    assert.deepEqual(view.flags?.[bgId], counts);

    const openWarnings = notices(view.project, view.flags).filter((n) => n.kind === 'warning');
    assert.equal(openWarnings.length, 1);
    assert.equal(openWarnings[0]!.hasFlags, true);
    assert.match(openWarnings[0]!.says, /1 sentence, 1 number without a source/);

    const exceptions = acceptedExceptions(view.project);
    assert.equal(exceptions.length, 1);
    assert.equal(exceptions[0]!.step, codeId);
    assert.equal(exceptions[0]!.by, 'You');
    assert.equal(exceptions[0]!.byYou, true);
    assert.equal(exceptions[0]!.why, 'Verified dry-run locally; GPU runs on cluster.');
  });
});

describe('UI-04: Distinguish Could not verify from Failed and Retry review without regenerating draft', () => {
  test('classifies missing review context as Could not verify and preserves real failures as Failed', () => {
    const missingRes: Result = { check: 'Implements methodology', pass: false, reason: 'Research methodology was not provided to the reviewer.', by: 'gemini', model: GEMINI.name };
    const failedRes: Result = { check: 'Syntax', pass: false, reason: 'Line 12 has an unclosed parenthesis.', by: 'program' };
    const passedRes: Result = { check: 'Quotes', pass: true, reason: 'All quotes match.', by: 'program' };

    assert.equal(reviewVerdict(missingRes), 'missing');
    assert.equal(REVIEW_VERDICTS[reviewVerdict(missingRes)], 'Could not verify');
    assert.equal(reviewVerdict(failedRes), 'failed');
    assert.equal(REVIEW_VERDICTS[reviewVerdict(failedRes)], 'Failed');
    assert.equal(reviewVerdict(passedRes), 'passed');

    const summary = reviewSummary([missingRes, failedRes, passedRes]);
    assert.match(summary, /1 could not be verified/);
    assert.match(summary, /1 check failed/);
    assert.match(summary, /1 passed/);
  });

  test('Runner.retryReview re-checks a set-aside draft without invoking the writer or changing draft text', async () => {
    const dir = tempDir('ui04');
    const inFile = join(dir, 'spec.md');
    writeFileSync(inFile, 'The algorithm must compute energy savings.\n');
    const store = Store.create({ folder: join(dir, 'P'), name: 'Retry-Review-Test', question: 'Check retry review', files: [inFile], coordinator: CLAUDE });
    const inId = store.project.steps.find((s) => s.file.includes('spec'))!.id;
    store.change([{
      do: 'add', id: 'draft',
      set: { name: 'Summary', goal: 'Summarize spec.', needs: [inId], checks: ['Covers energy savings'], worker: CODEX, checker: CLAUDE, minutes: 30, tries: 2, auto: false, format: 'md' },
    }]);
    const stepId = store.project.steps.find((s) => s.name === 'Summary')!.id;

    // Create a draft, record context, then set it aside (moves to tries[0])
    const originalText = '# Summary\n\nThe algorithm computes energy savings accurately.\n';
    finishDraft(store, stepId, originalText, [{ check: 'Covers energy savings', pass: false, reason: 'Spec document was not provided.', by: 'claude', model: CLAUDE.name }], { given: { name: CLAUDE.name, files: ['Summary.md'], pages: 0, of: 0 } });
    store.discard(stepId, 'Missing spec in reviewer context');

    assert.equal(store.project.attempts[stepId], undefined);
    assert.equal(store.project.tries?.[stepId]?.length, 1);
    assert.deepEqual(store.project.tries![stepId]![0]!.from, { [inId]: 1 });
    assert.deepEqual(store.project.tries![stepId]![0]!.given?.files, ['Summary.md']);

    // Retry review with stubbed agents: worker (codex) MUST NOT be called; only checker (claude) runs
    const called: string[] = [];
    const stub = { info: async () => { throw new Error('unused'); }, limits: async () => true };
    const agents: Agents = {
      codex: {
        ...stub,
        async work() { called.push('codex:work'); throw new Error('Writer must not run during retryReview'); },
        async ask() { called.push('codex:ask'); throw new Error('Writer must not run during retryReview'); },
      },
      claude: {
        ...stub,
        async work() { called.push('claude:work'); throw new Error('Unexpected work call'); },
        async ask() {
          called.push('claude:ask');
          return { checks: [{ id: 'check-1', pass: true, reason: 'Spec verified.', quote: '' }], unsupported: [] };
        },
      },
    };
    const runner = new Runner(agents);
    await runner.retryReview(store, stepId, 0);

    assert.ok(called.length >= 1, 'Checker should be invoked');
    assert.ok(called.every((c) => c === 'claude:ask'), `Only checker ask() should run, got: ${called.join(', ')}`);
    const restored = store.project.attempts[stepId] as Attempt | undefined;
    assert.ok(restored);
    assert.equal(restored.state, 'ready');
    assert.equal(store.draft(stepId), originalText);
    assert.equal(restored.results.find((r) => r.check === 'Covers energy savings')?.pass, true);
    assert.ok(restored.given?.files.some((f) => f.includes('spec')));
  });
});

describe('UI-05: All projects clear row status and single direct action', () => {
  test('distinguishes set-aside draft, complete with warnings, pending approval, and clean completion', () => {
    const d1 = tempDir('ui05-a');
    const f1 = join(d1, 'in.md');
    writeFileSync(f1, 'Input.\n');
    const s1 = Store.create({ folder: join(d1, 'P'), name: 'In-Progress-Proj', question: 'Q', files: [f1], coordinator: CLAUDE });
    const in1 = s1.project.steps[0]!.id;
    s1.change([{ do: 'add', id: 'code', set: { name: 'Experiment code', goal: 'Code it.', needs: [in1], checks: [], worker: CODEX, checker: GEMINI, minutes: 30, tries: 2, auto: false, format: 'code' } }]);
    const cid = s1.project.steps.find((s) => s.codes)!.id;
    (s1.project.tries ??= {})[cid] = [{ attempt: 'a1', no: 1, at: new Date().toISOString(), to: 1, model: CODEX.name, why: 'set-aside', sha: 'x', results: [] }];
    const card1: Card = { folder: s1.folder, name: s1.project.name, view: s1.view(), note: '' };
    const r1 = projectRowSummary(card1);
    assert.equal(r1.category, 'action-available');
    assert.equal(r1.badge, 'Draft set aside');
    assert.equal(r1.actionLabel, 'Review last attempt');
    assert.deepEqual(r1.target, { kind: 'step', stepId: cid, tab: 'doc' });

    const d2 = tempDir('ui05-b');
    const f2 = join(d2, 'in.md');
    writeFileSync(f2, 'Input.\n');
    const s2 = Store.create({ folder: join(d2, 'P'), name: 'Complete-Warn-Proj', question: 'Q', files: [f2], coordinator: CLAUDE });
    const in2 = s2.project.steps[0]!.id;
    s2.change([
      { do: 'add', id: 's1', set: { name: 'Background', goal: 'Write.', needs: [in2], checks: [], worker: CLAUDE, checker: null, minutes: 30, tries: 2, auto: false, format: 'md' } },
      { do: 'add', id: 's2', set: { name: 'Paper', goal: 'Write paper.', needs: [in2], checks: [], worker: CLAUDE, checker: null, minutes: 30, tries: 2, auto: false, format: 'tex' } },
    ]);
    for (const step of s2.project.steps.filter((x) => x.kind === 'agent')) {
      const hash = finishDraft(s2, step.id, 'An unsupported sentence.', [], { unsupported: ['An unsupported sentence.'] });
      s2.approve(step.id, hash);
    }
    const card2: Card = { folder: s2.folder, name: s2.project.name, view: s2.view(), note: '' };
    const r2 = projectRowSummary(card2);
    assert.equal(r2.category, 'action-available');
    assert.equal(r2.badge, 'Complete');
    assert.equal(r2.detail, '2 steps with warnings');
    assert.equal(r2.actionLabel, 'Review 2 steps with warnings');
    assert.deepEqual(r2.target, { kind: 'notices' });

    const d3 = tempDir('ui05-c');
    const f3 = join(d3, 'in.md');
    writeFileSync(f3, 'Input.\n');
    const s3 = Store.create({ folder: join(d3, 'P'), name: 'Needs-Approval-Proj', question: 'Q', files: [f3], coordinator: CLAUDE });
    const in3 = s3.project.steps[0]!.id;
    s3.change([{ do: 'add', id: 'bg', set: { name: 'Background', goal: 'Write.', needs: [in3], checks: [], worker: CLAUDE, checker: null, minutes: 30, tries: 2, auto: false, format: 'md' } }]);
    const bg3 = s3.project.steps.find((s) => s.kind === 'agent')!.id;
    finishDraft(s3, bg3, 'Draft ready.', []);
    const card3: Card = { folder: s3.folder, name: s3.project.name, view: s3.view(), note: '' };
    const r3 = projectRowSummary(card3);
    assert.equal(r3.category, 'needs-approval');
    assert.equal(r3.badge, 'Your approval');
    assert.equal(r3.actionLabel, 'Review draft');
  });
});

describe('UI-06: Remember step, tab, page, and scroll position per project', () => {
  test('stores and restores distinct reading places across project switches', () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => { map.set(k, v); },
    };
    const stepsA: Step[] = [{ id: 'meth', name: 'Research methodology', file: 'meth.md', kind: 'agent', needs: [], worker: CLAUDE }];
    const stepsB: Step[] = [{ id: 'deck', name: 'Slides', file: 'Slides.tex', kind: 'agent', needs: [], worker: CLAUDE, slides: true }];

    const openA = { kind: 'step' as const, id: 'meth', tab: 'doc' as const, how: 'why' as const, scroll: 480 };
    const openB = { kind: 'step' as const, id: 'deck', tab: 'doc' as const, how: 'pages' as const, slide: 7, scroll: 0 };

    savePlace('/proj/A', { open: openA, label: describePlace(openA, stepsA), at: 1000 }, storage);
    savePlace('/proj/B', { open: openB, label: describePlace(openB, stepsB), at: 2000 }, storage);

    const gotA = loadPlace('/proj/A', storage);
    const gotB = loadPlace('/proj/B', storage);
    assert.equal(gotA?.label, 'Research methodology → Evidence');
    assert.deepEqual(gotA?.open, openA);
    assert.equal(gotB?.label, 'Slides · slide 7');
    assert.deepEqual(gotB?.open, openB);

    clearPlace('/proj/A', storage);
    assert.equal(loadPlace('/proj/A', storage), null);
    assert.equal(loadPlace('/proj/B', storage)?.label, 'Slides · slide 7');
  });
});

describe('UI-07: Settings named project overrides and preset preview', () => {
  test('previewPreset lists every affected step before applying without mutating the project', () => {
    const dir = tempDir('ui07');
    const f = join(dir, 'in.md');
    writeFileSync(f, 'Input.\n');
    const store = Store.create({ folder: join(dir, 'P'), name: 'Preset-Target-Proj', question: 'Q', files: [f], coordinator: CLAUDE });
    const inId = store.project.steps[0]!.id;
    store.change([{
      do: 'add', id: 'code',
      set: { name: 'Experiment code', goal: 'Write code.', needs: [inId], checks: [], worker: CODEX, checker: CLAUDE, minutes: 30, tries: 2, auto: false, format: 'code' },
    }]);

    const prev = previewPreset(store.project, AGENTS, 'saving');
    assert.equal(prev.kind, 'saving');
    assert.equal(prev.rows.length, 2);
    assert.equal(prev.rows[0]!.label, 'Coordinator');
    assert.match(prev.rows[0]!.after, /Claude Haiku/);
    assert.equal(prev.rows[1]!.label, 'Experiment code');
    assert.match(prev.rows[1]!.after, /Codex Mini/);
    assert.equal(prev.changes.length, 1);

    assert.equal(store.project.coordinator?.model, CLAUDE.model);
    assert.equal(store.project.steps.find((s) => s.codes)?.worker?.model, CODEX.model);

    store.change(prev.changes);
    if (prev.coordinator) store.setCoordinator(prev.coordinator);
    assert.equal(previewPreset(store.project, AGENTS, 'saving').rows.length, 0);
  });
});

describe('UI-08 & UI-09: Specific deliverables, pending step actions, and explicit state badges', () => {
  test('completed project offers Open paper, Open slides, and View files', () => {
    const dir = tempDir('ui09');
    const f = join(dir, 'in.md');
    writeFileSync(f, 'Data.\n');
    const store = Store.create({ folder: join(dir, 'P'), name: 'Completed-Proj', question: 'Q', files: [f], coordinator: CLAUDE });
    const inId = store.project.steps[0]!.id;
    store.change([
      { do: 'add', id: 'paper', set: { name: 'Paper', goal: 'Write paper.', needs: [inId], checks: [], worker: CLAUDE, checker: null, minutes: 30, tries: 2, auto: false, format: 'tex' } },
      { do: 'add', id: 'slides', set: { name: 'Slides', goal: 'Make slides.', needs: ['paper'], checks: [], worker: CLAUDE, checker: null, minutes: 30, tries: 2, auto: false, format: 'deck' } },
    ]);
    for (const s of store.project.steps.filter((x) => x.kind === 'agent')) {
      const hash = finishDraft(store, s.id, '\\documentclass{article}\\begin{document}Hi\\end{document}', []);
      store.approve(s.id, hash);
    }
    const opened: string[] = [];
    let filesOpened = false;
    const st = status(store.view(), (id) => opened.push(id), noop, noop, () => { filesOpened = true; });
    assert.deepEqual(st.actions.map((a) => a.label), ['Open paper', 'Open slides', 'View files']);
    assert.equal(st.actions[0]!.main, true);
    st.actions[0]!.go();
    st.actions[1]!.go();
    st.actions[2]!.go();
    assert.equal(opened.length, 2);
    assert.equal(filesOpened, true);
  });

  test('startActionLabel produces specific verbs for every step type', () => {
    const base: Step = { id: 'x', name: 'Step', file: 'x.md', kind: 'agent', needs: [], worker: CODEX };
    assert.equal(startActionLabel({ ...base, codes: true }), 'Generate code draft');
    assert.equal(startActionLabel({ ...base, finds: true }), 'Search sources');
    assert.equal(startActionLabel({ ...base, picks: true }), 'Generate options');
    assert.equal(startActionLabel({ ...base, runs: true }), 'Run experiment');
    assert.equal(startActionLabel(base, true), 'Generate new draft');
    assert.equal(startActionLabel(base, false), 'Generate draft');
  });

  test('nodeBadge provides explicit state badges for all node states', () => {
    const step: Step = { id: 'p', name: 'Research plan', file: 'plan.md', kind: 'agent', needs: [], worker: CLAUDE };
    const inp: Step = { id: 'q', name: 'Question', file: 'q.md', kind: 'you', needs: [] };
    assert.equal(nodeBadge(step, 'accepted', {}).label, 'Approved');
    assert.equal(nodeBadge(inp, 'accepted', {}).label, 'Input ready');
    assert.equal(nodeBadge(step, 'needs-you', {}).label, 'Needs approval');
    assert.equal(nodeBadge(step, 'waiting', { histLabel: 'Draft set aside' }).label, 'Draft set aside');
  });
});

describe('UI-10, UI-11, UI-12: Approval mode, past-tense activity, next-step team, and safe UI controls', () => {
  test('pastTense converts completed present-tense events and preserves live ones', () => {
    assert.equal(pastTense('Codex is writing Experiment code', false), 'Codex wrote Experiment code');
    assert.equal(pastTense('Writing Experiment code', false), 'Drafted Experiment code');
    assert.equal(pastTense('Checking Background', false), 'Checked Background');
    assert.equal(pastTense('Codex is writing Experiment code', true), 'Codex is writing Experiment code');
  });

  test('teamBreakdown separates Next step team from Past contributors', () => {
    const dir = tempDir('ui11');
    const f = join(dir, 'in.md');
    writeFileSync(f, 'Input.\n');
    const store = Store.create({ folder: join(dir, 'P'), name: 'Team-Test', question: 'Q', files: [f], coordinator: CLAUDE });
    const inId = store.project.steps[0]!.id;
    store.change([
      { do: 'add', id: 's1', set: { name: 'Proposal', goal: 'Draft.', needs: [inId], checks: [], worker: CLAUDE, checker: null, minutes: 30, tries: 2, auto: false, format: 'md' } },
      { do: 'add', id: 's2', set: { name: 'Experiment code', goal: 'Code.', needs: ['s1'], checks: [], worker: CODEX, checker: GEMINI, minutes: 30, tries: 2, auto: false, format: 'code' } },
    ]);
    const s1Id = store.project.steps.find((s) => s.name === 'Proposal')!.id;
    const sha1 = finishDraft(store, s1Id, 'Done.', []);
    store.approve(s1Id, sha1);

    const { nextStep, nextTeam, pastTeam } = teamBreakdown(store.view());
    assert.equal(nextStep?.name, 'Experiment code');
    assert.deepEqual(nextTeam.map((m) => `${m.name}: ${m.what}`), ['Codex GPT-5: writes', 'Gemini Pro: checks']);
    assert.deepEqual(pastTeam.map((m) => m.name), ['Claude Sonnet']);
  });

  test('source verification of UI-10 (Manual approval) and UI-12 (Conversation label, Escape, safe removal)', () => {
    const appSrc = readFileSync(join(import.meta.dirname, '../src/ui/App.tsx'), 'utf8');
    const chatSrc = readFileSync(join(import.meta.dirname, '../src/ui/Chat.tsx'), 'utf8');
    const sheetSrc = readFileSync(join(import.meta.dirname, '../src/ui/Sheet.tsx'), 'utf8');
    const leaveSrc = readFileSync(join(import.meta.dirname, '../src/ui/Leave.tsx'), 'utf8');
    const pilotSrc = readFileSync(join(import.meta.dirname, '../src/ui/Pilot.tsx'), 'utf8');

    assert.match(appSrc, /Manual approval/);
    assert.match(appSrc, /Change approval mode/);
    assert.match(pilotSrc, /What can advance automatically/);
    assert.match(pilotSrc, /What always waits for you/);
    assert.match(chatSrc, /<span>Conversation<\/span>/);
    assert.match(appSrc, /e\.key !== 'Escape'/);
    assert.match(sheetSrc, /Remove step from plan/);
    assert.ok(!sheetSrc.includes('bin-it'), 'Remove trash icon should not sit in Sheet close/expand bar');
    assert.match(leaveSrc, /Remove from project list only \(keep files on disk\)/);
  });
});

describe('Additional manual-testing regressions: highlighting, Checks scope, narrow layouts, and sticky flag controls', () => {
  test('findWordSpan respects numeric token boundaries so p95 and GPT-6.3-Astra are never highlighted for 95 or 6.3', () => {
    const t1 = 'For p95 latency, the drop was 95% relative to baseline.';
    const s1 = findWordSpan(t1, '95')!;
    assert.ok(s1);
    assert.equal(t1.slice(s1[0], s1[1]), '95');
    assert.equal(t1.slice(s1[0] - 1, s1[1] + 1), ' 95%');

    const t2 = 'Codex GPT-6.3-Astra reduced p99 latency by 6.3 ms.';
    const s2 = findWordSpan(t2, '6.3')!;
    assert.ok(s2);
    assert.equal(t2.slice(s2[0], s2[1]), '6.3');
    assert.equal(t2.slice(s2[0] - 3, s2[1] + 3), 'by 6.3 ms');
  });

  test('checkDisplayTitle and checkScopeNote clarify scope differences between Checks and Evidence warnings', () => {
    const numRes: Result = { check: NUMBERS, by: 'program', pass: true, reason: 'All 4 numbers were found.' };
    const quoteRes: Result = { check: QUOTES, by: 'program', pass: true, reason: '1 quote was found.' };
    assert.equal(checkDisplayTitle(numRes), 'Reported numbers match program outputs or inputs');
    assert.equal(checkDisplayTitle(quoteRes), 'Cited quotes match their named files');

    const numNote = checkScopeNote(numRes, { sentences: 0, numbers: 2, quotes: 0, total: 2 });
    assert.ok(numNote && /Evidence still flags 2 numbers/.test(numNote));
    const quoteNote = checkScopeNote(quoteRes, { sentences: 0, numbers: 0, quotes: 1, total: 1 });
    assert.ok(quoteNote && /Evidence still flags 1 quote/.test(quoteNote));
    assert.equal(checkScopeNote(numRes, { sentences: 0, numbers: 0, quotes: 0, total: 0 }), null);
  });

  test('narrow (800px) and wide (1400px) Settings model picker and Weave band layouts remain readable without mid-word fragmentation', () => {
    const screensCss = readFileSync(join(import.meta.dirname, '../src/ui/screens.css'), 'utf8');
    const weaveCss = readFileSync(join(import.meta.dirname, '../src/ui/weave.css'), 'utf8');
    const fieldsSrc = readFileSync(join(import.meta.dirname, '../src/ui/fields.tsx'), 'utf8');

    // Settings > Agents and models: wide keeps 2-column picker, <=1080px (including 800px) stacks model & effort selects cleanly + exposes full values via title
    assert.match(screensCss, /@media \(max-width: 1080px\)[^}]*\.models \.mp \{[^}]*grid-template-columns: 8px minmax\(0, 1fr\)/);
    assert.match(fieldsSrc, /title=\{value \? value\.name : 'Nobody'\}/);
    assert.match(fieldsSrc, /title=\{EFFORT\[value\.effort\] \?\? value\.effort\}/);

    // Sticky Evidence flag navigation bar stays visible while scrolling flagged passages
    assert.match(screensCss, /\.flag-bar \{[^}]*position: sticky;/);
    assert.match(screensCss, /\.ev \{[^}]*scroll-margin-top:/);

    // Narrow (~800px) Weave / top band guarantees >=108px per column via horizontal scroll fallback and refuses mid-word breaks
    assert.match(weaveCss, /\.wv \{[^}]*min-width: calc\(11600px \/ var\(--g\)\)/);
    assert.match(weaveCss, /\.band \.wv \{[^}]*min-width: calc\(10800px \/ var\(--g\)\)/);
    assert.match(weaveCss, /\.nd > b \{[^}]*overflow-wrap: normal;/);
    assert.match(weaveCss, /\.band \.nd > b \{[^}]*overflow-wrap: normal;/);

    // Verify 9-column pipeline at 800px desktop width gets >=108px per column in band and >=116px in full weave
    const steps: Step[] = [
      { id: 'q', name: 'Question', file: 'q.md', kind: 'you', needs: [] },
      { id: 'hw', name: 'Hardware', file: 'hw.md', kind: 'you', needs: [] },
      { id: 'bg', name: 'Background', file: 'bg.md', kind: 'agent', needs: ['q'], worker: CLAUDE },
      { id: 'br', name: 'Brainstorm', file: 'br.md', kind: 'agent', needs: ['bg'], worker: CLAUDE },
      { id: 'pl', name: 'Plan', file: 'pl.md', kind: 'agent', needs: ['br', 'hw'], worker: CLAUDE },
      { id: 'cd', name: 'Code', file: 'cd.py', kind: 'agent', needs: ['pl', 'hw'], worker: CODEX, codes: true },
      { id: 'ex', name: 'Experiment', file: 'ex.md', kind: 'agent', needs: ['cd', 'pl'], worker: CODEX, runs: true },
      { id: 'pa', name: 'Paper', file: 'pa.tex', kind: 'agent', needs: ['ex', 'bg'], worker: CLAUDE },
      { id: 'sl', name: 'Slides', file: 'sl.tex', kind: 'agent', needs: ['pa'], worker: CLAUDE, slides: true },
    ];
    const w = weave(steps, true);
    const bandWidthAt800 = Math.max(800 - 60, 10800 / w.gap);
    const bandColPx = bandWidthAt800 * (w.gap / 100);
    const fullWidthAt800 = Math.max(800 - 84, 11600 / w.gap);
    const fullColPx = fullWidthAt800 * (w.gap / 100);
    assert.ok(bandColPx >= 107.9, `Expected >=108px per band column at 800px width, got ${bandColPx.toFixed(1)}px`);
    assert.ok(fullColPx >= 115.9, `Expected >=116px per full weave column at 800px width, got ${fullColPx.toFixed(1)}px`);
    // Wide layout (1400px) fits comfortably without forcing unnecessary overflow
    const wideColPx = (1400 - 84) * (w.gap / 100);
    assert.ok(wideColPx >= 140, `Expected wide layout column width >=140px, got ${wideColPx.toFixed(1)}px`);

    // Research plan > Plan: tables span full width and scroll horizontally without mid-word header breaks
    assert.match(screensCss, /\.parts > \.pane:has\(table\) \{ grid-column: 1 \/ -1; \}/);
    assert.match(screensCss, /\.parts \.doc table, \.as-table \.doc table \{[^}]*overflow-x: auto; overflow-wrap: normal;/);
    assert.match(screensCss, /\.parts \.doc th, \.as-table \.doc th \{ white-space: nowrap; \}/);
  });

  test('Add a step that uses this enforces the dependency in draftStep and shows the source step in Editor', async () => {
    const dir = tempDir('using-step');
    const hw = join(dir, 'Hardware.md');
    writeFileSync(hw, 'Example H100 cluster node.\n');
    const store = Store.create({ folder: join(dir, 'P'), name: 'Using-Test', question: 'Q', files: [hw], coordinator: CLAUDE });
    const hwId = store.project.steps.find((s) => s.name === 'Hardware')!.id;
    const known: AgentInfo[] = [
      { provider: 'claude', ok: true, note: '', models: [{ id: CLAUDE.model, name: CLAUDE.name, about: '', efforts: ['low', 'medium'], effort: 'medium' }] },
      { provider: 'codex', ok: true, note: '', models: [{ id: CODEX.model, name: CODEX.name, about: '', efforts: ['low', 'medium'], effort: 'medium' }] },
    ];
    const stub = { info: async () => { throw new Error('unused'); }, limits: async () => true };
    const agents: Agents = {
      claude: {
        ...stub,
        async work() { throw new Error('unused'); },
        async ask() {
          // Even if the model omits hwId from needs, draftStep must still enforce `using`.
          return { step: { name: 'Benchmarks', goal: 'Design a benchmark suite.', format: 'md', needs: [], checks: ['Fits constraints'] }, used_by: [], note: 'Created.' };
        },
      },
      codex: { ...stub, async work() { throw new Error('unused'); }, async ask() { throw new Error('unused'); } },
    };
    const drafted = await draftStep(agents, store, known, { coordinator: CLAUDE, worker: CLAUDE, checker: CODEX }, { words: 'Design a benchmark suite', now: null, using: hwId }, new AbortController().signal);
    assert.ok(drafted.set.needs.includes(hwId), `Expected drafted step needs to include ${hwId}, got ${JSON.stringify(drafted.set.needs)}`);

    const editorSrc = readFileSync(join(import.meta.dirname, '../src/ui/Editor.tsx'), 'utf8');
    assert.match(editorSrc, /Add a step using \$\{sourceStep\.name\}/);
    assert.match(editorSrc, /using-banner/);
    assert.match(editorSrc, /automatically open \{sourceStep\.name\}/);
  });

  test('standalonePythonNote accurately detects third-party imports (e.g. matplotlib) vs standard Python 3', () => {
    const stdProg = 'import csv, math\nfrom pathlib import Path\nfrom trellis import value\n';
    const mplProg = 'import numpy as np\nimport matplotlib.pyplot as plt\nfrom trellis import figure, value\n';
    assert.deepEqual(pythonThirdPartyImports([stdProg]), []);
    assert.deepEqual(pythonThirdPartyImports([mplProg, stdProg]), ['matplotlib', 'numpy']);
    assert.equal(
      standalonePythonNote({ single: false, programs: [stdProg, stdProg] }),
      'Both programs and trellis.py are saved in the project folder. They run without Trellis in standard Python 3.',
    );
    assert.equal(
      standalonePythonNote({ single: false, programs: [mplProg, stdProg] }),
      'Both programs and trellis.py are saved in the project folder. They run without Trellis in Python 3 once their required packages are installed (matplotlib, numpy).',
    );
    assert.equal(
      standalonePythonNote({ single: true, programs: ['import matplotlib.pyplot as plt\n'] }),
      'The program and trellis.py are saved in the project folder. It runs without Trellis in Python 3 once its required package is installed (matplotlib).',
    );
  });

  test('UI simplification: step overflow removes wide duplication, single Evidence flag uses one jump control, top-bar Open project is labeled', () => {
    // Wide step header shows inline Show/Edit/Change models; overflow menu keeps only Remove step from plan
    assert.deepEqual(stepOverflowActions({ compact: false, canShow: true, canEdit: true, canModels: true }), ['remove']);
    // Compact step header moves Show/Edit/Change models into overflow menu so every action remains accessible
    assert.deepEqual(stepOverflowActions({ compact: true, canShow: true, canEdit: true, canModels: true }), ['show', 'edit', 'models', 'remove']);
    assert.deepEqual(stepOverflowActions({ compact: true, canShow: false, canEdit: true, canModels: false }), ['edit', 'remove']);

    const evidenceSrc = readFileSync(join(import.meta.dirname, '../src/ui/Evidence.tsx'), 'utf8');
    assert.match(evidenceSrc, /count === 1[\s\S]*Jump to flag[\s\S]*Show flag/);
    assert.match(evidenceSrc, /Previous flag/);
    assert.match(evidenceSrc, /Next flag/);

    const appSrc = readFileSync(join(import.meta.dirname, '../src/ui/App.tsx'), 'utf8');
    assert.match(appSrc, /aria-label="Open project from folder" title="Open another project folder"/);
    assert.match(appSrc, /<span>Open project<\/span>/);
  });

  test('overview visual refinements: hover/focus path highlight, title/status hierarchy, and accessible secondary activity/contributor panels', () => {
    const steps: Step[] = [
      { id: 'q', name: 'Question', file: 'q.md', kind: 'you', needs: [] },
      { id: 'hw', name: 'Hardware', file: 'hw.md', kind: 'you', needs: [] },
      { id: 'bg', name: 'Background', file: 'bg.md', kind: 'agent', needs: ['q'], worker: CLAUDE },
      { id: 'pl', name: 'Plan', file: 'pl.md', kind: 'agent', needs: ['bg', 'hw'], worker: CLAUDE },
      { id: 'ex', name: 'Experiment', file: 'ex.md', kind: 'agent', needs: ['pl'], worker: CODEX },
    ];
    assert.deepEqual([...connectedSteps(steps, 'pl')].sort(), ['bg', 'ex', 'hw', 'pl']);
    assert.deepEqual([...connectedSteps(steps, 'q')].sort(), ['bg', 'q']);
    assert.equal(connectedSteps(steps, null).size, 0);

    const weaveSrc = readFileSync(join(import.meta.dirname, '../src/ui/Weave.tsx'), 'utf8');
    const weaveCss = readFileSync(join(import.meta.dirname, '../src/ui/weave.css'), 'utf8');
    const appSrc = readFileSync(join(import.meta.dirname, '../src/ui/App.tsx'), 'utf8');
    const screensCss = readFileSync(join(import.meta.dirname, '../src/ui/screens.css'), 'utf8');

    // (1) Idle de-emphasis + focused/hovered path highlighting (stroke width + opacity, not color alone)
    assert.match(weaveSrc, /onMouseEnter=\{.*setFocusId\(n\.id\)/);
    assert.match(weaveSrc, /onFocus=\{.*setFocusId\(n\.id\)/);
    assert.match(weaveCss, /\.st \.th \{[^}]*opacity: \.76;/);
    assert.match(weaveCss, /\.st\.hi \.th \{[^}]*opacity: 1; stroke-width: 2\.25;/);
    assert.match(weaveCss, /\.nd\.hi > i \{[^}]*box-shadow:/);

    // (2) Title / status hierarchy with restrained accents
    assert.match(appSrc, /className="meta-progress"/);
    assert.match(appSrc, /className="meta-pill warn-pill"/);
    assert.match(screensCss, /\.goalrow h1 \{[^}]*font-size: 28px;/);

    // (3) Accessible secondary panels for Latest activity and Contributors with Escape dismissal
    assert.match(appSrc, /aria-expanded=\{drawer === 'latest'\} aria-controls="panel-latest"/);
    assert.match(appSrc, /aria-expanded=\{drawer === 'team'\} aria-controls="panel-team"/);
    assert.match(appSrc, /id="panel-latest" className="foot-panel" role="region" aria-label="Latest activity"/);
    assert.match(appSrc, /id="panel-team" className="foot-panel" role="region" aria-label="Contributors"/);
    assert.match(appSrc, /if \(drawer\) \{ e\.preventDefault\(\); setDrawer\(null\); return; \}/);
  });

  test('collapsible mini-Weave preference, auto-expand on ripple/preview, keyboard access, and retained step navigation', () => {
    const map = new Map<string, string>();
    const storage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } };

    // Defaults collapsed on step pages to give content more focus room
    assert.equal(readMiniWeavePref(storage), false);
    assert.equal(miniWeaveVisible({ open: false, hasPreview: false, hasRipple: false }), false);
    // Auto-expands during plan preview or If-changed ripple even when collapsed
    assert.equal(miniWeaveVisible({ open: false, hasPreview: true, hasRipple: false }), true);
    assert.equal(miniWeaveVisible({ open: false, hasPreview: false, hasRipple: true }), true);
    // Persists user expand/collapse choice cleanly
    writeMiniWeavePref(true, storage);
    assert.equal(map.get(MINI_WEAVE_KEY), 'open');
    assert.equal(readMiniWeavePref(storage), true);
    writeMiniWeavePref(false, storage);
    assert.equal(readMiniWeavePref(storage), false);

    // UI source exposes keyboard-accessible toggle, retained navigation, and responsive rules
    const appSrc = readFileSync(join(import.meta.dirname, '../src/ui/App.tsx'), 'utf8');
    const screensCss = readFileSync(join(import.meta.dirname, '../src/ui/screens.css'), 'utf8');
    assert.match(appSrc, /aria-expanded=\{showMiniWeave\}/);
    assert.match(appSrc, /aria-controls="mini-weave-panel"/);
    assert.match(appSrc, /Hide pipeline map/);
    assert.match(appSrc, /Show pipeline map/);
    assert.match(appSrc, /aria-label="Adjacent steps"/);
    assert.match(screensCss, /\.band-bar\s*\{/);
    assert.match(screensCss, /@media \(max-width: 860px\)\s*\{[^}]*\.band-bar/);
    assert.match(screensCss, /\.band-step-btn\s*\{/);
  });

  test('coordinator footer distinguishes another step status from the currently open step and offers direct jump', () => {
    const dir = tempDir('coord-scope');
    const store = Store.create({ folder: join(dir, 'P'), name: 'GPU-Power-Study', question: 'Q', files: [], coordinator: CLAUDE });
    store.change([
      { do: 'add', id: 'ideas', set: { name: 'Research ideas', goal: 'Propose ideas', needs: ['question'], checks: ['Clear'], worker: CLAUDE, checker: CODEX, minutes: 10, tries: 1, auto: false, format: 'md' } },
      { do: 'add', id: 'code', set: { name: 'Experiment code', goal: 'Write code', needs: ['research-ideas'], checks: ['Clear'], worker: CLAUDE, checker: CODEX, minutes: 10, tries: 1, auto: false, format: 'code' } },
    ]);
    const hIdeas = finishDraft(store, 'research-ideas', '# Ideas\nIdea 1.\n', [{ check: 'Clear', by: 'codex', pass: true, reason: 'ok' }]);
    store.approve('research-ideas', hIdeas);

    // Stop Experiment code ("You stopped this.") while Research ideas is Approved
    const aCode = store.begin('experiment-code');
    store.update(aCode, { state: 'stopped', endedAt: new Date().toISOString(), note: 'You stopped this.' });

    const view = store.view();
    assert.equal(view.states['research-ideas'], 'accepted');
    assert.equal(view.states['experiment-code'], 'stopped');

    const st = status(view, () => {}, () => {}, () => {});
    assert.match(st.text, /Experiment code: You stopped this\./);
    assert.equal(st.stepId, 'experiment-code');
    assert.equal(st.stepName, 'Experiment code');

    // Viewing Research ideas (Approved) while coordinator reports Experiment code (Stopped)
    const otherScope = coordinatorNoticeScope({ hasSheet: true, openStepId: 'research-ideas', statusStepId: st.stepId, statusStepName: st.stepName });
    assert.equal(otherScope.scope, 'other-step');
    assert.equal(otherScope.badge, 'Elsewhere in project');
    assert.equal(otherScope.jumpStepId, 'experiment-code');
    assert.equal(otherScope.jumpLabel, 'Open Experiment code');

    // Viewing Experiment code itself -> scoped to This step without redundant jump
    const sameScope = coordinatorNoticeScope({ hasSheet: true, openStepId: 'experiment-code', statusStepId: st.stepId, statusStepName: st.stepName });
    assert.equal(sameScope.scope, 'current-step');
    assert.equal(sameScope.badge, 'This step');
    assert.equal(sameScope.jumpStepId, null);

    // Project-wide status with sheet open -> Project status
    const projScope = coordinatorNoticeScope({ hasSheet: true, openStepId: 'research-ideas', statusStepId: undefined, statusStepName: undefined });
    assert.equal(projScope.scope, 'project');
    assert.equal(projScope.badge, 'Project status');

    // Overview -> no redundant scope pill
    const overviewScope = coordinatorNoticeScope({ hasSheet: false, openStepId: null, statusStepId: st.stepId, statusStepName: st.stepName });
    assert.equal(overviewScope.scope, 'overview');
    assert.equal(overviewScope.badge, null);

    // App renders scope badge and direct jump button on open sheets
    const appSrc = readFileSync(join(import.meta.dirname, '../src/ui/App.tsx'), 'utf8');
    assert.match(appSrc, /coord-scope scope-\$\{noticeScope\.scope\}/);
    assert.match(appSrc, /coord-jump/);
  });

  test('warning summaries consistently label affected steps rather than individual flags across overview, status, All projects, and drill-down', () => {
    assert.equal(warningStepsText(1), '1 step with warnings');
    assert.equal(warningStepsText(7), '7 steps with warnings');

    // Fixture with 7 affected steps holding multiple individual flags + 1 approved exception
    const dir = tempDir('warn-steps');
    const store = Store.create({ folder: join(dir, 'P'), name: 'Cluster-DVFS-Sample', question: 'Q', files: [], coordinator: CLAUDE });
    const stepNames = ['Background', 'Brainstorm', 'Research plan', 'Experiment', 'Results', 'Paper', 'Slides'];
    let prev = 'question';
    for (const [idx, nm] of stepNames.entries()) {
      store.change([{ do: 'add', id: `s${idx + 1}`, set: { name: nm, goal: nm, needs: [prev], checks: ['Ok'], worker: CLAUDE, checker: CODEX, minutes: 10, tries: 1, auto: false, format: 'md' } }]);
      const realId = store.project.steps.at(-1)!.id;
      const body = `Unverified ${111 + idx}.5 and ${222 + idx}.5 and ${333 + idx}.5.\n`;
      const pass = idx !== 0;
      const h = finishDraft(store, realId, body, [{ check: 'Ok', by: 'codex', pass, reason: pass ? 'ok' : 'override test' }], idx < 2 ? { unsupported: ['Unsourced sentence.'] } : {});
      store.approve(realId, h, pass ? '' : 'Accepted for fixture');
      prev = realId;
    }

    const view = store.view();
    const warnNotices = notices(view.project, view.flags).filter((n) => n.kind === 'warning');
    assert.equal(warnNotices.length, 7);
    const totalFlags = warnNotices.reduce((sum, n) => sum + (n.flags?.total ?? 0), 0);
    assert.ok(totalFlags > 7, `Expected more individual flags than affected steps, got ${totalFlags}`);

    const st = status(view, () => {}, () => {}, () => {});
    assert.match(st.text, /7 steps with warnings/);
    assert.match(st.text, /1 approved exception/);
    assert.doesNotMatch(st.text, /7 open warnings|\b7 warnings\b/);

    const row = projectRowSummary({ folder: store.folder, name: 'Cluster-DVFS-Sample', view, note: '' });
    assert.equal(row.detail, '7 steps with warnings · 1 approved exception');
    assert.equal(row.actionLabel, 'Review 7 steps with warnings');

    // UI source check: overview pill and Warnings & exceptions sheet both use warningStepsText
    const appSrc = readFileSync(join(import.meta.dirname, '../src/ui/App.tsx'), 'utf8');
    const triesSrc = readFileSync(join(import.meta.dirname, '../src/ui/Tries.tsx'), 'utf8');
    assert.doesNotMatch(appSrc, /open \{openWarnings\.length === 1 \? 'warning' : 'warnings'\}/);
    assert.match(appSrc, /warningStepsText\(openWarnings\.length\)/);
    assert.match(triesSrc, /warningStepsText\(openWarnings\.length\)/);

    // Body/metadata readability improvements honor saved zoom/motion/font tokens
    const baseCss = readFileSync(join(import.meta.dirname, '../src/ui/base.css'), 'utf8');
    const screensCss = readFileSync(join(import.meta.dirname, '../src/ui/screens.css'), 'utf8');
    assert.match(baseCss, /font: 14\.5px\/1\.55 var\(--ui\)/);
    assert.match(baseCss, /calc\(100dvh \/ var\(--zoom, 1\)\)/);
    assert.match(baseCss, /prefers-reduced-motion: reduce/);
    assert.match(baseCss, /\[data-motion=off\]/);
    assert.match(screensCss, /\.doc \{ font-family: var\(--read\); font-size: 15\.5px; line-height: 1\.66;/);
  });
});
