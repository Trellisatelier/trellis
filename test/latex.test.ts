import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { find } from '../src/agents/process.ts';
import { checkPageBounds, checkQuotes, visualReview } from '../src/engine/checks.ts';
import { provided, seePages } from '../src/engine/files.ts';
import { checkReferences, makePdf, readableTex, texQuotes } from '../src/engine/latex.ts';
import { Store, sha } from '../src/engine/project.ts';
import { renewed, Runner } from '../src/engine/run.ts';
import { verdict } from '../src/shared/plan.ts';
import { claude, codex, make, PAPER, pdf, step } from './make.ts';

const dir = mkdtempSync(join(tmpdir(), 'trellis-tex-test-')), paper = join(dir, 'Smith 2020.pdf'); writeFileSync(paper, pdf(['School start times\nAttendance rose by 1.8 points in ten schools.']));
const src = [{ file: 'Smith-2020.pdf', text: provided(paper).text! }], skip = !await find('tectonic') && 'Tectonic is not installed', soon = () => AbortSignal.timeout(60_000);
const doc = (body: string, head = '') => `\\documentclass{article}${head}\n\\begin{document}\n${body}\n\\end{document}\n`;

test('quotes in LaTeX are compared with the file their key names', () => {
  const check = (tex: string) => checkQuotes(tex, src, texQuotes(tex));
  assert.match(check(PAPER).reason, /1 quote was found word for word.*page 1/); assert.match(check(PAPER.replace('1.8', '18')).reason, /not in Smith-2020\.pdf/); assert.match(check(PAPER.replace(/% file.*/, '')).reason, /does not say which of your files smith2020/); assert.match(check(PAPER.replace('= Smith-2020.pdf', '= Other.pdf')).reason, /Other\.pdf, which this step was not given/);
  assert.match(check("% file a = Smith-2020.pdf\n``Attendance rose''\\footnote{\\citep[see][p.~4]{b, a}} and \\enquote{ten schools}~\\cite{a}").reason, /2 quotes/); assert.match(check("So-called ``big'' effects").reason, /quotes nothing/);
});

test('a reference that is in none of the files is caught', () => {
  assert.match(checkReferences(PAPER, src).reason, /title of 1 reference was found/);
  const fails = (tex: string, why: RegExp) => { const r = checkReferences(tex, src); assert.equal(r.pass, false); assert.match(r.reason, why); };
  fails(PAPER.replace('{School start times}', '{Later bells and better grades}'), /title of smith2020 is not in Smith-2020\.pdf/); fails(PAPER.replace('\\end{thebib', '\\bibitem{made2021} B. Made. \\emph{Up}. 2021.\n\\end{thebib'), /does not say which of your files made2021/);
  fails(PAPER.replace('\\emph{School start times}', 'School start times'), /not marked/); fails('\\bibliography{refs}', /refs\.bib, which this step was not given/); assert.ok(checkReferences('\\bibliography{refs}', [{ file: 'refs.bib', text: '@article{x}' }]).pass); assert.ok(checkReferences('% \\bibitem{x} nothing', src).pass);
});

test('the PDF is made, and what is wrong is said in plain words', { skip, concurrency: true }, async (t) => {
  const says = (name: string, tex: string, why: RegExp, others = src) => t.test(name, async () => { const r = await makePdf(tex, others, soon()); assert.match(r.result.reason, why); assert.equal(!!r.pdf, r.result.pass); });
  await Promise.all([
    says('pages are counted', doc('One.\\newpage Two.'), /^It has 2 pages\.$/), says('a wrong command', doc('Fine.\n\\nosuchthing here'), /line 4: Undefined control sequence/), says('an undefined citation', doc('See \\cite{averylongkeythatislongerthanusual2020andgoesonandonandon}.'), /refers to averylongkeythatislongerthanusual2020andgoesonandonandon, which is not defined/),
    says('letters the font lacks', doc('Hello 你好'), /would be missing from the pages.*你/), says('text that LaTeX only measures', doc('Hello\\setbox0\\hbox{\\nullfont 5}'), /It has 1 page/), says('é and slides', doc('\\begin{frame}{Résumé}Text\\end{frame}').replace('article', 'beamer'), /It has 1 page/),
    says('a list of references from the person', doc('See \\cite{x}.\\bibliographystyle{plain}\\bibliography{refs}'), /It has 1 page/, [{ file: 'refs.bib', text: '@article{x, title={T}, author={A}, year={2020}, journal={J}}' }]),
  ]);
});

test('a document cannot reach the person’s files or run commands', { skip }, async () => {
  const secret = join(dir, 'secret.tex'), out = join(dir, 'planted'), home = join(homedir(), '.zshrc'); writeFileSync(secret, 'TOPSECRET');
  const tries = [`\\input{${secret}}`, `\\IfFileExists{${secret}}{\\input{${secret}}}{gone}`, `\\immediate\\write18{touch ${out}}harmless`, `\\newwrite\\f\\immediate\\openout\\f=${out}.tex \\immediate\\write\\f{x}harmless`, `\\newread\\f\\openin\\f=${home} \\ifeof\\f unreadable\\else READABLE\\fi`];
  const made = await Promise.all(tries.map((x) => makePdf(doc(`Some text. ${x}`), [], soon())));
  for (const [i, m] of made.entries()) if (m.pdf) { const p = join(dir, `made-${i}.pdf`); writeFileSync(p, m.pdf); assert.doesNotMatch(provided(p).text!, /TOPSECRET|READABLE/); }
  assert.deepEqual(readdirSync(dir).filter((f) => f.startsWith('planted')), []);
});

test('a paper goes from a broken draft to an approved PDF', { skip }, async () => {
  const none = async () => { throw new Error('unused'); }, turns = [PAPER.replace('\\maketitle', '\\maketitel'), PAPER]; let n = 0; const asked: string[] = [];
  const runner = new Runner({ claude: { info: none, limits: async () => true, ask: none, async work(j) { asked.push(j.prompt); writeFileSync(join(j.folder, 'Paper.tex'), turns[n++]!); } }, codex: { info: none, limits: async () => true, async ask(j) { asked.push(j.prompt); return { checks: [{ id: 'check-1', pass: true, reason: 'ok', quote: '' }] }; } } });
  const s = make(join(dir, 'P'), [paper], { name: 'Paper', format: 'tex' }), id = s.project.steps.at(-1)!.id, own = join(s.folder, 'documents/Paper.pdf');
  await runner.start(s, id); const a = s.project.attempts[id]!;
  assert.equal(asked.length, 3, 'nobody checks a draft without pages'); assert.match(asked[1]!, /The PDF can be made: LaTeX stopped with this message: line 5: Undefined control sequence/); assert.match(asked[2]!, /A program made the PDF\. It has 1 page\./);
  assert.deepEqual(a.results.map(verdict), Array(6).fill('passed')); assert.match(a.results[1]!.reason, /text bounds locally/); assert.ok(!existsSync(own)); assert.match(s.pages(id, 'draft')!.toString('latin1'), /^%PDF/);
  s.approve(id, a.sha!); assert.deepEqual(readFileSync(own), s.pages(id, 1)); assert.deepEqual(readdirSync(join(s.folder, '.trellis', 'attempts')), []);

  // the person's edit gets its own PDF, and a PDF they wrote on is never replaced
  writeFileSync(join(s.folder, 'documents/Paper.tex'), PAPER.replace('ten schools', '\\broken')); await assert.rejects(runner.useMine(s, id), /No PDF could be made from your file/); assert.equal(s.versions(id).length, 1);
  writeFileSync(join(s.folder, 'documents/Paper.tex'), PAPER.replace('A study', 'One study')); writeFileSync(own, 'my notes'); await runner.useMine(s, id); assert.equal(asked.length, 3, 'typesetting a local edit uses no model'); assert.equal(s.versions(id).length, 2); assert.equal(readFileSync(join(s.folder, 'documents/Paper-your-copy.pdf'), 'utf8'), 'my notes'); assert.deepEqual(readFileSync(own), s.pages(id, 2));
  s.restore(id, 1); assert.deepEqual(readFileSync(own), s.pages(id, 1)); assert.equal(Store.open(s.folder).versions(id).length, 3);
  assert.throws(() => s.change([{ do: 'change', id, set: { format: 'md' } }]), /Add another step for the other kind/);
  rmSync(s.pdfPath(s.step(id), 1)); assert.throws(() => Store.open(s.folder), /missing or was changed/);
});

test('text that runs off the page is caught, and a picture can be shown', { skip }, async () => {
  const wide = await makePdf(doc(`\\mbox{${'far too long to fit on one line of this page '.repeat(4)}}`), [], soon()); assert.equal(wide.result.pass, false); assert.match(wide.result.reason, /runs \d+ mm over the edge/); assert.ok(wide.pdf);
  const tall = await makePdf(doc(`\\begin{frame}${'Line\\\\[1cm]'.repeat(12)}\\end{frame}`).replace('article', 'beamer'), [], soon()); assert.match(tall.result.reason, /over the edge/);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'), shown = await makePdf(doc('\\includegraphics[width=2cm]{photo.png}').replace('\\begin{doc', '\\usepackage{graphicx}\\begin{doc'), [{ file: 'my photo.png', text: 'words', figures: [{ file: 'photo.png', caption: 'x', data: png }] }], soon()); assert.ok(shown.result.pass, shown.result.reason);
});

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'), none = async () => { throw new Error('unused'); };

test('explicit visual review sees pages and the version before, skipping locally rejected drafts', { skip }, async () => {
  const long = (n: number, more = '') => doc(`${Array.from({ length: n }, (_, i) => `Part ${i + 1}.`).join('\\newpage ')}${more}`), turns = [long(3), long(2), long(2, ' One district only.')], asked: { prompt: string; pictures?: Buffer[] | undefined }[] = []; let n = 0;
  const runner = new Runner({ claude: { info: none, limits: async () => true, ask: none, async work(j) { writeFileSync(join(j.folder, 'Paper.tex'), turns[n++]!); } }, codex: { sees: true, info: none, limits: async () => true, async ask(j) { asked.push(j); return { checks: [...j.prompt.matchAll(/^(check-\d+): /gm)].map((m) => ({ id: m[1], pass: true, reason: 'ok', quote: '', missing: '' })) }; } } });
  const s = make(join(dir, 'Two'), [], { name: 'Paper', format: 'tex', goal: 'Write a paper and check its layout.' }, 'Did it help? Write a two-page paper.'); await runner.start(s, 'paper'); const a = () => s.project.attempts.paper!;
  assert.equal(a().tryNo, 2, 'three pages do not pass'); assert.doesNotMatch(asked[0]!.prompt, /THE VERSION BEFORE IT|Part 3\./); assert.deepEqual(asked.map((x) => x.pictures?.length), [2]); assert.equal(asked[0]!.pictures![0]!.subarray(1, 4).toString(), 'PNG'); assert.match(asked[0]!.prompt, /check-2: The pages look right\./);
  const look = a().results.find((r) => r.check === 'The pages look right')!; assert.deepEqual([look.by, look.seen, verdict(look)], ['codex', { compared: 2, of: 2 }, 'passed']); assert.ok(a().results.some((r) => r.check === 'At most 2 pages' && r.pass));
  runner.revise(s, 'paper', 'Say that it is one district'); while (runner.busy) await new Promise((r) => setTimeout(r, 10)); assert.equal(asked[1]!.pictures!.length, 4, 'two pages of each version'); assert.match(asked[1]!.prompt, /The other 2 show the first pages of the version before it/); assert.match(s.draft('paper'), /One district only/);
});

test('a paper and slides leave the project with their figures, and are made in an empty folder', { skip }, async () => {
  const photo = join(dir, 'School yard.png'); writeFileSync(photo, PNG); const one = '\\includegraphics[width=2cm]{figures/school-yard-1.png}', paper = doc(one, '\\usepackage{graphicx}'), deck = doc(`\\begin{frame}{Yard}${one}\\end{frame}`).replace('article', 'beamer'), told: string[] = [];
  const runner = new Runner({ claude: { info: none, limits: async () => true, ask: none, async work(j) { told.push(j.prompt); const deckNow = j.prompt.includes('"Slides.tex"'); writeFileSync(join(j.folder, deckNow ? 'Slides.tex' : 'Paper.tex'), deckNow ? deck : paper); } }, codex: { info: none, limits: async () => true, async ask() { return { checks: [{ id: 'check-1', pass: true, reason: 'ok', quote: '' }] }; } } });
  const s = make(join(dir, 'Out'), [photo], { name: 'Paper', format: 'tex' }); s.change([{ do: 'add', id: 'slides', set: step({ name: 'Slides', format: 'deck', needs: ['school-yard'], worker: claude, checker: codex }) }]);
  for (const id of ['paper', 'slides']) { await runner.start(s, id); const a = s.project.attempts[id]!; assert.ok(a.results.every((r) => r.pass), JSON.stringify(a.results)); s.approve(id, a.sha!); } assert.match(told[0]!, /- figures\/school-yard-1\.png: /);
  const at = join(s.folder, 'documents', 'figures', 'school-yard-1.png'); assert.deepEqual(readFileSync(at), PNG); assert.equal(Store.open(s.folder).state('paper'), 'accepted'); assert.deepEqual(s.others(), []);
  const clean = mkdtempSync(join(tmpdir(), 'trellis-clean-')); for (const f of readdirSync(join(s.folder, 'documents'))) if (!f.endsWith('.pdf')) cpSync(join(s.folder, 'documents', f), join(clean, f), { recursive: true });
  const program = (await find('tectonic'))!; await Promise.all(['Paper.tex', 'Slides.tex'].map((f) => new Promise<void>((ok, no) => execFile(program, ['-X', 'compile', '--untrusted', f], { cwd: clean }, (e, _o, err) => (e ? no(new Error(err)) : ok()))))); assert.ok(existsSync(join(clean, 'Paper.pdf')) && existsSync(join(clean, 'Slides.pdf')));
  // a new version without the figure leaves it for the slides, which still show it
  writeFileSync(join(s.folder, 'documents/Paper.tex'), doc('No picture.')); await runner.useMine(s, 'paper'); assert.ok(existsSync(at)); writeFileSync(join(s.folder, 'documents/Slides.tex'), deck.replace(one, 'None')); await runner.useMine(s, 'slides'); assert.ok(!existsSync(at), 'nobody shows it any more'); s.restore('paper', 1); assert.deepEqual(readFileSync(at), PNG);
});

test('figures in an older text get the names they have now', () => {
  assert.equal(renewed('\\includegraphics[width=2cm]{figures/run-2-1-change.pdf} \\includegraphics{run-change} \\includegraphics{yard.png} run-change', { run: 4, 'run-2': 3, yard: 2 }), '\\includegraphics[width=2cm]{figures/run-2-3-change.pdf} \\includegraphics{figures/run-4-change} \\includegraphics{figures/yard-2.png} run-change');
});

test('readableTex cleans slide formatting commands and converts paper tables to Markdown tables', () => {
  const slide = readableTex('\\begin{frame}{Timing}\\Large\\bfseries Overview\\par\\vspace{1.5em}\\begin{itemize}\\setlength\\itemsep{0.7em}\\item Saved 12.4\\% energy.\\addlinespace\\end{itemize}\\end{frame}');
  assert.match(slide, /### Timing/);
  assert.match(slide, /Overview/);
  assert.match(slide, /- Saved 12\.4% energy\./);
  assert.doesNotMatch(slide, /\\(?:Large|bfseries|par|vspace|setlength|itemsep|addlinespace)\b/);

  const table = readableTex('\\section{What was found}\\small\\setlength{\\tabcolsep}{4pt}\\begin{tabular}{lrr}\\toprule\\multicolumn{1}{l}{Mode} & \\multicolumn{2}{c}{Metrics}\\\\\\cmidrule(lr){2-3}Config & Energy & p95\\\\\\midrule DVFS & 118.2 & 19.1\\\\\\bottomrule\\end{tabular}');
  assert.match(table, /### What was found/);
  assert.match(table, /\| Mode \| Metrics \|\s*\|/);
  assert.match(table, /\| --- \| --- \| --- \|/);
  assert.match(table, /\| DVFS \| 118\.2 \| 19\.1 \|/);
  assert.doesNotMatch(table, /\\(?:small|setlength|multicolumn|cmidrule|toprule|midrule|bottomrule)\b/);
  assert.ok(!table.includes(' & '));
});

test('editing a proposal section compiles a new version and retains the old source', { skip }, async () => {
  const s = make(join(dir, 'Split'), [], { name: 'Proposal', format: 'tex' });
  const source = doc('\\section{Aim}\nFirst.\n\\section{Method}\nUnchanged.\n');
  const a = s.begin('proposal');
  writeFileSync(join(s.attemptDir(a), 'Proposal.tex'), source);
  s.update(a, { state: 'ready', sha: sha(source) });
  s.approve('proposal', sha(source));
  const file = join(s.versionFolder('proposal', 1), 'Sections/01-Aim.tex');
  writeFileSync(file, readFileSync(file, 'utf8').replace('First.', 'Edited.'));
  const { review } = s.folders.review(s, 'proposal', 1);
  assert.equal(review.reason, '');
  const runner = new Runner({});
  await runner.saveFolderEdits(s, 'proposal', 1, review.token);
  assert.equal(s.read('proposal', 2), source.replace('First.', 'Edited.'));
  assert.equal(s.read('proposal', 1), source);
  assert.match(provided(join(s.versionFolder('proposal', 2), 'Proposal.pdf')).text!, /Edited/);
});

test('PDF navigation records repeated subsections without splitting the main page counts', { skip }, async () => {
  const { result, marks } = await makePdf(doc('\\section{Aim}\nText.\\newpage\n\\subsection{Methods}\nA.\\newpage\n\\subsection{Methods}\nB.'), [], soon());
  assert.ok(result.pass, result.reason);
  assert.deepEqual(result.headings, [{ title: 'Aim', page: 1 }, { title: 'Methods', page: 2 }, { title: 'Methods', page: 3 }]);
  assert.deepEqual(marks, [{ title: 'Aim', page: 1 }]);
});

test('local PDF measurement covers every page, distinguishes missing text and never reuses a different PDF', { skip: process.platform !== 'darwin' }, async () => {
  const bytes = pdf(['A paragraph.', '', 'A final paragraph.']);
  const info = await seePages(bytes, 0, soon());
  assert.deepEqual(info.pictures, []);
  assert.deepEqual(info.unmeasured, [2]);
  assert.deepEqual(checkPageBounds(info).seen, { compared: 2, of: 3 });
  assert.equal(verdict(checkPageBounds(info)), 'partly');
  assert.deepEqual(checkPageBounds({ texts: [], unmeasured: [], outside: [] }).seen, { compared: 0, of: 1 });
  info.texts[0] = 'edited';
  assert.equal((await seePages(bytes, 0, soon())).texts[0], 'A paragraph.');
  assert.equal((await seePages(bytes, 1, soon())).pictures.length, 1);
  await assert.rejects(seePages(bytes, 0, AbortSignal.abort()), /abort/i);
  const wide = await seePages(pdf(['This line is much wider than the page. '.repeat(8)]), 0, soon());
  assert.deepEqual(wide.outside, [1]);
  assert.equal(checkPageBounds(wide).pass, false);
});

test('ordinary content checks use local PDF measurements without sending a vision model any page images', { skip }, async () => {
  const calls: string[] = [], none = async () => { throw new Error('unused'); };
  const runner = new Runner({
    claude: { info: none, limits: async () => true, ask: none, async work(j) { writeFileSync(join(j.folder, 'Proposal.tex'), doc('One.\\newpage Two.')); } },
    codex: { sees: true, info: none, limits: async () => true, async ask(j) {
      assert.equal(j.pictures, undefined);
      calls.push(j.prompt);
      return { checks: [{ id: 'check-1', pass: true, reason: 'ok', quote: '' }] };
    } },
  });
  const s = make(join(dir, 'Local'), [], { name: 'Proposal', format: 'tex', checks: ['The narrative follows the plan'] });
  await runner.start(s, 'proposal');
  assert.equal(calls.length, 1);
  assert.match(calls[0]!, /A program made the PDF. It has 2 pages/);
  assert.doesNotMatch(calls[0]!, /The pages look right/);
  const a = s.project.attempts.proposal!;
  assert.equal(a.given?.pages, 0);
  assert.deepEqual(a.results.find((r) => r.check === 'Text fits inside the PDF pages')?.seen, { compared: 2, of: 2 });
  assert.ok(visualReview(true, []));
  assert.ok(visualReview(false, ['Confirm that nothing is clipped.']));
  assert.equal(visualReview(false, ['Check the page count and budget.', 'Compare visual perception and profit margins.']), false);
});
