// Fixture and mock tests for the AI-designed editable Slides alternative (*.slides.json)
// alongside the retained LaTeX Beamer option (*.tex). Never calls live models or touches user projects.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import type { Agents } from '../src/agents/agent.ts';
import { evidence, flagCounts } from '../src/engine/evidence.ts';
import { Store } from '../src/engine/project.ts';
import { Runner } from '../src/engine/run.ts';
import { amend, apply, settingsOf } from '../src/shared/plan.ts';
import { BOUNDED_EDIT } from '../src/shared/revision.ts';
import { checkSlideDeck, DECK_VALID, deckToHtml, deckToMarkdown, formatSlideDeck, parseSlideDeck, type SlideDeck } from '../src/shared/slides.ts';
import { isSlideDeck, isTex, type Choice } from '../src/shared/types.ts';

const CLAUDE: Choice = { provider: 'claude', model: 'claude-test', name: 'Claude Test', effort: 'medium' };
const CODEX: Choice = { provider: 'codex', model: 'codex-test', name: 'Codex Test', effort: 'medium' };
const dirs: string[] = [];
const fresh = (tag: string) => { const d = mkdtempSync(join(tmpdir(), `trellis-slides-${tag}-`)); dirs.push(d); return d; };
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

const SAMPLE_DECK: SlideDeck = {
  title: 'DVFS Power Efficiency',
  subtitle: 'Measured results on H100',
  theme: 'linen',
  slides: [
    { id: 'slide-1', layout: 'title', title: 'DVFS Power Efficiency', subtitle: 'Idle clock control during tool waits' },
    { id: 'slide-2', layout: 'metrics', title: 'Headline Results', metrics: [{ label: 'Baseline energy', value: '142.5 J' }, { label: 'DVFS energy', value: '118.2 J' }], citations: ['Notes.md'] },
    { id: 'slide-3', layout: 'bullets', title: 'Key Findings', points: ['"clock scaling saves energy" [Notes.md]', 'Unverified extra claim of 33.7%.'], notes: 'Mention p95 latency stability.' },
  ],
};

describe('AI-designed editable Slides alongside retained LaTeX Beamer option', () => {
  test('both LaTeX slides (deck) and editable slides (slides) coexist cleanly in plan schema and settingsOf', () => {
    const base = [{ id: 'notes', name: 'Notes', file: 'Notes.md', kind: 'you' as const, needs: [] }];
    const steps = apply(base, [
      { do: 'add', id: 'tex-slides', set: { name: 'Beamer Slides', goal: 'Make PDF slides.', needs: ['notes'], checks: [], worker: CLAUDE, checker: null, minutes: 20, tries: 2, auto: false, format: 'deck' } },
      { do: 'add', id: 'ai-slides', set: { name: 'Editable Slides', goal: 'Make editable slides.', needs: ['notes'], checks: [], worker: CLAUDE, checker: null, minutes: 20, tries: 2, auto: false, format: 'slides' } },
    ]);
    const beamer = steps.find((s) => s.name === 'Beamer Slides')!;
    const editable = steps.find((s) => s.name === 'Editable Slides')!;
    assert.ok(isTex(beamer.file) && beamer.slides);
    assert.ok(isSlideDeck(editable.file) && editable.slides);
    assert.equal(settingsOf(beamer).format, 'deck');
    assert.equal(settingsOf(editable).format, 'slides');
  });

  test('parseSlideDeck, checkSlideDeck, deckToMarkdown, and deckToHtml handle structured slides cleanly', () => {
    const json = formatSlideDeck(SAMPLE_DECK);
    const parsed = parseSlideDeck(json)!;
    assert.equal(parsed.slides.length, 3);
    assert.equal(checkSlideDeck(json).pass, true);
    assert.equal(checkSlideDeck('not json').pass, false);

    const md = deckToMarkdown(parsed);
    assert.match(md, /## Slide 2: Headline Results/);
    assert.match(md, /142\.5 J/);

    const html = deckToHtml(parsed);
    assert.match(html, /<!doctype html>/i);
    assert.match(html, /DVFS Power Efficiency/);
    assert.match(html, /142\.5 J/);
    assert.match(html, /@media print/);
  });

  test('Runner generates, checks, audits in Evidence, allows inline saveDeck edits, and supports bounded revision without Tectonic', async () => {
    const dir = fresh('flow');
    const notes = join(dir, 'Notes.md');
    writeFileSync(notes, 'Baseline energy was 142.5 J and DVFS energy was 118.2 J. Researchers wrote "clock scaling saves energy".\n');
    const store = Store.create({ folder: join(dir, 'P'), name: 'Slides-Proj', question: 'Q', files: [notes], coordinator: CLAUDE });
    const inId = store.project.steps.find((s) => s.name === 'Notes')!.id;
    store.change([{ do: 'add', id: 'slides', set: { name: 'Talk Slides', goal: 'Design a 3-slide talk.', needs: [inId], checks: ['Clear slides'], worker: CLAUDE, checker: CODEX, minutes: 10, tries: 2, auto: false, format: 'slides' } }]);
    const slidesId = store.project.steps.find((s) => s.name === 'Talk Slides')!.id;

    let revMode = false;
    const stub = { info: async () => { throw new Error('unused'); }, limits: async () => true };
    const agents: Agents = {
      claude: {
        ...stub,
        async ask() {
          if (!revMode) return { document: formatSlideDeck(SAMPLE_DECK), remarks: '' };
          const updated: SlideDeck = {
            ...SAMPLE_DECK, title: 'Edited',
            slides: SAMPLE_DECK.slides.map((s, i) => (i === 1 ? { ...s, title: 'Headline Power Results' } : s)),
          };
          return { document: formatSlideDeck(updated), remarks: '' };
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
    await runner.start(store, slidesId);

    const a = store.project.attempts[slidesId]!;
    assert.equal(a.state, 'ready');
    assert.ok(a.results.find((r) => r.check === DECK_VALID)?.pass);
    assert.ok(a.files?.['slides.html'], 'Standalone HTML presentation should be saved with the deck');
    assert.equal(store.versions(slidesId).length, 0, 'Unapproved draft must wait for user approval');

    // Evidence audits structured slides for quotes and numbers
    const ev = evidence(store, slidesId, 'draft')!;
    const marks = ev.blocks.flatMap((b) => b.marks).map((m) => [m.kind, m.words]);
    assert.ok(marks.some(([k, w]) => k === 'sourced' && w === '142.5'));
    assert.ok(marks.some(([k, w]) => k === 'sourced' && w === '118.2'));
    assert.ok(marks.some(([k, w]) => k === 'sourced' && w === 'clock scaling saves energy'));
    assert.ok(marks.some(([k, w]) => k === 'unverified' && w === '33.7'));
    assert.equal(flagCounts(ev).numbers, 1);

    // Inline edits must retire all previous verdicts, including a review in flight.
    const firstText = store.draft(slidesId);
    store.saveDeck(slidesId, formatSlideDeck({ ...SAMPLE_DECK, title: 'Edited' }), a.sha);
    const editedDraft = store.project.attempts[slidesId]!;
    assert.notEqual(editedDraft.id, a.id);
    assert.equal(editedDraft.given, undefined);
    assert.equal(editedDraft.unsupported, undefined);
    assert.equal(editedDraft.results.length, 1);
    assert.equal(editedDraft.results[0]!.pass, false);
    assert.throws(() => store.saveDeck(slidesId, firstText, a.sha), /not the draft/);
    assert.throws(() => store.approve(slidesId, editedDraft.sha!), /Say why/);
    assert.equal(Store.open(store.folder).tried(slidesId, 0).before, firstText);
    await runner.retryReview(store, slidesId);
    const reviewed = store.project.attempts[slidesId]!;
    assert.equal(reviewed.sha, editedDraft.sha);
    assert.ok(reviewed.results.some((r) => r.by === 'codex' && r.pass));
    store.approve(slidesId, reviewed.sha!);
    assert.equal(store.versions(slidesId).length, 1);
    const v1 = store.read(slidesId, 1);

    // Inline user edit via saveDeck creates v2 (by: 'you') while preserving v1 intact
    const edited = formatSlideDeck({ ...SAMPLE_DECK, theme: 'ink' });
    store.saveDeck(slidesId, edited);
    assert.equal(store.versions(slidesId).length, 2);
    assert.equal(store.versions(slidesId)[1]!.by, 'you');
    assert.equal(store.read(slidesId, 1), v1);
    assert.equal(parseSlideDeck(store.read(slidesId, 2))!.theme, 'ink');

    // Restore v1, then run a strictly bounded marked-region revision on Slide 2 only
    store.restore(slidesId, 1);
    revMode = true;
    runner.revise(store, slidesId, 'Make slide 2 title more specific', { kind: 'region', page: 2, label: 'Headline Results', region: { x: 0.05, y: 0.05, w: 0.9, h: 0.2 }, version: 3 });
    while (runner.busy) await new Promise((r) => setTimeout(r, 10));
    const revDraft = store.project.attempts[slidesId]!;
    assert.equal(revDraft.state, 'ready');
    assert.ok(revDraft.results.find((r) => r.check === BOUNDED_EDIT)?.pass);
    assert.equal(parseSlideDeck(store.draft(slidesId))!.slides[1]!.title, 'Headline Power Results');
    assert.equal(parseSlideDeck(store.draft(slidesId))!.slides[0]!.title, 'DVFS Power Efficiency');
  });

  test('UI exposes AI-designed editable slides in Add a step, LaTeX Slides sheet, Edit instructions, and proposed plans while retaining LaTeX', () => {
    const editorSrc = readFileSync(join(import.meta.dirname, '../src/ui/Editor.tsx'), 'utf8');
    const fieldsSrc = readFileSync(join(import.meta.dirname, '../src/ui/fields.tsx'), 'utf8');
    const sheetSrc = readFileSync(join(import.meta.dirname, '../src/ui/Sheet.tsx'), 'utf8');

    assert.match(editorSrc, /Add editable AI slides…/);
    assert.match(editorSrc, /Set up step manually…/);
    assert.match(sheetSrc, /Editable AI slides…/);
    assert.match(fieldsSrc, /Editable slides \(AI-designed\)/);
    assert.match(fieldsSrc, /Slides \(LaTeX PDF\)/);
    assert.match(fieldsSrc, /Create editable AI slides step…/);

    // Proposed plan can switch a proposed Slides step from LaTeX ('deck') to AI-designed editable ('slides') before approval
    const baseSteps = [{ id: 'q', name: 'Question', file: 'Question.md', kind: 'you' as const, needs: [] }];
    const proposed = [{ do: 'add' as const, id: 'new-slides', set: { name: 'Slides', goal: 'Make slides', needs: ['q'], checks: [], worker: CLAUDE, checker: CODEX, minutes: 30, tries: 2, auto: false, format: 'deck' as const } }];
    const previewBefore = apply(baseSteps, proposed);
    assert.equal(previewBefore[1]!.file, 'Slides.tex');

    const amended = amend(baseSteps, proposed, [{ do: 'change', id: previewBefore[1]!.id, set: { format: 'slides' } }]);
    const previewAfter = apply(baseSteps, amended);
    assert.equal(previewAfter[1]!.file, 'Slides.slides.json');
    assert.equal(settingsOf(previewAfter[1]!).format, 'slides');
  });
});
