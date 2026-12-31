import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { claude, codex, make, pdf, step } from './make.ts';
import { sha, type Store } from '../src/engine/project.ts';
import { exportStepZip } from '../src/engine/export.ts';
import { inspectInputs, pdfExcerpt, seePages, take } from '../src/engine/files.ts';
import { budgetReport } from '../src/engine/budget.ts';
import { evidence } from '../src/engine/evidence.ts';
import { stripNonClaims } from '../src/engine/checks.ts';
import { calculations, comparable, inputQuantities, numbersIn } from '../src/engine/quantities.ts';
import { grantNotes, reconcile, revisionWarnings, referenceGaps } from '../src/engine/readiness.ts';
import { accessSummary, bylineHint, compose, parse, sourceKind } from '../src/shared/sources.ts';
import { collectFlags } from '../src/shared/flags.ts';
import { otherWriters, settingsOf } from '../src/shared/plan.ts';

const fresh = () => mkdtempSync(join(tmpdir(), 'trellis-field-'));
function draft(s: Store, text: string) {
  const a = s.begin('report');
  writeFileSync(join(s.attemptDir(a), s.step('report').file), text);
  s.update(a, { state: 'ready', sha: sha(text) });
  return a;
}

test('batch inspection keeps valid files and oversize connections preserve the open review', () => {
  const dir = fresh();
  const files = [205000, 205000, 205000, 310000].map((n, i) => {
    const file = join(dir, i + '.md');
    writeFileSync(file, 'a'.repeat(n));
    return file;
  });
  const batch = inspectInputs(files);
  assert.ok(batch[3]?.error);
  const valid = batch.filter((v) => !v.error).map((v) => v.file);
  assert.equal(valid.length, 3);
  const s = make(join(dir, 'project'), valid, { needs: ['question'] });
  draft(s, 'Keep this text.');
  const needs = s.project.steps.filter((x) => x.id !== 'report').map((x) => x.id);
  assert.throws(() => s.change([{ do: 'change', id: 'report', set: { needs } }]), /600,000/);
  assert.equal(s.draft('report'), 'Keep this text.');
  assert.deepEqual(s.step('report').needs, ['question']);
});

test('PDF excerpts include exactly the requested pages and reject a changed page count', { skip: process.platform !== 'darwin' }, () => {
  const f = join(fresh(), 'guide.pdf');
  writeFileSync(f, pdf(['start page', 'second page', 'third page', 'end page']));
  const part = take('part.pdf', pdfExcerpt(f, 4, 2, 3)).text!;
  assert.match(part, /second page[\s\S]+third page/);
  assert.doesNotMatch(part, /start page|end page/);
  assert.throws(() => pdfExcerpt(f, 4, 0, 1), /range/);
  assert.throws(() => pdfExcerpt(f, 5, 1, 2), /extract/);
});

test('page scope survives edits and explicit decisions reach the next writer and checker', () => {
  const preserve = 'Omit 14.5% without the item denominator.';
  const s = make(join(fresh(), 'P'), [], { format: 'tex', limit: { of: 'pages', most: 15, bare: true }, preserve });
  s.change([{ do: 'change', id: 'report', set: { minutes: 7 } }, { do: 'add', id: 'next', set: step({ name: 'Proposal', needs: ['report'] }) }]);
  assert.equal(settingsOf(s.step('report')).limit?.bare, true);
  const a = draft(s, 'A total of 70 responses.');
  s.approve('report', a.sha!);
  const next = s.begin('proposal');
  assert.ok(s.told(next).goal!.includes(preserve));
  assert.ok(s.told(next).checks!.some((c) => c.includes(preserve)));
  assert.match(revisionWarnings('The survey response was 14.5\\%.', next.carry).join(), /reversal/);
  assert.deepEqual(revisionWarnings('70 responses.', next.carry), []);
  assert.match(revisionWarnings('The exact solution uses 0.99875.').join(), /rounding/);
  assert.deepEqual(revisionWarnings('Survey responses included 70 of 480 (14.6%).'), []);
});

test('numbers retain context and instructions are provenance only', () => {
  assert.deepEqual(numbersIn(stripNonClaims('Pilot item 2.1, CC BY 4.0, fee 2.1%, 0.25².')).map((n) => n.n), [2.1, 0.25]);
  assert.equal(comparable(inputQuantities('Indirect cost target is 50%.')[0]!, inputQuantities('Participant completion target is 50%.')[0]!), false);
  const s = make(join(fresh(), 'P'), [], { goal: 'Calculate at step index 3457 with increment 0.01.' }, 'Participant completion target is 50%.');
  draft(s, 'The indirect cost rate is 50%.\n\nThe grid index was 3457.');
  const ev = evidence(s, 'report', 'draft')!;
  const marks = ev.blocks.flatMap((b) => b.marks);
  assert.match(JSON.stringify(marks.find((m) => m.words === '3457')?.chain), /instructions/);
  assert.match(JSON.stringify(marks.find((m) => m.words === '50')?.chain), /Participant/i);
  assert.equal(collectFlags(ev).items.find((m) => m.words === '50')?.priority, 'unsupported');
});

test('reconciliation shows both passages, ignores thousands separators and keeps the percentage base', () => {
  assert.deepEqual(reconcile('Mentor training amount $210,000.', 'Mentor training amount $210000.'), []);
  const notes = grantNotes({ name: 'Proposal' }, 'Mentor training amount $210,000.', new Map([['draft', 'Mentor training amount $211,000.']]), false);
  assert.match(notes.join(), /draft.*210,000.*211,000/);
});

test('a draft citation can be corrected before approval with the original metadata retained', () => {
  const s = make(join(fresh(), 'P'), [], { format: 'src' });
  const text = '# Sources\n\n## study\n\n- Title: Study\n- Kind: page\n- Year: 2020\n- Page: https://pmc.ncbi.nlm.nih.gov/articles/\n> Loading...';
  draft(s, text);
  const entry = parse(text).list[0]!;
  assert.match(accessSummary(entry, false), /Placeholder/);
  assert.equal(sourceKind(entry), 'Article record');
  s.correctSource('report', 'draft', 'study', { title: 'Study', authors: 'J. Smith', year: '2021', venue: 'Proceedings', doi: '' });
  assert.match(s.draft('report'), /Prior metadata.*2020/);
  assert.equal(s.current('report'), undefined);
  s.approve('report', sha(s.draft('report')));
  assert.deepEqual(parse(s.read('report')).list[0]!.authors, ['J. Smith']);
  const dated = { ...entry, text: 'Study\n\nJ. Smith1\n\nJuly 17th, 2018' };
  assert.deepEqual(bylineHint(dated), { name: 'J. Smith', year: '2018' });
  assert.equal(bylineHint({ ...dated, text: 'Study\n\nSite navigation\n\nOverview' }), undefined);
  assert.match(referenceGaps('\\bibitem{study} Site. \\emph{Study}. Site, 2018.', compose([], [dated])).join(), /page byline/);
  const source = compose([], [{ ...entry, text: 'By J. Smith' }]);
  assert.deepEqual(referenceGaps('\\bibitem{study} J. Smith. \\emph{Study}. Site, 2020.', source), []);
});

test('equal digits are grouped only for compatible quantities, including repeated budget lines', () => {
  const s = make(join(fresh(), 'P'));
  draft(s, 'Indirect rate 50%.\n\nIndirect rate 50%.\n\nParticipant completion 50%.\n\nCost $150.\n\nDuration 150 hours.');
  const flags = collectFlags(evidence(s, 'report', 'draft'));
  assert.equal(flags.counts.total, 4);
  assert.equal(flags.items[0]?.occurrences, 2);
  assert.equal(calculations('3 nights × $250 = $750.').size, 1);
  const wrong = new Map<number, string>();
  calculations('3 nights × $250 = $850.', wrong);
  assert.equal(wrong.size, 1);
});

test('project model replacement excludes reviewers, queued steps and started work', () => {
  const s = make(join(fresh(), 'P'));
  for (const name of ['Eligible', 'Started', 'Queued', 'Conflict']) {
    s.change([{ do: 'add', id: name, set: step({ name, checker: name === 'Conflict' ? codex : null }) }]);
  }
  s.begin('started');
  s.queue.add('queued');
  assert.deepEqual(otherWriters(s.view(), s.step('report'), codex).map((x) => x.name), ['Eligible']);
  assert.deepEqual(otherWriters(s.view(), s.step('report'), claude), []);
});

test('a repeated budget line is disclosed while multi-year summaries and scenarios are excluded', () => {
  const report = budgetReport([
    '| Category | Amount |', '|---|---|', '| Travel | $500 |', '| Travel | $500 |', '',
    '| Item | Year 1 | Year 2 | Two years |', '|---|---|---|---|', '| Travel | $500 | $500 | $1,000 |',
    '| Sensitivity | | | |', '| Travel | $550 | $550 | $1,100 |',
  ].join('\n'));
  assert.match(report.summary, /2 priced.*repeats row 1/);
  assert.deepEqual(report.rows.slice(-2).map((r) => r.kind), ['Summary', 'Scenario or limit']);
  assert.equal(report.verified, 0);
});

// When the local field record is available, replay the saved PDF in an isolated project.
const archive = 'output/cybertraining-2027/trellis-record/Proposal-v1-files.zip';
const reviewed = 'output/cybertraining-2027/review/Proposal.tex';
test('CyberTraining export retains grouped sections and two complete upload files', {
  skip: process.platform !== 'darwin' || !existsSync(archive) || !existsSync(reviewed),
}, async () => {
  const get = (zip: string, file: string) => execFileSync('unzip', ['-p', zip, file], { maxBuffer: 50_000_000 });
  const text = get(archive, 'Proposal-original.tex').toString(), pdf = get(archive, 'Proposal.pdf');
  const s = make(join(fresh(), 'project'), [], { name: 'Proposal', format: 'tex', preserve: 'Omit 14.5%.' });
  s.change([{ do: 'add', id: 'budget', set: step({ name: 'Budget justification' }) }]);
  const a = s.begin('proposal');
  writeFileSync(join(s.attemptDir(a), s.step('proposal').file), text);
  const parts = [1, 5, 9].map((from) => ({ title: 'Section ' + from, from, to: from + 3 }));
  s.update(a, { state: 'ready', sha: sha(text), results: [{ check: 'Parts', by: 'program', pass: true, reason: 'Fixture', parts }] });
  s.keepPdf(a, pdf);
  const notes = s.view().reviewNotes?.proposal?.join() ?? '';
  for (const term of ['reversal', 'denominator', 'rounding']) assert.ok(notes.includes(term));
  assert.deepEqual(revisionWarnings(readFileSync(reviewed, 'utf8'), a.carry), []);
  const dest = join(s.folder, 'export.zip');
  const result = exportStepZip(s, 'proposal', 'draft', dest);
  assert.deepEqual(result.unsupported, []);
  assert.ok(result.included.some((path) => /^Sections\/01-.*\.pdf$/.test(path)));
  const manifest = get(dest, 'EXPORT_MANIFEST.txt').toString();
  assert.match(manifest, /Project-Description.pdf · pages 1–12 \(12 pages\)/);
  assert.match(manifest, /References-Cited.pdf · pages 13–14 \(2 pages\)/);
  const pages = async (data: Buffer) => (await seePages(data, 0, AbortSignal.timeout(15000))).texts;
  const body = await pages(get(dest, 'Sections/Project-Description.pdf'));
  const refs = await pages(get(dest, 'Sections/References-Cited.pdf'));
  const original = await pages(pdf);
  assert.deepEqual([body.length, refs.length], [12, 2]);
  [...body, ...refs].forEach((page, i) => assert.equal(page.replace(/\s+/g, ''), original[i]!.replace(/\s+/g, '')));
});
