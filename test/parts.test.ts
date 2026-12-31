// What came out of a field test with a grant proposal: references, the pages of each part, and small corrections of a long text.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { find } from '../src/agents/process.ts';
import { checkLength, checkPart, checkQuotes, entries, type Source } from '../src/engine/checks.ts';
import { partPages, partsSay, referencePage, seePages, splitParts } from '../src/engine/files.ts';
import { checkReferences, makePdf, markParts, texQuotes, texRules } from '../src/engine/latex.ts';
import { referenceGaps } from '../src/engine/readiness.ts';
import { Runner } from '../src/engine/run.ts';
import { limitIn, partLimits, PART_PAGES, statesPages, tableLimits } from '../src/shared/plan.ts';
import { applyEdits } from '../src/shared/revision.ts';
import { compose, parse, type Found } from '../src/shared/sources.ts';
import { firstLine } from '../src/engine/sources.ts';
import { claude, codex, make, pdf, step } from './make.ts';

const skip = !await find('tectonic') && 'Tectonic is not installed', soon = () => AbortSignal.timeout(60_000);
const paper = (key: string, title: string, author: string, year: string, text = ''): Found => ({ key, kind: 'paper', title, authors: [author], year, venue: 'J', doi: '', url: '', copies: '', cited: '', from: 'OpenAlex', why: '', text });
const need = { file: 'Need.md', list: true, text: compose([], [paper('chen2026', 'Robots that insert drives in a rack', 'Ana Chen', '2026', 'It took nine seconds.')]) };
const faults = { file: 'Faults.md', list: true, text: compose([], [paper('han2022', 'An in-depth study of correlated failures', 'Shujie Han', '2022', 'Many disks fail together.'), paper('chen2026', 'Loose cables in large data centers', 'Bo Chen', '2026', 'Most cables were loose.')]) };
const draft: Source = { file: 'Draft.tex', made: true, text: 'S. Han. An in-depth study of correlated failures. 2022. X. Nobody. A paper that was never written. 2021.' };
const item = (key: string, title: string, author: string, year: string) => `\\bibitem{${key}} ${author}. \\emph{${title}}. ${year}.`, list = (...x: string[]) => `\\begin{thebibliography}{9}${x.join('\n')}\\end{thebibliography}`;

test('a reference counts when any source list of the project has it, and never because an AI wrote it', () => {
  const src = entries([draft, need, faults]), han = item('han2022', 'An in-depth study of correlated failures', 'S. Han', '2022'), check = (tex: string, s = src, behind: Source[] = []) => checkReferences(tex, s, behind);
  for (const file of ['', '% file han2022 = Faults.md\n', '% file han2022 = Need.md\n', '% file han2022 = Draft.tex\n', '% file han2022 = Gone.md\n']) assert.match(check(file + list(han)).reason, /^1 reference agrees with what the program looked up/, file);
  assert.match(check(`% file disks = Faults.md\n${list(han.replace('han2022', 'disks'))}`).reason, /^1 reference agrees/, 'under another key');
  assert.match(check(list(item('chen2026', 'Loose cables in large data centers', 'B. Chen', '2026'), item('chen2026b', 'Robots that insert drives in a rack', 'A. Chen', '2026'))).reason, /^2 references agree/, 'one key in two lists');
  assert.match(check(`% file han2022 = Draft.tex\n${list(han.replace('2022.', '2021.'))}`).reason, /from 2022, but the reference does not say so/, 'a wrong name does not skip the comparison');
  const invented = `% file nobody2021 = Draft.tex\n${list(item('nobody2021', 'A paper that was never written', 'X. Nobody', '2021'))}`, no = check(invented); assert.equal(no.pass, false); assert.match(no.reason, /known only from Draft\.tex, which an AI wrote/);
  assert.equal(check(`% file han2022 = Draft.tex\n${list(han)}`, [draft]).pass, false); assert.match(check(`% file han2022 = Draft.tex\n${list(han)}`, [draft], entries([faults])).reason, /^1 reference agrees/, 'the list the draft was made from');
  assert.match(check(`% file own = Paper.tex\n${list(item('own', 'Later starts', 'We', '2026'))}`, [{ file: 'Paper.tex', made: true, text: '\\title{Later \\emph{starts}}' }]).reason, /title of 1 reference was found/, 'the paper of the project itself, cited in its slides');
  assert.match(check(list(item('x', 'Up', 'A. B', '2020')), [{ file: 'Notes.txt', text: 'Up and down.' }]).reason, /does not say which of your files x/, 'a short title stands in any text');
});

test('a quote is looked up in the right list, and the writer is told of every list', () => {
  const src = entries([draft, need, faults]), q = (tex: string) => checkQuotes(tex, src, texQuotes(tex, src));
  assert.ok(q("``Most cables were loose''~\\cite{chen2026}").pass); assert.ok(q("% file han2022 = Faults.md\n``Many disks fail together''~\\cite{han2022}").pass); assert.equal(q("``Few cables were loose''~\\cite{chen2026}").pass, false);
  const rules = texRules([draft, need, faults]); assert.match(rules, /Need\.md and Faults\.md list sources/); assert.match(rules, /An AI wrote Draft\.tex for this project\. Never name/);
  assert.deepEqual(referenceGaps(list(item('chen2026', 'Loose cables in large data centers', 'B. Chen', '2026') + ' Journal. 1(2), 3--4.'), `${need.text}\n${faults.text}`), []);
  const f = { ...paper('a', 'T', 'A', '2020'), volume: '18', issue: '2', pages: '1-44' }; assert.deepEqual({ ...parse(compose([], [f])).list[0], text: '' }, f);
});

test('LaTeX says where each part begins, and the pages stay as they are', { skip }, async () => {
  const p = (n: number) => 'Some words that fill the page with text. '.repeat(n), tex = `\\documentclass{article}\n\\begin{document}\n\\section*{Cover}One box says:\\par References\\par\n% \\section{Not this one}\n\\clearpage\\section*{Project \\emph{Description}}\n${p(300)}\n\\clearpage\\section[Short]{Budget}\\label{b}\n${p(20)}\n\\section{Plan}\n${p(10)}\n\\clearpage\\begin{thebibliography}{9}\n\\bibitem{a} A. \\emph{T}. 2020.\n\\end{thebibliography}\n\\end{document}\n`;
  const { result, pdf, marks } = await makePdf(tex, [], soon()), { texts } = await seePages(pdf!, 0, soon()), parts = partPages(marks!, texts), last = texts.length;
  assert.ok(result.pass, result.reason); assert.equal(markParts(tex).marked.split('\n').length, tex.split('\n').length, 'the lines keep their numbers'); assert.doesNotMatch(texts.join(' '), /TRELLIS/);
  assert.deepEqual(parts, [{ title: 'Cover', from: 1, to: 1 }, { title: 'Project Description', from: 2, to: last - 2 }, { title: 'Budget', from: last - 1, to: last - 1 }, { title: 'Plan', from: last - 1, to: last - 1, shared: true }, { title: 'References', from: last, to: last }]); assert.ok(last > 5);
  assert.match(partsSay(parts), new RegExp(`^Pages of each part: Cover 1; Project Description ${last - 3}; Budget 1; Plan 1; References 1\\.$`)); assert.equal(referencePage(texts)!.index, last - 1, 'not the box on page 1');
  const at = parts[1]!, no = checkPart(at, 1, texts, parts[2]); assert.equal(no.pass, false); assert.match(no.reason, /too many\. Cut about \d+ words\.$/); assert.ok(checkPart(at, last - 3, texts, parts[2]).pass);
  assert.deepEqual(checkPart(parts[2]!, 1, texts, parts[3]).pass, true); assert.match(checkLength(tex, { of: 'pages', most: last - 1, bare: true }, true, texts, parts).reason, new RegExp(`references begin on page ${last}, and without them it has ${last - 1} pages`));
  assert.equal(markParts('\\documentclass{beamer}\n\\begin{document}\\section{A}\\end{document}').titles.length, 0); assert.equal(markParts('\\documentclass{article}\\begin{document}\\begin{verbatim}\n\\section{A}\n\\end{verbatim}\\end{document}').titles.length, 0);
});

test('a limit for one part is not taken for the whole document', () => {
  const titles = ['Project Summary', 'Project Description', 'Budget', 'Budget Justification'], of = (t: string) => Object.fromEntries(partLimits(t, titles));
  assert.deepEqual(of('Keep the Project Description within 15 pages. The Budget Justification has at most five pages, and the Project Summary is limited to 1 page.'), { 'Project Description': 15, 'Budget Justification': 5, 'Project Summary': 1 });
  assert.deepEqual(of('The current Project Description fills 18 pages and NSF allows 15. Bring it to at most 15 pages.'), { 'Project Description': 15 }); assert.deepEqual(of('Shorten the current 18-page Project Description. Write about 3 pages on the Budget.'), {}); assert.deepEqual(of('At most 32 pages.'), {});
  assert.equal(limitIn('Keep the Project Description within 15 pages', 'tex', 'Proposal'), undefined); assert.equal(limitIn('Write at most 15 pages', 'tex', 'Proposal')?.limit.most, 15);
  assert.ok(statesPages('| **No more than 15 pages**, including charts |')); assert.ok(statesPages('up to five (5) pages')); assert.ok(!statesPages('See page 15.'));
});

test('changes go in only where their words stand exactly once', () => {
  const r = applyEdits('One cat.\nTwo  dogs.\nA cat.', [{ old: 'One cat', new: 'One $& bird' }, { old: 'Two dogs.', new: 'Two fish.' }, { old: 'i', new: 'x' }, { old: 'gone', new: 'x' }, { old: ' ', new: 'x' }, null]);
  assert.equal(r.text, 'One $& bird.\nTwo fish.\nA cat.'); assert.equal(r.made, 2); assert.deepEqual(r.lost, ['i', 'gone', ' ', '']);
});

const LONG = `# Report\n\n${Array.from({ length: 200 }, (_, i) => `Sentence number ${i} says something about the schools.`).join('\n')}\n\nThe result is wrong.\n`;
function run(answers: object[], verdicts: boolean[]) {
  const asked: { prompt: string; schema: object }[] = [], none = async () => { throw new Error('unused'); }; let n = 0, c = 0;
  const runner = new Runner({ codex: { info: none, limits: async () => true, async ask(j) { asked.push(j); return answers[n++]; } }, claude: { info: none, limits: async () => true, async ask() { return { checks: [{ id: 'check-1', pass: verdicts[c++], reason: 'The result is not right.', quote: '' }], unsupported: [] }; } } });
  const store = make(join(mkdtempSync(join(tmpdir(), 'trellis-edit-')), 'P'), [], { worker: codex, checker: claude }); return { asked, runner, store };
}

test('a correction of a long text sends back only what changes', async () => {
  const t = run([{ document: LONG, remarks: '' }, { edits: [{ old: 'The result is wrong.', new: 'The result is right.' }], document: '', remarks: 'One line.' }], [false, true]); await t.runner.start(t.store, 'report');
  assert.equal(t.store.draft('report'), LONG.replace('is wrong', 'is right')); assert.equal(t.store.project.attempts.report!.remarks, 'One line.'); assert.doesNotMatch(JSON.stringify(t.asked[0]!.schema), /edits/); assert.match(JSON.stringify(t.asked[1]!.schema), /edits/); assert.match(t.asked[1]!.prompt, /Answer only with the changes/);
});

test('changes that do not fit are asked for once more, and then the whole text', async () => {
  const bad = { edits: [{ old: 'Sentence number 7 says', new: 'Sentence seven says' }, { old: 'The result was wrong.', new: 'x' }], document: '', remarks: '' }, again = run([{ document: LONG, remarks: '' }, bad, { edits: [{ old: 'The result is wrong.', new: 'The result is right.' }], document: '', remarks: '' }], [false, true]); await again.runner.start(again.store, 'report');
  assert.match(again.asked[2]!.prompt, /do not stand in it exactly once[^]*The result was wrong\./); assert.equal(again.store.draft('report'), LONG.replace('is wrong', 'is right').replace('number 7 says', 'seven says'));
  const whole = run([{ document: LONG, remarks: '' }, bad, bad, { document: 'All new.', remarks: '' }], [false, true]); await whole.runner.start(whole.store, 'report'); assert.equal(whole.asked.length, 4); assert.match(whole.asked[3]!.prompt, /Answer with the finished document/); assert.equal(whole.store.draft('report'), 'All new.');
});

test('the checker of a paper gets the counted pages when a file states limits', { skip }, async () => {
  const prompts: string[] = [], none = async () => { throw new Error('unused'); }, body = (n: number) => `\\documentclass{article}\\begin{document}\\section*{Summary}A.\\clearpage\\section*{Project Description}${'B.\\clearpage '.repeat(n)}\\section*{Budget}C.\\end{document}`; let n = 0;
  const runner = new Runner({ codex: { info: none, limits: async () => true, async ask(j) { prompts.push(j.prompt); return { document: body([3, 2][n++]!), remarks: '' }; } }, claude: { info: none, limits: async () => true, async ask(j) { prompts.push(j.prompt); return { checks: [1, 2].map((i) => ({ id: `check-${i}`, pass: true, reason: 'ok', quote: '' })), unsupported: [] }; } } });
  const s = make(join(mkdtempSync(join(tmpdir(), 'trellis-limits-')), 'P'), [], { name: 'Proposal', format: 'tex', worker: codex, checker: claude, checks: ['It is clear'], goal: 'Write it. The Project Description has at most 2 pages.' }, 'The call says that a summary is limited to 1 page.');
  await runner.start(s, 'proposal'); const a = s.project.attempts.proposal!; assert.equal(a.tryNo, 2);
  assert.match(prompts[1]!, /Pages of each part: Summary 1; Project Description 3; Budget 1\./); assert.equal(prompts.length, 3); assert.ok(prompts[2]!.includes(PART_PAGES)); assert.match(prompts[1]!, /Project Description: at most 2 pages: It has 3 pages, from page 2 to page 4\. That is 1 page too many/); assert.match(prompts[1]!, /a program counted this: It has 5 pages\. Pages of each part/);
  assert.ok(a.results.find((r) => r.check === 'Project Description: at most 2 pages')?.pass);
});

test('a package of several documents is exported as one PDF for each, and a paper is not', { skip: process.platform !== 'darwin' }, async () => {
  const all = pdf(['Cover', 'Project Summary\nShort.', 'Project Description\nOne.', 'Two.\nResults\nThree.', 'References\nA. Example']);
  const parts = splitParts(all, [{ title: 'Project Summary', from: 2, to: 2 }, { title: 'Project Description', from: 3, to: 4 }, { title: 'Results', from: 4, to: 4, shared: true }, { title: 'References', from: 5, to: 5 }])!;
  assert.deepEqual(parts.map((p) => p.name), ['01-Front-matter.pdf', '02-Project-Summary.pdf', '03-Project-Description-and-Results.pdf', '04-References.pdf']);
  const texts = await Promise.all(parts.map(async (p) => (await seePages(p.data, 0, AbortSignal.timeout(30_000))).texts)); assert.deepEqual(texts.map((t) => t.length), [1, 1, 2, 1]); assert.match(texts[2]![1]!, /Three/); assert.match(texts[3]![0]!, /A\. Example/);
  assert.equal(splitParts(all, [{ title: 'Introduction', from: 1, to: 3 }, { title: 'Method', from: 3, to: 5, shared: true }]), null);
});

const RULES = `| Item and status | Content | Format, length, and counting |
|---|---|---|
| **Project Summary — required** | An overview of 3 pages before. | **No more than one page**, outside the narrative. |
| **Project Description — required** | Aims. | **No more than 15 pages**, including charts. |
| **Helium narrative — conditional** | Use. | Counts within the **15 pages**. No separate cap stated. |
| **Budget and Budget Justification — required** | Costs. | The budget has no page cap. **Up to five pages** for the justification, and **up to five pages per subaward**. |
| **Activities** | Examples. | **Up to one page per person**. |
| **Mentoring Plan** | Students. | Two pages maximum. |

The summary has at most 9 pages.

| Item | Owner |
|---|---|
| Appendix | Up to 4 pages |`;
test('the limits of the call reach the step that they concern, unless the person says otherwise', () => {
  assert.deepEqual(Object.fromEntries(tableLimits(RULES)), { 'Project Summary': 1, 'Project Description': 15, 'Budget Justification': 5, 'Mentoring Plan': 2 });
  const s = make(join(mkdtempSync(join(tmpdir(), 'trellis-rules-')), 'P'), [], { name: 'Requirements' }, 'Keep the Project Description within 12 pages.');
  s.change([{ do: 'add', id: 'paper', set: step({ name: 'Proposal', needs: ['question', 'requirements'], format: 'tex' }) }, { do: 'add', id: 'notes', set: step({ name: 'Notes', needs: ['requirements'] }) }]);
  assert.equal(s.limitsFor(s.step('proposal')), undefined); assert.equal(s.view().limits, undefined);
  const a = s.begin('requirements'), sum = createHash('sha256').update(RULES).digest('hex'); writeFileSync(join(s.attemptDir(a), 'Requirements.md'), RULES); s.update(a, { state: 'ready', sha: sum }); s.approve('requirements', sum);
  assert.deepEqual(s.view().limits, { proposal: 'Requirements: Project Summary 1 · Budget Justification 5 · Mentoring Plan 2' });
  const told = s.told(s.begin('proposal')).goal!; assert.match(told, /Requirements\.md[\s\S]*- Project Summary: at most 1 page\n/); assert.equal(partLimits(told, ['Mentoring Plan', 'Project Description']).get('Mentoring Plan'), 2); assert.doesNotMatch(told, /Project Description/);
});

test('the instructions as they were stay beside your own, until the plan itself gives new ones', () => {
  const s = make(join(mkdtempSync(join(tmpdir(), 'trellis-given-')), 'P')), goal = (g: string) => [{ do: 'change' as const, id: 'report', set: { goal: g } }], given = () => s.step('report').given;
  s.edit(goal('Answer it in one page.')); s.edit(goal('Answer it in two pages.')); assert.equal(given(), 'Answer the question.');
  s.edit([{ do: 'change', id: 'report', set: { minutes: 9 } }]); assert.equal(given(), 'Answer the question.', 'another setting changes nothing here');
  s.edit(goal('Answer the question.')); assert.equal(given(), undefined); s.edit(goal('My words.')); s.change(goal('The words of a new plan.')); assert.equal(given(), undefined);
});

test('a PDF that does not say its title gives its first line, if that can be one', () => {
  assert.equal(firstLine('[page 1]\n\nThe Design and Operation of CloudLab\nDmitry Duplyakin'), 'The Design and Operation of CloudLab'); for (const no of ['[page 1]\n12 of 40', 'Proceedings of the 2019 USENIX Conference', 'https://a.b/c d e', '']) assert.equal(firstLine(no), '', no);
});
