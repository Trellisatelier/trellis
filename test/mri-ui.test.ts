import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { makePdf } from '../src/engine/latex.ts';
import { BOUNDED_EDIT } from '../src/shared/revision.ts';
import { sha, Store } from '../src/engine/project.ts';
import { propose } from '../src/engine/template.ts';
import { writeChoice } from '../src/shared/choice.ts';
import { fakes } from './fakes.ts';
import { claude, codex, make, pdf, step } from './make.ts';
import { launch } from './window.ts';

const folder = () => mkdtempSync(join(tmpdir(), 'trellis-mri-ui-'));
async function open(s: Store, name = 'Report') {
  const data = folder();
  const f = fakes({ turns: [{ write: { 'Report.md': 'An updated plan.' }, ms: 450 }] });
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: s.folder }));
  const w = await launch({ ...f.env, TRELLIS_DATA: data });
  await w.project();
  await w.click('Open ' + name);
  await w.until("document.querySelector('.sheet .ft')");
  return w;
}

for (const method of ['pointer', 'keyboard'] as const) test('Run again after worker change via ' + method, { timeout: 30000 }, async () => {
  const s = make(join(folder(), 'Study'), [], { goal: 'Plan the comparison. '.repeat(30) + 'Include prior art.', checker: null });
  const old = s.begin('report');
  s.update(old, { state: 'stopped', note: 'You stopped this.' });
  s.change([{ do: 'change', id: 'report', set: { worker: { ...claude, name: 'Claude Quick 1', model: 'claude-quick-1' } } }]);
  const w = await open(s);
  try {
    await w.click('Show full instructions');
    await w.until("document.querySelector('.todo').innerText.includes('Include prior art.')");
    await w.pressButton('Run again', method);
    await w.until("!document.querySelector('.sheet .ft').innerText.includes('Stopped')", 2000);
    await w.until("document.querySelector('.sheet')?.innerText.includes('An updated plan.')", 15000);
    const t = Store.open(s.folder);
    assert.equal(t.project.attempts.report?.worker.model, 'claude-quick-1');
    assert.equal(t.project.tries?.report?.length, 1);
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('after stopping a rerun the sheet identifies the active approval and later steps stay ready', { timeout: 30000 }, async () => {
  const s = make(join(folder(), 'Study'));
  s.change([{ do: 'add', id: 'review', set: step({ name: 'Review', needs: ['report'] }) }]);
  for (const id of ['report', 'review']) {
    const a = s.begin(id);
    writeFileSync(join(s.attemptDir(a), s.step(id).file), id);
    s.update(a, { state: 'ready', sha: sha(id) });
    s.approve(id, sha(id));
  }
  const w = await open(s);
  try {
    await w.click('Run again');
    await w.until("document.querySelector('.sheet .ft').innerText.includes('Stop')");
    await w.pressButton('Stop', 'pointer');
    await w.until("document.querySelector('.sheet .ft').innerText.includes('Approved version 1 is still in use.')");
    await w.click('Close');
    await w.until("document.querySelector('.meta-progress')?.innerText.includes('2 of 2 steps done')");
    assert.equal(Store.open(s.folder).state('review'), 'accepted');
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('review evidence opens a flagged alternative before any option is approved', { timeout: 30000 }, async () => {
  const s = make(join(folder(), 'Study'), [], { format: 'pick' });
  const a = s.begin('report');
  const text = writeChoice({ question: 'What to build?', finding: '', views: [], options: ['Arm', 'Cart'].map((name) => ({ name, what: 'Supports 500 nodes.', good: 'Reach', risk: 'Wear' })) });
  writeFileSync(join(s.attemptDir(a), 'Report.md'), text);
  s.update(a, { state: 'ready', sha: sha(text) });
  const w = await open(s);
  try {
    await w.click('View flagged text · 2');
    await w.until("document.querySelector('.active-flag')?.innerText.includes('Option A')");
    await w.click('Next flag');
    await w.until("document.querySelector('.active-flag')?.innerText.includes('Option B')");
    assert.equal(Store.open(s.folder).current('report'), undefined);
    await w.click('Options');
    await w.until("document.querySelector('.ways')");
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('a multi-part request stays beside a partial revision and the checklist survives reopening', { timeout: 30000 }, async () => {
  const s = make(join(folder(), 'Study'), [], { checker: null });
  function draft(text: string) {
    const a = s.begin('report');
    writeFileSync(join(s.attemptDir(a), 'Report.md'), text);
    s.update(a, { state: 'ready', sha: sha(text) });
  }
  draft('The electricity figure is 70%.');
  s.asks.set('report', 'Remove the electricity figure.\nName the sensor.\nGive uncertainty bounds.');
  s.forward.set('report', 'Remove the electricity figure.');
  draft('We will measure the system.');
  const w = await open(s);
  try {
    await w.until("document.querySelector('.revision-review ins')?.innerText.includes('measure')");
    assert.equal(await w.run("return document.querySelectorAll('.revision-review input').length"), 3);
    await w.click('Remove the electricity figure');
    await w.until("document.querySelector('.revision-review summary').innerText.includes('1 of 3')");
    await w.click('Close');
    await w.until("!document.querySelector('.sheet')");
    await w.click('Open Report');
    await w.until("document.querySelector('.revision-review summary')?.innerText.includes('1 of 3')");
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('the bar with the flags does not cover the paragraph it leads to', { timeout: 30000 }, async () => {
  const s = make(join(folder(), 'Study'), [], {}, 'The cluster has 130 nodes.');
  const a = s.begin('report');
  const plain = 'The machines stand in one room and are cooled by air. '.repeat(12), text = `${plain}\n\n${plain}\n\nIt has 130 racks. ${plain.repeat(4)}\n\n${plain}\n\n${plain}\n\n${plain}`;
  writeFileSync(join(s.attemptDir(a), 'Report.md'), text);
  s.update(a, { state: 'ready', sha: sha(text) });
  const w = await open(s);
  try {
    await w.until("document.querySelector('.flag-bar') && CSS.highlights.has('unverified')"); await w.click('Jump to flag');
    await w.until("[...CSS.highlights.get('shown')??[]][0]?.toString()==='130'"); await w.wait(150);
    const at = await w.run("const b=document.querySelector('.flag-bar').getBoundingClientRect(),r=[...CSS.highlights.get('shown')][0].getBoundingClientRect(),e=document.querySelector('.ev.active-flag').getBoundingClientRect();return [getComputedStyle(document.querySelector('.flag-bar')).position,Math.round(b.bottom),Math.round(r.top),Math.round(e.top)]") as [string, number, number, number];
    assert.equal(at[0], 'sticky'); assert.ok(at[2] >= at[1] && at[3] >= at[1], at.join(' '));
  } finally { await w.close(); }
});

test('Evidence highlights the right repeated values and separates neighboring numeric cells', { timeout: 30000 }, async () => {
  const s = make(join(folder(), 'Study'), [], {}, 'The cluster has 130 nodes.');
  const a = s.begin('report');
  const text = 'The cluster has **130** nodes. It has 130 racks.\n\n| Section | Count | Share |\n|---|---|---|\n| A | 350 | 25% |\n| B | 450 | 75% |\n\n24 points × 10 returns = 240 returns.';
  writeFileSync(join(s.attemptDir(a), 'Report.md'), text);
  s.update(a, { state: 'ready', sha: sha(text) });
  const w = await open(s);
  try {
    await w.until("document.querySelector('.ev .computed') && CSS.highlights.has('unverified')");
    assert.deepEqual(await w.run("return [...CSS.highlights.get('unverified')].map(r=>[r.toString(),r.startContainer.parentElement.tagName])"),
      [['130', 'P'], ['350', 'TD'], ['25', 'TD'], ['450', 'TD'], ['75', 'TD']]);
    assert.match(await w.run("return document.querySelector('.evs').innerText"), /Allocation/);
    await w.click('Jump to first flag');
    await w.until("[...CSS.highlights.get('shown')][0]?.toString()==='130'");
    await w.click('Next flag');
    await w.until("[...CSS.highlights.get('shown')][0]?.toString()==='350'");
    await w.click('Next flag');
    // Counts without a source come before proposed allocations.
    await w.until("[...CSS.highlights.get('shown')][0]?.toString()==='450'");
    await w.click('Next flag');
    await w.until("[...CSS.highlights.get('shown')][0]?.toString()==='25'");
    await w.click('Next flag');
    await w.until("[...CSS.highlights.get('shown')][0]?.toString()==='75'");
    await w.run("const choice = document.querySelector('.flag-choose'); choice.value = '0'; choice.dispatchEvent(new Event('change', {bubbles:true}))");
    await w.until("[...CSS.highlights.get('shown')][0]?.toString()==='130'");
    await w.click('Reword to match');
    await w.until("document.querySelector('.say-it textarea')?.value.includes('130 racks')");
    assert.match(await w.run("return document.querySelector('.say-it textarea').value"), /could not match its context/);
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('a blocked grant has a direct review path from the overview to blockers and pricing', { timeout: 30000 }, async () => {
  const s = make(join(folder(), 'Study'), [], { name: 'Budget justification' });
  s.change([{ do: 'add', id: 'check', set: step({ name: 'Submission checklist', needs: ['budget-justification'] }) }]);
  for (const [id, text] of [
    ['budget-justification', '| Item | Amount |\n|---|---|\n| Meter | Pending |'],
    ['submission-checklist', '## Readiness\n\nStatus: Blocked\n\n| Blocker | Owner | Evidence needed |\n|---|---|---|\n| Rate pending | Finance | Signed quote |'],
  ] as const) {
    const a = s.begin(id);
    writeFileSync(join(s.attemptDir(a), s.step(id).file), text);
    s.update(a, { state: 'ready', sha: sha(text) });
    s.approve(id, sha(text));
  }
  const data = folder();
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: s.folder }));
  const w = await launch({ ...fakes({ turns: [] }).env, TRELLIS_DATA: data });
  try {
    await w.project();
    await w.click('Submission blocked');
    await w.until("document.querySelector('.submission-review')");
    await w.click('Blockers listed in the checklist (1)');
    await w.until("document.querySelector('.submission-review').innerText.includes('Signed quote')");
    await w.click('Budget justification');
    await w.click('See the checks');
    await w.until("document.querySelector('.sheet').innerText.includes('Pricing evidence')");
    await w.click('← Back to warnings');
    await w.until("document.querySelector('.submission-review')");
    await w.click('Review checklist');
    await w.until("document.querySelector('.sheet').innerText.includes('Rate pending')");
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('Review this version opens an isolated round and waits for approval', { timeout: 35000 }, async () => {
  const s = make(join(folder(), 'Study'), [], { name: 'Draft', checker: null });
  s.change([{ do: 'add', id: 'panel', set: step({ name: 'Panel', needs: ['draft'], format: 'review', reviewers: [claude], checks: [] }) },
    { do: 'add', id: 'report', set: step({ name: 'Report', needs: ['panel'], checker: null }) }]);
  for (const id of ['draft', 'panel', 'report']) {
    const a = s.begin(id);
    writeFileSync(join(s.attemptDir(a), s.step(id).file), id);
    s.update(a, { state: 'ready', sha: sha(id) });
    s.approve(id, sha(id));
  }
  const w = await open(s);
  try {
    await w.click('Review this version');
    await w.until("document.querySelector('dialog[open]')?.innerText.includes('Report · v1')");
    await w.click('Revise Report');
    await w.click('Start review');
    await w.until("document.querySelector('.sheet .replies')?.innerText.includes('1 of 1 reviews saved')", 15000);
    const saved = Store.open(s.folder);
    assert.equal(saved.project.attempts.panel?.subject, 'report');
    assert.equal(saved.ready('report')?.n, 1);
    assert.equal(saved.step('panel').feedback, undefined);
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('unavailable evidence can be retried without regenerating a draft', async () => {
  const s = make(join(folder(), 'Study'), [], {}, 'The cluster has 130 nodes.');
  const a = s.begin('report'), text = 'The cluster has 130 nodes.';
  writeFileSync(join(s.attemptDir(a), 'Report.md'), text);
  s.update(a, { state: 'ready', sha: sha(text) });
  const w = await open(s);
  try {
    await w.until("document.querySelector('.ev')");
    await w.click('Checks');
    await w.until("!document.querySelector('.ev')");
    const file = s.versionPath(s.step('question'), 1), original = s.read('question');
    writeFileSync(file, 'Changed after opening.');
    await w.click('Document');
    await w.until("document.querySelector('.sheet [role=alert]')?.innerText.includes('Evidence unavailable')");
    writeFileSync(file, original);
    await w.click('Try again');
    await w.until("document.querySelector('.ev .sourced')?.innerText.includes('130')");
    assert.equal(Store.open(s.folder).project.attempts.report?.id, a.id);
  } finally { await w.close(); }
});

test('numbered references wrap long URLs in both the page sidebar and LaTeX view', async () => {
  const s = make(join(folder(), 'Study'), [], { format: 'tex' });
  const url = 'https://example.org/~author/public%20work/' + 'unbroken'.repeat(24);
  const tex = [
    '\\documentclass{article}', '\\begin{document}', '\\section{Aim}See \\cite{a}.',
    '\\begin{thebibliography}{9}', '\\bibitem{a} Author. \\url{' + url + '}.',
    '\\bibitem{b} Another author.', '\\end{thebibliography}', '\\end{document}',
  ].join('\n');
  const a = s.begin('report');
  writeFileSync(join(s.attemptDir(a), s.step('report').file), tex);
  s.keepPdf(a, pdf(['Aim']));
  s.update(a, { state: 'ready', sha: sha(tex) });
  s.approve('report', sha(tex));
  const w = await open(s);
  try {
    for (const mode of ['Pages', 'LaTeX']) {
      await w.click(mode);
      await w.until("document.querySelectorAll('ol.cites li').length === 2");
      for (const width of [1200, 960, 640]) {
        await w.resize(width, 780);
        const metrics = await w.run("const list = document.querySelector('ol.cites'), entry = list.firstElementChild; return { style: getComputedStyle(list).listStyleType, text: entry.innerText, fits: [entry, list, list.parentElement, list.closest('aside')].every(e => e.scrollWidth <= e.clientWidth + 1), bottom: list.lastElementChild.innerText }");
        assert.equal(metrics.style, 'decimal');
        assert.ok(metrics.text.includes(url));
        assert.match(metrics.text, /Cited once/);
        assert.match(metrics.bottom, /Listed, but not cited/);
        assert.ok(metrics.fits, mode + ' width ' + width);
      }
    }
  } finally { await w.close(); }
});

test('History compares and saves edited version files and offers Finder for each approval', async () => {
  const s = make(join(folder(), 'Study'));
  const a = s.begin('report');
  writeFileSync(join(s.attemptDir(a), 'Report.md'), 'Approved text.');
  s.update(a, { state: 'ready', sha: sha('Approved text.') });
  s.approve('report', sha('Approved text.'));
  const working = join(s.folder, 'steps/Report/v1/Report.md');
  writeFileSync(working, 'Edited text.');
  const w = await open(s);
  try {
    await w.click('History');
    await w.until("document.querySelector('.folder-edits')");
    await w.click('Compare changes');
    await w.until("document.querySelector('.folder-edits del')?.textContent.includes('Approved text.') && document.querySelector('.folder-edits ins')?.textContent.includes('Edited text.')");
    await w.click('Save as a new version');
    await w.until("!document.querySelector('.folder-edits') && [...document.querySelectorAll('.sheet table button')].filter(b => b.innerText === 'Show version in Finder').length === 2");
    const restored = Store.open(s.folder);
    assert.equal(restored.read('report', 1), 'Approved text.');
    assert.equal(restored.read('report', 2), 'Edited text.');
    writeFileSync(working, 'Unwanted change.');
    await w.run("window.dispatchEvent(new Event('focus'))");
    await w.until("document.querySelector('.folder-edits')");
    await w.click('Compare changes');
    await w.until("document.querySelector('.folder-edits ins')?.textContent.includes('Unwanted change.')");
    await w.click('Restore approved files');
    await w.until("!document.querySelector('.folder-edits')");
    assert.equal(Store.open(s.folder).versions('report').length, 2);
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('Proposal contents jump to an older PDF subsection and stay in place in Evidence', async () => {
  const s = make(join(folder(), 'Study'), [], { format: 'tex', name: 'Proposal', checker: null });
  const tex = '\\documentclass{article}\n\\begin{document}\n\\section{Aim}\nPurpose.\n\\subsection{Methods}\nApproach.\n\\end{document}';
  const a = s.begin('proposal');
  writeFileSync(join(s.attemptDir(a), s.step('proposal').file), tex);
  s.keepPdf(a, pdf(['Aim\nPurpose.', 'Methods\nApproach.']));
  s.update(a, { state: 'ready', sha: sha(tex) });
  s.approve('proposal', sha(tex));
  const w = await open(s, 'Proposal');
  const sidebar = async () => { await w.settle(); return w.run("const r = document.querySelector('ol.heads').getBoundingClientRect(); return [r.x, r.y, r.width]"); };
  try {
    await w.until("document.querySelector('.pdf-page canvas') && document.querySelector('.pdf-text span') && document.querySelector('ol.heads .sub')");
    assert.doesNotMatch(await w.run("return document.querySelector('.sheet').innerText"), /LaTeX/);
    const position = await sidebar();
    const zoom = () => w.run("return document.querySelector('.pdf-zoom .zoom-level')?.innerText");
    const width = () => w.run("return document.querySelector('.pdf-page').clientWidth");
    const normal = await width();
    await w.pressButton('Zoom in', 'pointer');
    await w.click('Zoom in');
    assert.equal(await zoom(), '125%');
    assert.ok(Math.abs(await width() - normal * 1.25) < 2);
    assert.deepEqual(await sidebar(), position);
    await w.click('Methods');
    await w.until("document.querySelector('.pdf-scroll')?.scrollTop > 600 && document.querySelector('[data-page=\"2\"] .pdf-text span')");
    assert.equal(await zoom(), '125%');
    await w.run("document.querySelector('[data-page=\"2\"] .pdf-text span:last-of-type').id = 'second-line'");
    await w.selectLine('#second-line');
    await w.until("document.querySelector('.ft').innerText.includes('Revise selected passage')");
    await w.pressButton('Revise selected passage', 'pointer');
    await w.until("document.querySelector('.mark-ctx')?.innerText.includes('Page 2')");
    assert.equal(await w.run("return document.querySelector('.mark-ctx q').textContent"), 'Approach.');
    await w.click('Cancel');
    assert.ok(await w.run("return document.querySelector('.pdf-reader .pdf-zoom') && !document.querySelector('.dh .pdf-zoom')"));
    assert.doesNotMatch(await w.text(), /Mark passage to revise/);
    await w.pressButton('Zoom out', 'keyboard');
    assert.equal(await zoom(), '110%');
    assert.ok(await w.run("return document.querySelector('.pdf-scroll').scrollTop > 0"));
    await w.click('Evidence');
    await w.until("document.querySelector('.ev')");
    assert.equal(await zoom(), undefined);
    assert.deepEqual(await sidebar(), position);
    await w.click('Pages');
    await w.until("document.querySelector('.pdf-scroll')?.scrollTop > 600 && document.querySelector('[data-page=\"2\"] .pdf-text span')");
    assert.equal(await zoom(), '110%');
    await w.click('Reset zoom');
    assert.equal(await zoom(), '100%');
    assert.equal(await width(), normal);
    await w.click('Zoom out');
    assert.ok(await width() < normal);
    for (let i = 0; i < 20; i++) await w.run("document.querySelector('.pdf-zoom button:first-child').click()");
    assert.equal(await zoom(), '25%');
    assert.ok(await w.run("return document.querySelector('.pdf-zoom button:first-child').disabled"));
    for (let i = 0; i < 20; i++) await w.run("document.querySelector('.pdf-zoom button:last-child').click()");
    assert.equal(await zoom(), '250%');
    assert.ok(await w.run("return document.querySelector('.pdf-zoom button:last-child').disabled"));
    assert.deepEqual(await sidebar(), position);
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('PDF text can be selected and revised directly on a zoomed draft', { timeout: 40_000 }, async () => {
  const s = make(join(folder(), 'Study'), [], { format: 'tex', name: 'Draft', checker: null, tries: 1 });
  const quote = 'The proposed study compares school schedules.';
  const tex = ['\\documentclass{article}', '\\begin{document}', '\\section{Aim}', quote, '', 'The following paragraph stays unchanged.', '\\end{document}', ''].join('\n');
  const edited = tex.replace(quote, 'The study compares school start times.');
  const a = s.begin('draft'), made = await makePdf(tex, [], AbortSignal.timeout(15000));
  assert.ok(made.pdf, made.result.reason);
  writeFileSync(join(s.attemptDir(a), s.step('draft').file), tex);
  s.keepPdf(a, made.pdf);
  s.update(a, { state: 'ready', sha: sha(tex) });
  const data = folder();
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: s.folder }));
  const w = await launch({ ...fakes({ turns: [{ write: { 'Draft.tex': edited } }] }).env, TRELLIS_DATA: data });
  try {
    await w.project();
    await w.enableTouch();
    await w.click('Open Draft');
    await w.until("document.querySelector('.pdf-text span') && document.querySelector('.pdf-page canvas')");
    await w.pinch('.pdf-scroll', 100, 150);
    await w.until("document.querySelector('.pdf-zoom .zoom-level')?.innerText === '150%'");
    assert.equal(await w.run('return visualViewport.scale'), 1);
    await w.run("document.querySelector('.pdf-zoom .zoom-level').click()");
    await w.until("document.querySelector('.pdf-zoom .zoom-level')?.innerText === '100%'");
    await w.click('Zoom in');
    await w.settle();
    await w.run("const s = [...document.querySelectorAll('.pdf-text span')].find(el=>el.textContent.includes('proposed study'));s.id='passage';s.scrollIntoView({block:'center'})");
    await w.selectLine('#passage');
    assert.equal(await w.run('return getSelection().toString().trim()'), quote);
    await w.until("document.querySelector('.ft').innerText.includes('Revise selected passage')");
    await w.pressButton('Revise selected passage', 'pointer');
    await w.until("document.querySelector('.mark-ctx q')");
    assert.equal(await w.run("return document.querySelector('.mark-ctx q').textContent"), quote);
    assert.ok(await w.run("return !!document.querySelector('.pdf-scroll')"));
    await w.type('#wish', 'Clarify the sentence.');
    await w.click('Revise marked part');
    await w.until("document.querySelector('.ft')?.innerText.includes('Approve') && !document.querySelector('#wish')", 20000);
    const saved = Store.open(s.folder), revised = saved.project.attempts.draft!;
    assert.equal(revised.target?.spec.quote, quote);
    assert.equal(revised.target?.spec.page, 1);
    assert.equal(revised.target?.spec.version, 'draft');
    assert.equal(saved.draft('draft'), edited);
    assert.equal(revised.results.find((r) => r.check === BOUNDED_EDIT)?.pass, true);
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('All projects renames the folder and reopens the same project at the new path', async () => {
  const data = folder(), parent = folder(), s = make(join(parent, 'Study'), [], {}, 'Before');
  const target = join(parent, 'New study'), settings = join(data, 'settings.json');
  const env = { ...fakes({ turns: [] }).env, TRELLIS_DATA: data };
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: s.folder }));
  let w = await launch(env);
  try {
    await w.project();
    await w.click('All projects');
    const place = { open: { kind: 'step', id: 'question' }, label: 'Question', at: 1 };
    await w.run(`localStorage.setItem('trellis:places:v1', JSON.stringify(${JSON.stringify({ [s.folder]: place })}))`);
    await w.click('More actions for Before');
    await w.click('Rename');
    await w.type('.menu input', '   ');
    assert.ok(await w.run("return document.querySelector('.menu button.k').disabled"));
    await w.type('.menu input', '  New study  ');
    await w.click('Rename');
    await w.until("document.querySelector('.prow b')?.innerText === 'New study'");
    assert.ok(!existsSync(s.folder));
    const saved = Store.open(target);
    assert.equal(saved.project.id, s.project.id);
    assert.equal(saved.project.name, 'New study');
    assert.equal(saved.read('question').trim(), 'Before');
    const { last, recent } = JSON.parse(readFileSync(settings, 'utf8'));
    assert.equal(last, target);
    assert.deepEqual(recent, [{ id: s.project.id, folder: target, name: 'New study' }]);
    assert.deepEqual(await w.run("return JSON.parse(localStorage.getItem('trellis:places:v1'))"), { [target]: place });
    await w.close();
    w = await launch(env);
    await w.project();
    await w.until("document.querySelector('.switcher')?.innerText.includes('New study')");
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('All projects renames an inactive folder with its existing title and refuses collisions', async () => {
  const data = folder(), parent = folder();
  const active = make(join(parent, 'Current'), [], {}, 'Current');
  const other = make(join(parent, 'Old'), [], {}, 'Revised');
  const settings = join(data, 'settings.json'), target = join(parent, 'Revised');
  const recent = [active, other].map(({ folder, project }) => ({ folder, name: project.name, id: project.id }));
  writeFileSync(settings, JSON.stringify({ last: active.folder, recent }));
  const w = await launch({ ...fakes({ turns: [] }).env, TRELLIS_DATA: data });
  try {
    await w.project();
    await w.click('All projects');
    await w.click('More actions for Revised');
    await w.click('Rename');
    await w.type('.menu input', 'Current');
    await w.click('Rename');
    await w.until("document.querySelector('[role=alert]')?.innerText.includes('already taken')");
    assert.equal(Store.open(active.folder).project.id, active.project.id);
    assert.equal(Store.open(other.folder).project.id, other.project.id);
    await w.click('More actions for Revised');
    await w.click('Rename');
    await w.until("document.querySelector('.menu input')?.value === 'Revised'");
    await w.click('Rename');
    await w.until("[...document.querySelectorAll('.prow .pth')].some(p=>p.innerText.endsWith('Revised'))");
    assert.equal(Store.open(target).project.id, other.project.id);
    assert.ok(!existsSync(other.folder));
    const saved = JSON.parse(readFileSync(settings, 'utf8'));
    assert.equal(saved.last, active.folder);
    assert.deepEqual(saved.recent.map((r: { folder: string }) => r.folder), [active.folder, target]);
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('default grant map aligns labels, stacked inputs remain separate and panel controls line up', async () => {
  const data = folder(), s = Store.create({ folder: join(data, 'Study'), name: 'Teaching '.repeat(6).trim(), question: 'Grant', files: [], coordinator: claude });
  propose(s, 'grant', [claude, codex].map(({ provider, model, name }) => ({
    provider, ok: true, note: '', models: [{ id: model, name, effort: 'low', efforts: ['low', 'high'] }],
  })), {});
  s.decide(s.project.chat[0]!.id, true);
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: s.folder }));
  const w = await launch({ ...fakes({ turns: [] }).env, TRELLIS_DATA: data }, [1280, 860]);
  try {
    await w.project();
    await w.settle();
    const labels = await w.run("return [...document.querySelectorAll('.nd:not([data-stack]) > b')].map(b=>b.getBoundingClientRect().bottom)");
    assert.ok(labels.length >= 10 && Math.max(...labels) - Math.min(...labels) < 2);
    assert.ok(await w.run("const boxes = [...document.querySelectorAll('.nd[data-stack=inputs] > :is(b,i,span)')].map(x=>x.getBoundingClientRect()).sort((a,b)=>a.top-b.top); return boxes.length === 9 && boxes.every((r,i)=>!i || boxes[i-1].bottom <= r.top)"));
    await w.run("document.querySelector('.switcher').click()");
    await w.until("document.querySelector('.project-menu')");
    assert.ok(await w.run("const e=document.querySelector('.project-menu'), r=e.getBoundingClientRect(); return r.left>=0 && r.right<=innerWidth && e.scrollWidth<=e.clientWidth+1"));
    await w.run("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
    await w.click('Open Panel review');
    await w.click('Edit instructions');
    await w.until("document.querySelectorAll('.reviewer .mp select:nth-of-type(2)').length === 2");
    for (const width of [1280, 960]) {
      await w.resize(width, 860);
      await w.settle();
      const bounds = await w.run("return [...document.querySelectorAll('.reviewer .mp select:nth-of-type(2)')].map(e=>{const r=e.getBoundingClientRect();return [r.x,r.width]})");
      assert.deepEqual(bounds[0], bounds[1]);
      assert.ok(bounds[0][1] > 100);
    }
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('tables inside Work plan cards span the reading area', async () => {
  const s = make(join(folder(), 'Study'), [], { name: 'Work plan', page: [{ title: 'Aims', what: 'Compare methods', beside: false, show: 'cards' }] });
  const text = '## Aims\n\n### First\n\nText\n\n### Second\n\n| Method | Displacement | Decision |\n|---|---|---|\n| Simulation | 12 | Repeat |';
  const a = s.begin('work-plan');
  writeFileSync(join(s.attemptDir(a), s.step('work-plan').file), text);
  s.update(a, { state: 'ready', sha: sha(text) });
  s.approve('work-plan', sha(text));
  const w = await open(s, 'Work plan');
  try {
    await w.until("document.querySelector('.cds table')");
    for (const width of [1200, 920, 640]) {
      await w.resize(width, 860);
      await w.settle();
      assert.ok(await w.run("const t=document.querySelector('.cds table'); return t.scrollWidth <= t.clientWidth+1 && t.closest('.doc').clientWidth >= t.closest('.cds').clientWidth-1 && t.querySelector('th').offsetHeight > 0"));
    }
  } finally { await w.close(); }
});

test('pending panel shows a single status and no input placeholder', async () => {
  const s = make(join(folder(), 'Study'), [], { format: 'review', name: 'Panel review', reviewers: [claude, codex] });
  const data = folder(), service = { turns: [{ ms: 4000, answer: { summary: 'Good', recommend: 'Accept' } }] };
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: s.folder }));
  const w = await launch({ ...fakes(service, service).env, TRELLIS_DATA: data });
  try {
    await w.project();
    await w.click('Open Panel review');
    await w.click('Generate reviews');
    await w.until("document.querySelector('.replies')?.innerText.includes('0 of 2 reviews saved')");
    assert.equal(await w.run("return !!document.querySelector('.blank, .foot .msg')"), false);
    assert.doesNotMatch(await w.run("return document.querySelector('.sheet').innerText"), /It can open/);
    await w.click('Stop');
    await w.until("!document.querySelector('.nd.work')");
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});
