import assert from 'node:assert/strict';
import { test } from 'node:test';
import { budgetStatus, grantNotes, reconcile, referenceGaps } from '../src/engine/readiness.ts';
import { coverWarnings, sourceKind, parse } from '../src/shared/sources.ts';
import { expand } from '../src/engine/checks.ts';
import { mapEvidencePages } from '../src/engine/evidence.ts';
import { readableTex } from '../src/engine/latex.ts';
import { referencePage, seePages, splitReferences } from '../src/engine/files.ts';
import { activityText } from '../src/ui/status.ts';
import { review } from '../src/engine/choices.ts';
import type { Evidence, Step } from '../src/shared/types.ts';
import type { Agent } from '../src/agents/agent.ts';
import { pdf, claude, codex } from './make.ts';

test('a start is never displayed as a finished document or report', () => {
  assert.equal(activityText('A is writing Requirements'), 'A started writing Requirements');
  assert.equal(activityText('A is reviewing for Panel'), 'A started reviewing for Panel');
  assert.equal(activityText('A failed while reviewing for Panel'), 'A failed while reviewing for Panel');
});

test('the panel counts completed reports while a second reviewer is still working', async () => {
  const gate = Promise.withResolvers<void>(), arrived = Promise.withResolvers<void>(), notes: string[] = [];
  const agent = { async ask({ choice }: { choice: typeof codex }) {
    if (choice === codex) await gate.promise;
    return { summary: 'Reviewed the files.', recommend: 'major changes' };
  } } as Agent;
  const result = review({ who: [claude, codex].map((choice) => ({ choice, agent })), step: { name: 'Panel' } as Step, prompt: '', signal: AbortSignal.timeout(3000),
    note: (n) => { notes.push(n); if (n.startsWith('1 of')) arrived.resolve(); } });
  await arrived.promise;
  assert.deepEqual(notes, ['0 of 2 reviews received', '1 of 2 reviews received']);
  gate.resolve();
  await result;
  assert.equal(notes.at(-1), '2 of 2 reviews received');
});

test('budget pricing and submission state stay separate from document approval', () => {
  const table = (x: string, y: string) => budgetStatus('Ceiling $1,000\n| Item | Amount |\n| --- | --- |\n| A | ' + x + ' |\n| B | ' + y + ' |\n| Total | $1,000 |');
  assert.match(table('Pending', 'TBD'), /^Unpriced · 0 priced, 2 missing/);
  assert.match(table('$500', 'pending'), /^Partially priced · 1 priced, 1 missing/);
  assert.doesNotMatch(table('$500', '$500'), /exceed/);
  assert.match(table('$500', '$501'), /exceed/);
  assert.match(grantNotes({ name: 'Submission checklist' }, '# Decision\nBLOCKED', new Map(), true).join(), /Submission blocked/);
});

test('flag changed quantities, missing equipment and omitted project names', () => {
  assert.deepEqual(reconcile('Purchase 2 reference meters.', 'Purchase 1 reference meters.'), ['purchase reference meters']);
  assert.deepEqual(reconcile('Purchase 2 reference meters.', 'Purchase 2 reference meters.'), []);
  const peers = new Map([['budget justification', '| C11 Redesigned carrier with guides | 1 carrier |'], ['question', 'Build for REPACSS'], ['proposal', 'Use REPACSS']]);
  const notes = grantNotes({ name: 'Proposal' }, 'Design & 1 keeper logger; 1 reference meter; 1 redesigned carrier and 1 spare, with guides', peers, false).join();
  assert.match(notes, /redesigned carrier spare/);
  assert.match(notes, /keeper logger/);
  assert.match(grantNotes({ name: 'Summary' }, 'Use the test system', peers, false).join(), /REPACSS/);
});

test('a title match is insufficient for NSF references', () => {
  const refs = '\\begin{thebibliography}{9}\n\\bibitem{x}\\emph{Title}. Conference, 2023.\n\\bibitem{y}Someone et~al. \\emph{Other}. Journal, 2024, 11--23.\n\\end{thebibliography}\n\\url{https://example.com}';
  const gaps = referenceGaps(refs);
  const record = '# Sources\n## z\n- Title: Title\n- Authors: A. One; B. Two';
  assert.match(referenceGaps('\\bibitem{z}A. One. \\emph{Title}. Conference, 2023, 1--7.', record).join(), /catalog order/);
  assert.match(gaps.join(), /x needs complete author list, pages/);
  assert.match(gaps.join(), /y needs complete author list/);
  assert.match(gaps.join(), /1 web link/);
  assert.deepEqual(referenceGaps('\\bibitem{z}A. One and B. Two. \\emph{Title}. Conference, 2023, 1--7.'), []);
});

test('possible cover conflicts are warnings, and preprints remain identifiable', () => {
  const item = parse('# Sources\n## author2023\n- Title: Supercomputerswith robots\n- Year: 2023\n- Published in: arXiv\n- DOI: 10.1234/wrong').list[0]!;
  assert.equal(sourceKind(item), 'Preprint');
  const warnings = coverWarnings(item, '[page 1]\nSupercomputers with robots, 2021. DOI 10.1234/paper\n[page 2]\n2023');
  assert.equal(warnings.length, 3);
  assert.equal(item.year, '2023');
});

test('evidence keeps visible prompts and node labels, removing TikZ layout coordinates', () => {
  const source = '\\newcommand{\\blank}[1]{\\textbf{\\textcolor{red!70!black}{[APPLICANT TO SUPPLY: #1]}}}\n\\blank{site}\n\\begin{tikzpicture}\n\\node[minimum width=42mm] at (3,4) {10 sensors};\\end{tikzpicture}';
  const text = readableTex(expand(source));
  assert.match(text, /APPLICANT TO SUPPLY: site/);
  assert.match(text, /10 sensors/);
  assert.doesNotMatch(text, /blanksite|42mm|3,4|node/);
  const evidence: Evidence = { blocks: ['A unique measurement here', 'A common heading repeated'].map((text) => ({ text, marks: [] })), behind: [] };
  mapEvidencePages(evidence, ['A common heading repeated', 'A common heading repeated\nA unique measurement here']);
  assert.deepEqual(evidence.blocks.map((x) => x.page), [2, undefined]);
  const table: Evidence = { blocks: [{ text: '| Instrument calibration costs | Independent reference meter |', marks: [] }], behind: [] };
  mapEvidencePages(table, ['Independent reference meter', 'Instrument calibration costs']);
  assert.equal(table.blocks[0]!.page, undefined);
  mapEvidencePages(table, ['Independent reference meter\nInstrument calibration costs']);
  assert.equal(table.blocks[0]!.page, 1);
});

test('separate PDFs only when references begin on their own page', { skip: process.platform !== 'darwin' }, async () => {
  const parts = splitReferences(pdf(['Body 1', 'Body 2', 'References Cited\nA. Example']));
  assert.ok(parts);
  const pages = async (data: Buffer) => (await seePages(data, 0, AbortSignal.timeout(60_000))).texts;
  assert.equal((await pages(parts.body)).length, 2);
  assert.match((await pages(parts.refs))[0]!, /A. Example/);
  const shared = ['Body 1', 'Body 2\nReferences\nA. Example'];
  assert.deepEqual(referencePage(shared), { index: 1, separate: false });
  assert.equal(splitReferences(pdf(shared)), null);
});
