// The built app, used the way a person uses it, with stand-in agents. Run npm run build first.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { describe, test } from 'node:test';
import { fakes } from './fakes.ts';
import { there } from './far.ts';
import { DATA, FIRST, PAPER, pdf, PYTHON, REPORT, SECOND } from './make.ts';
import { web } from './web.ts';
import { claude, codex, make, step } from './make.ts';
import { Runner } from '../src/engine/run.ts';
import { sha } from '../src/engine/project.ts';
import { writeCode } from '../src/shared/code.ts';
import { COVERED, DESCRIBED } from '../src/shared/plan.ts';
import { launch } from './window.ts';

const shots = process.env.TRELLIS_SHOTS, folderFor = (n: string) => mkdtempSync(join(tmpdir(), `trellis-${n}-`));
const pic = async (w: Awaited<ReturnType<typeof launch>>, n: string) => { if (shots) { await w.settle(); await w.shot(join(shots, `${n}.png`)); } };
if (shots) mkdirSync(shots, { recursive: true });

/** Adds a step in words, and opens everything that can be set for it. */
/** Opens what the map offers and takes this. A phone has it beside the name of the project. */
const onMap = async (w: Awaited<ReturnType<typeof launch>>, item: string) => { if (await w.run(`return !window.trellis`)) await w.click('More for this project'); else await w.run(`const m=document.querySelector('.map'),r=m.getBoundingClientRect();m.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:r.left+20,clientY:r.top+20}))`); await w.until(`document.querySelector('.menu')`); await w.run(`[...document.querySelectorAll('.menu button')].find(b=>b.innerText===${JSON.stringify(item)}).click()`); };
const fields = async (w: Awaited<ReturnType<typeof launch>>, button = '') => { await (button ? w.click(button) : onMap(w, 'Add a step')); await w.until(`document.querySelector('#wish-step')`); await w.type('#wish-step', 'Do the next thing.'); await w.click('Make the step'); await w.until(`[...document.querySelectorAll('.seg button')].some(b=>b.innerText==='Details')`); await w.click('Details'); await w.until(`document.querySelector('#goal')`); };
/** Items that a strand between two projects runs through, although it does not belong to them. */
const touched = `const box=document.querySelector('.mini').getBoundingClientRect(),nodes=[...document.querySelectorAll('.mn')].map(e=>{const r=e.getBoundingClientRect();return{x:r.x+r.width/2-box.x,y:r.y+r.height/2-box.y,name:e.innerText}});return [...document.querySelectorAll('.between')].flatMap(g=>{const p=g.querySelector('path'),v=p.ownerSVGElement.viewBox.baseVal,n=p.getTotalLength(),pts=Array.from({length:201},(_,i)=>{const q=p.getPointAtLength(n*i/200);return{x:q.x/v.width*box.width,y:q.y/v.height*box.height}});const hit=nodes.filter(o=>pts.some(q=>Math.hypot(q.x-o.x,q.y-o.y)<9));return hit.length===2?[]:[g.dataset.from+' to '+g.dataset.to+': '+hit.length]})`;

describe('the app', { concurrency: 8 }, () => {
/** Current files, excluding per-version working folders checked separately. */
const filesOf = (folder: string) => readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name).slice(folder.length + 1)).filter((f) => !f.startsWith('.') && !/\/v\d+\//.test(f)).sort();
/** Chooses a model in one of the lists. */
const choose = (w: Awaited<ReturnType<typeof launch>>, label: string, value: string) => w.run(`const s=document.querySelector('[aria-label="${label}"]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,[...s.options].find(o=>o.value.endsWith('${value}')).value);s.dispatchEvent(new Event('change',{bubbles:true}))`);

test('an AI makes every decision if you let it, and you can read each reason and take the decisions back', { timeout: 60_000 }, async () => {
  const add = (id: string, name: string, opens: string[]) => ({ do: 'add', id, name, goal: `Write ${name}.`, opens, checks: ['No claim goes further than the data'] });
  const f = fakes({ turns: [{ write: { 'Findings.md': 'It rose.' }, ms: 300 }, { write: { 'Summary.md': 'In short, it rose.' }, ms: 300 }, { write: { 'Summary.md': 'Shorter: it rose.' } }], talk: [{ say: 'Two steps are enough.', changes: [add('f', 'Findings', ['question']), add('s', 'Summary', ['f'])] }] }, { turns: [{}], slow: 900 }), home = folderFor('alone');
  const w = await launch({ ...f.env, TRELLIS_HOME: join(home, 'Trellis') });
  try {
    await w.until(`document.querySelector('#question')&&!document.querySelector('.load')`); await w.type('#question', 'Did attendance change?'); await w.click('Let AI make every decision'); assert.match(await w.run(`return document.querySelector('.start').innerText`) as string, /An AI then approves the plan/); await pic(w, '60-alone-new'); assert.deepEqual(await w.run(cut), []); await w.click('Send');
    await w.until(`document.querySelector('.say')?.innerText.includes('is reading the proposed plan')`); await pic(w, '61-alone-plan'); await w.until(`document.querySelector('.say')?.innerText.includes('is deciding about Findings')`); assert.match(await w.run(`return document.querySelector('.map').innerText`) as string, /AI decides/); await pic(w, '62-alone-deciding');
    await w.until(`document.querySelector('.say')?.innerText.includes('All 2 steps are finished')`); await pic(w, '63-alone-done'); assert.deepEqual(await w.run(cut), []); assert.ok(readFileSync(join(home, 'Trellis/Attendance-Change/steps/Summary.md'), 'utf8').includes('In short'));
    await w.click('Change approval mode'); await w.until(`document.querySelectorAll('.pilot tbody tr').length===3`); assert.match(await w.run(`return document.querySelector('.pilot').innerText`) as string, /Approved version 1[\s\S]*Approved the plan/); await pic(w, '64-alone-decisions'); assert.deepEqual(await w.run(cut), []);
    await w.run(`document.querySelector('.pilot td button').click()`); await w.until(`document.querySelector('.ft')?.innerText.includes('approved this in your place')`); await w.click('Checks'); await w.until(`document.querySelector('.kind .why')?.innerText.includes('The reason it claims')`); await pic(w, '65-alone-checks'); await w.click('History'); await w.until(`document.querySelector('.sheet').innerText.includes('in your place')`); assert.ok(!(await w.run(`return document.querySelector('.sheet').innerText`) as string).includes('approved by you')); await w.click('Close');
    await w.click('Change approval mode'); await w.click('Switch to Manual approval'); await w.until(`document.querySelector('.ft')?.innerText.includes('Switch to AI approval')`); assert.equal(await w.run(`return document.querySelectorAll('.pilot tbody tr').length`), 3); await pic(w, '66-alone-off'); await w.click('Close'); await w.until(`document.querySelector('.mode-pill')?.innerText==='Manual approval'`); assert.ok(!/AI/.test(await w.run(`return document.querySelector('.goalrow').innerText`) as string), 'no button offers it'); await pic(w, '67-you-decide'); await w.click('Change approval mode'); await w.until(`document.querySelector('.ft')?.innerText.includes('Switch to AI approval')`); await w.click('Close');
    await w.run(`[...document.querySelectorAll('.nd')].find(b=>b.innerText.includes('Summary')).click()`); await w.click('Run again'); await w.until(`document.querySelector('.ft')?.innerText.includes('Approve')`); await w.click('Close'); await w.until(`document.querySelector('.say')?.innerText.includes('waits for your approval')`);
  } finally { await w.close(); }
});

test('a new project asks only at key decisions, and the pause says what went on and what is open', { timeout: 60_000 }, async () => {
  const add = (id: string, name: string, opens: string[]) => ({ do: 'add', id, name, goal: `Write ${name}.`, opens, checks: ['No claim goes further than the data'], checker: 'none' });
  const f = fakes({ turns: [{ write: { 'Method.md': 'We compare two groups.' } }, { write: { 'Budget-justification.md': 'The total is 45,000 dollars.' } }], talk: [{ say: 'Three steps.', changes: [add('m', 'Method', ['question']), add('b', 'Budget justification', ['m']), add('s', 'Summary', ['b'])] }] }, { turns: [{}] }), home = folderFor('keys');
  const w = await launch({ ...f.env, TRELLIS_HOME: join(home, 'Trellis') });
  try {
    await w.until(`document.querySelector('#question')&&!document.querySelector('.load')`); await w.type('#question', 'Write an email to parents.'); await w.click('Use Quick draft'); await w.until(`document.querySelector('.tpl [aria-pressed=true]').innerText==='Quick draft'`); await w.click('Let the coordinator plan it');
    const endless = `[...document.getAnimations()].filter(a=>a.effect.getTiming().iterations===Infinity).map(a=>a.animationName).join()`; assert.equal(await w.run(`return ${endless}`), '', 'nothing moves for ever while nobody works');
    // a choice never moves the question, the other choices or what stands below them
    const places = (what: string) => w.run(`return JSON.stringify([...document.querySelectorAll('${what}')].map(e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width].map(Math.round)}))`), all = '.start h1,#question,.tpl button,.seg button,.start .save', top = '.start h1,#question,.tpl button';
    for (const plan of ['Let the coordinator plan it', 'Research Paper']) { await w.click(plan); await w.settle(); const was = await places(all); for (const x of ['Ask me at every step', 'Let AI make every decision', 'Ask me at key decisions', ...(plan === 'Research Paper' ? ['Standard', 'Rigorous', 'Basic'] : [])]) { await w.click(x); await w.settle(); assert.equal(await places(all), was, x); } }
    const box = await places(top); await w.click('Quick draft'); await w.settle(); assert.equal(await places(top), box); await w.click('Let the coordinator plan it'); await w.type('#question', 'Write an email to parents.'); await w.settle(); assert.equal(await places(top), box, 'also while you type');
    await w.type('#question', 'Did attendance change?'); await pic(w, '68-keys-new'); assert.deepEqual(await w.run(cut), []); await w.click('Send');
    await w.until(`document.querySelectorAll('.nd.new').length===3`); await w.click('See the details'); await w.until(`document.querySelectorAll('.plan section').length===3`);
    assert.deepEqual(await w.run(`return [...document.querySelectorAll('.plan section')].map(e=>/Goes on without asking you/.test(e.innerText))`), [true, false, false]);
    await w.click('Approve and start'); await w.until(`document.querySelector('[aria-label^="Open Budget justification ("].ask')`, 20000); assert.equal(await w.run(`return document.querySelector('.mode-pill').innerText`), 'Key decisions');
    assert.match(await w.run(`return document.querySelector('.say').innerText`) as string, /Budget justification is written\. 2 things to check before you approve\./);
    await w.click('Review draft'); await w.until(`document.querySelector('.sheet details.why')`); await w.run(`document.querySelector('.sheet details.why').open=true`);
    assert.match(await w.run(`return document.querySelector('.sheet details.why').innerText`) as string, /1 step went on without you since your last approval[\s\S]*Method · v1 · Checked by programs only/);
    assert.match(await w.run(`return document.querySelector('.ft').innerText`) as string, /^2 things to check before you approve\. View flagged text · 1 Open checks/); await pic(w, '68b-keys-pause'); assert.deepEqual(await w.run(cut), []);
    await w.click('Close'); await w.click('Change approval mode'); await w.until(`document.querySelector('.pilot')?.innerText.includes('It always stops at Budget justification and Summary.')`); await pic(w, '68c-keys-mode'); assert.deepEqual(await w.run(cut), []);
    await w.click('Switch to Manual approval'); await w.until(`document.querySelector('.ft')?.innerText.includes('Switch to Key decisions')`); assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('from a question to an approved result, and back again', { timeout: 60_000 }, async () => {
  const good = '# Did attendance change?\n\nYes. It rose **2.3 points** in the schools that moved, and 0.5 points in the others.\n\n| Group | Change |\n|---|---|\n| Moved later | 2.3 |\n| Did not move | 0.5 |\n\nThe data say: "Moved later,10,90.1,92.4" [attendance.csv]\n\n<script>window.hacked = true</script> [a link](https://example.com)\n\nThese data cannot show why it changed.';
  const f = fakes({ turns: [{ write: { 'Report.md': 'It rose: "Moved later,10,90.1,99.9" [attendance.csv]' }, ms: 700 }, { write: { 'Report.md': good }, ms: 300 }, { write: { 'Report.md': `${good}\n\nSecond run.` } }] }, { turns: [{ ms: 400 }, { pass: [true, false], reason: 'The last sentence says more than the files do.', quote: 'Second run.' }] });
  const home = folderFor('home'), csv = join(home, 'attendance.csv'); writeFileSync(csv, 'group,schools,before,after\nMoved later,10,90.1,92.4\nDid not move,14,90.3,90.8\n');
  const env = { ...f.env, TRELLIS_HOME: join(home, 'Trellis'), TRELLIS_PICK: csv }, w = await launch(env);
  try {
    // while it leaves, the loading page still fills the window, and its logo lands on the logo of the page behind it
    await w.until(`document.querySelector('.load')`); await w.run(`const l=document.querySelector('.load');new MutationObserver((_,o)=>{if(!l.classList.contains('out'))return;o.disconnect();const f=l.querySelector('.lw'),box=e=>{const b=e.getBoundingClientRect();return [b.x,b.y,b.width,b.height]},was=f.style.transition;f.style.transition='none';const a=box(f.querySelector('.knot')),b=box(document.querySelector('.cen .knot'));f.style.transition=was;window.left={full:l.clientWidth===innerWidth&&l.clientHeight===innerHeight,off:Math.max(...a.map((x,i)=>Math.abs(x-b[i])))}}).observe(l,{attributes:true,attributeFilter:['class']})`);
    await w.until(`document.querySelector('.ls.on')`); if (shots) { await w.wait(450); await w.shot(join(shots, '0-opening.png')); }
    await w.until(`document.querySelector('.load.full')||(document.querySelector('#question')&&!document.querySelector('.load'))`);
    if (shots) { await w.wait(1300); await w.shot(join(shots, '0-ready.png')); } await w.until(`document.querySelector('#question')&&!document.querySelector('.load')`); const left = await w.run(`return window.left`) as { full: boolean; off: number }; assert.ok(left.full && left.off < 1.5, JSON.stringify(left));
    const middle = await w.run(`const a=document.querySelector('.cen .knot').getBoundingClientRect(),b=document.querySelector('.cen').lastElementChild.getBoundingClientRect(),c=document.querySelector('.gb').getBoundingClientRect();return [(a.top+b.bottom)/2-innerHeight/2,(c.left+c.right)/2-innerWidth/2]`) as number[]; assert.ok(middle.every((x) => Math.abs(x) < 3), `the page is in the middle of the window: ${middle}`);
    await w.type('#question', 'Did attendance change after schools started later?'); await w.click('Attach files'); await w.until(`document.querySelector('.chip')`);
    assert.match(await w.run(`return document.querySelector('.save').innerText`), /Saved in a new folder in .*Trellis/); await pic(w, '1-new'); assert.ok(await w.run(`const r=(s)=>document.querySelector(s).getBoundingClientRect();return r('.gb.big').right-r('.gb.big .b.k').right<20&&r('.gb.big [aria-label="Attach files"]').left-r('.gb.big').left<20`), 'files at the left of the box, Send at the right'); assert.deepEqual(await w.run(cut), []);
    await w.click('Send'); await w.until(`document.querySelector('.goalrow')`); await w.until(`document.querySelector('.say')?.innerText.includes('Hello.')`); await pic(w, '1b-empty');
    await fields(w); await w.type('[aria-label="Name of the step"]', 'Report'); await w.type('#goal', 'Answer the question from the files.'); await w.click('attendance'); await choose(w, 'Checks the work', 'gpt-test-1');
    for (const c of ['Every number agrees with the files', 'No claim goes further than the files']) { await w.type('[aria-label="A new check in plain words"]', c); await w.click('Add'); }
    assert.equal(await w.run(`return document.querySelectorAll('.base .new').length`), 2); await pic(w, '1c-add'); await w.click('Add the step'); await w.until(`document.querySelector('.goalrow')`); await pic(w, '2-ready');
    const folder = join(home, 'Trellis', 'Attendance-Change');
    assert.deepEqual(filesOf(folder), ['data/attendance.csv', 'steps/Question.md']);
    assert.deepEqual(await w.run(`return [...document.querySelectorAll('.st')].map(s=>s.dataset.from+'>'+s.dataset.to).sort()`), ['attendance>report', 'question>report']);

    await w.click('Generate draft'); await w.until(`document.querySelector('.fl')`); if (shots) await w.shot(join(shots, '3-working.png'));
    await w.until(`document.querySelector('.nd.ask')`); await pic(w, '4-needs-you'); assert.ok(!existsSync(join(folder, 'steps/Report.md')));
    await w.click('Review draft'); await w.until(`document.querySelector('.doc table')`); await w.until(`document.querySelector('.ev .sourced')&&document.querySelectorAll('.ev').length>=4`); await pic(w, '5-draft');
    assert.equal(await w.run('return window.hacked'), undefined); assert.equal(await w.run(`return document.querySelectorAll('.doc a,.doc script').length`), 0);
    await w.click('Checks'); await w.until(`document.querySelectorAll('.res li').length===4&&!document.querySelector('.res .failed')`); await pic(w, '6-checks');
    await w.click('Approve'); await w.until(`!document.querySelector('.sheet')&&document.querySelector('.goalrow')`); assert.equal(readFileSync(join(folder, 'steps/Report.md'), 'utf8'), good);

    // an input changed in another program
    writeFileSync(join(folder, 'steps/Question.md'), 'Did attendance change in small schools?\n'); await w.run(`window.dispatchEvent(new Event('focus'))`);
    await w.until(`document.body.innerText.includes('Question was changed outside Trellis')`); await w.click('See it'); await w.until(`document.querySelector('.two')`); await pic(w, '7-edited');
    await w.click('Use the changed file'); await w.until(`document.querySelector('.ft').innerText.includes('Report is out of date')`); await w.click('Close'); await w.until(`document.querySelector('.nd.redo')`); await pic(w, '8-out-of-date');

    // a check that does not pass needs a reason
    await w.click('Run again'); await w.until(`document.querySelector('.nd.ask')`, 15000); await w.click('Review draft'); await w.click('Checks'); await w.until(`document.querySelector('.res .failed')`); await pic(w, '9-failed');
    assert.ok(await w.run(`return [...document.querySelectorAll('button')].find(b=>b.innerText==='Accept anyway').disabled`));
    await w.type('[aria-label="Why you accept it anyway"]', 'It is only a first look'); await w.click('Accept anyway'); await w.until(`!document.querySelector('.sheet')`); await w.click('Open Report');
    await w.click('History'); await w.until(`document.querySelectorAll('td b').length===2`); await pic(w, '10-history');
    await w.click('Restore'); await w.until(`document.querySelectorAll('td b').length===3`); assert.equal(readFileSync(join(folder, 'steps/Report.md'), 'utf8'), good);
    await w.click('Edit instructions'); await w.until(`document.querySelector('#goal')`); await pic(w, '11-edit'); await w.type('#goal', 'My own words.'); await pic(w, '11-edit-own'); await w.click('Restore the original instructions'); await w.until(`document.querySelector('#goal').value==='Answer the question from the files.'&&![...document.querySelectorAll('button')].some(b=>b.innerText==='Restore the original instructions')`); await w.click('Wait, then lock it'); await w.click('Save changes'); await w.until(`document.querySelector('.ft')?.innerText.includes('Approved and locked')`);

    // the question can be changed here too
    await w.click('Close'); await w.click('Open Question'); await w.until(`document.querySelector('.doc')`); await w.click('Edit Question'); await w.until(`document.querySelector('#give')?.value==='Did attendance change in small schools?'`);
    assert.ok(await w.run(`return [...document.querySelectorAll('button')].find(b=>b.innerText==='Save changes').disabled`), 'nothing was changed yet'); await w.type('#give', 'Did attendance change in large schools?'); await pic(w, '11b-question');
    assert.match(await w.run(`return document.querySelector('.ft').innerText`) as string, /Report would have to be done again/); assert.deepEqual(await w.run(cut), []);
    await w.click('Save changes'); await w.until(`document.querySelector('.doc')?.innerText.includes('large schools')`); await pic(w, '11c-question-saved'); assert.equal(readFileSync(join(folder, 'steps/Question.md'), 'utf8'), 'Did attendance change in large schools?\n');
    // and the work starts again from there, or the coordinator first looks whether the plan still fits
    assert.match(await w.run(`return document.querySelector('.ft').innerText`) as string, /Report is out of date[\s\S]*Report will be unlocked for this/); assert.deepEqual(await w.run(cut), []);
    await w.click('Update the plan'); await w.until(`!document.querySelector('.sheet')&&document.querySelector('.say')?.innerText.includes('Hello.')`); await pic(w, '11d-plan'); assert.match(await w.text(), /You: I have changed Question/);
    await w.click('Open Question'); await w.click('Start again'); await w.until(`!document.querySelector('.sheet')`); await w.until(`document.querySelector('.nd.ask')`, 15000); await w.click('Open Question'); await w.until(`document.querySelector('.doc')`); assert.ok(!/out of date|Start again/.test(await w.run(`return document.querySelector('.ft').innerText`) as string), 'nothing is old any more'); await pic(w, '11e-again'); await w.click('Close'); await w.click('Open Report'); await w.until(`/Updated because Question changed/.test(document.querySelector('.revision-review')?.innerText)&&!document.querySelector('.revision-review').innerText.includes('Loading')`); await pic(w, '11f-updated'); assert.deepEqual(await w.run(cut), []);
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

/** What the window cuts off or lays over something else. */
const cut = `return [...document.querySelectorAll('button,h1,h2,.msg p')].filter(e=>e.getClientRects().length&&!e.closest('.scr,.page')).filter(e=>{const r=e.getBoundingClientRect();return r.left<0||r.right>innerWidth+1||r.top<0||r.bottom>innerHeight+1}).map(e=>e.innerText||e.ariaLabel)`;
const overlaps = `const l=[...document.querySelectorAll('.nd>b,.nd em,.nd small')].filter(e=>e.innerText&&e.checkVisibility({visibilityProperty:true})).map(e=>[e,e.getBoundingClientRect()]);const o=[];l.forEach(([a,r],i)=>l.slice(i+1).forEach(([b,q])=>{if(a.closest('.nd')!==b.closest('.nd')&&r.left<q.right-1&&q.left<r.right-1&&r.top<q.bottom-2&&q.top<r.bottom-2)o.push(a.innerText+' / '+b.innerText)}));return o`;

test('a project with many steps goes on by itself, and shows a change before it is saved', { timeout: 60_000 }, async () => {
  const f = fakes({ turns: [{ write: { 'Sources.md': 'Fine.' }, ms: 300 }, { write: { 'Method.md': 'Fine.' }, ms: 500 }] }), data = folderFor('data'), folder = join(folderFor('home'), 'Study');
  const s = make(folder, [], { needs: ['question'] }, 'Do later school start times improve attendance?');
  const add = (id: string, needs: string[], more = {}) => ({ do: 'add' as const, id, set: step({ name: id[0]!.toUpperCase() + id.slice(1), needs, ...more }) });
  s.change([add('sources', ['question'], { auto: true }), add('method', ['question', 'sources']), add('analysis', ['method'], { worker: codex, checker: claude }), add('findings', ['method', 'analysis']), add('slides', ['sources', 'findings']), add('letter', ['findings']), { do: 'change', id: 'report', set: { needs: ['sources', 'method', 'findings'] } }]);
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: folder }));
  let w = await launch({ ...f.env, TRELLIS_DATA: data }); const ready = async () => { await w.until(`document.querySelector('.load.full')||(document.querySelector('.nav:not(.every)')&&!document.querySelector('.load'))`); await w.run(`window.dispatchEvent(new Event('keydown'))`); await w.project(); };
  try {
    await ready(); await pic(w, '20-many'); assert.deepEqual(await w.run(overlaps), []); await w.click('Start'); await w.until(`document.querySelector('[data-node-id=sources].work, [data-node-id=method].work')`); await pic(w, '21-many-working');
    await w.until(`document.querySelector('.nd.ask')`); assert.match(await w.text(), /Method is written\./); assert.ok(existsSync(join(folder, 'steps/Sources.md')) && !existsSync(join(folder, 'steps/Method.md')));
    await w.click('Review draft'); await w.until(`document.querySelector('.doc')`); await w.click('Connections'); await w.until(`document.querySelector('.links')`); await pic(w, '22-connections');
    await w.click('Approve'); await w.until(`!document.querySelector('.sheet')&&document.querySelector('[aria-label^="Open Analysis ("].ask')`);
    // what a change would spread to is drawn too
    await w.click('Open Method'); await w.click('If changed'); await w.until(`document.querySelectorAll('.st.spread').length>=4`); await w.settle(); await pic(w, '22b-if-changed'); assert.match(await w.run(`return document.querySelector('.ifs').innerText`), /Sources\s+Not affected\s+It does not use Method/); await w.click('Close');
    // a change is drawn first
    await w.click('Open Sources'); await w.click('More actions for Sources'); await w.click('Remove step from plan'); await w.until(`document.querySelector('.nd.cut')`); assert.match(await w.run(`return document.querySelector('.ft').innerText`), /Method, Report and Slides would open what it opened\. Method and Analysis would have to be done again/, 'a draft that waits for approval counts too'); await w.settle(); await pic(w, '23-remove'); assert.deepEqual(await w.run(overlaps), []);
    await w.click('Keep it'); await w.until(`!document.querySelector('.nd.cut')`); await w.click('Edit instructions'); await w.until(`document.querySelector('#goal')`); await w.click('Letter'); await w.until(`document.querySelectorAll('.base .new').length===1`); await pic(w, '24-edit-many');
    await w.click('Save changes'); await w.until(`document.querySelector('.dh .tabs')`); await w.click('More actions for Sources'); await w.click('Remove step from plan'); await w.click('Remove from plan'); await w.until(`document.querySelector('.goalrow')`); assert.ok(!await w.run(`return !!document.querySelector('[aria-label^="Open Sources ("]')`));
    await onMap(w, 'Add a step'); await w.until(`document.querySelector('.why')`); await w.click('Sources'); await w.until(`document.querySelector('[aria-label^="Open Sources ("].on')`); assert.deepEqual(w.problems, []); await w.close();
    w = await launch({ ...f.env, TRELLIS_DATA: data }, [1000, 680]); await ready(); await pic(w, '25-many-small'); assert.deepEqual(await w.run(cut), []); assert.deepEqual(await w.run(overlaps), []);
  } finally { await w.close(); }
});

test('a whole project by talking to the coordinator, with every decision a click', { timeout: 60_000 }, async () => {
  const long = 'The method compares two groups of schools before and after the change. '.repeat(9);
  const f = fakes({ turns: [{ write: { 'Method.md': 'Compare both groups.' }, ms: 300 }, { write: { 'Report.md': 'It rose.' }, ms: 200 }], talk: [
    { ms: 700, say: 'I suggest **two steps**: first agree how to compare the schools, then write the report. I assumed the numbers are percentages.', changes: [
      { id: 'method', name: 'Method', goal: 'Choose a fair way to compare the schools that moved with those that did not.', opens: ['question', 'attendance'], checks: ['It names what the data cannot show'] },
      { id: 'report', name: 'Report', goal: 'Answer the question with the method.', opens: ['attendance', 'method'], checks: ['Every number agrees with the data', 'It follows the method'], waits: false }] },
    { ms: 300, say: long, show: 'method' },
    { say: 'I suggest a short letter to parents as a last step.', changes: [{ id: 'letter', name: 'Letter', goal: 'Tell parents.', opens: ['report'], checks: ['It is short'], worker: 'gpt-test-1' }, { do: 'change', id: 'method', goal: 'Choose a fair way, and explain it simply.' }] },
    { ms: 60_000 }] });
  const home = folderFor('home'), csv = join(home, 'attendance.csv'), folder = join(home, 'Trellis', 'Attendance-Change'); writeFileSync(csv, 'group,before,after\nMoved,90.1,92.4\n');
  const w = await launch({ ...f.env, TRELLIS_HOME: join(home, 'Trellis'), TRELLIS_PICK: csv });
  const enter = (shift = false) => w.run(`document.querySelector('#chat').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',shiftKey:${shift},bubbles:true,cancelable:true}))`), value = () => w.run(`return document.querySelector('#chat').value`);
  try {
    await w.until(`document.querySelector('#question')&&!document.querySelector('.load')`); await w.type('#question', 'Did attendance change?'); await w.click('Attach files'); await w.until(`document.querySelector('.chip')`);
    assert.ok(!(await w.text()).includes('looks like a short job')); await w.click('Ask me at every step'); await w.click('Send'); await w.until(`document.querySelector('.msg')?.innerText.includes('Thinking')`); await pic(w, '30-thinking');
    await w.until(`document.querySelectorAll('.nd.new').length===2`); await pic(w, '31-proposed'); assert.ok(!await w.run(`return !!document.querySelector('.msg .lk')`), 'nothing is hidden, so nothing more is offered'); assert.deepEqual(filesOf(folder), ['data/attendance.csv', 'steps/Question.md']); assert.match(await w.text(), /Proposed plan: 2 steps and 2 inputs/); assert.deepEqual(await w.run(cut), []); assert.deepEqual(await w.run(overlaps), []);
    await w.click('See the details'); await w.until(`document.querySelectorAll('.plan section').length===2`); await pic(w, '32-details'); assert.match(await w.run(`return document.querySelector('.plan').innerText`), /Goes on without asking you/);
    await w.click('Approve and start'); await w.until(`document.querySelector('.nd.ask')`); assert.ok(!await w.run(`return !!document.querySelector('.sheet')`));

    // asking about an open step, with a draft that is never lost
    await w.click('Review draft'); await w.type('#chat', 'Why this method?'); await enter(true); assert.equal(await value(), 'Why this method?'); await w.click('Close'); assert.equal(await value(), '', 'project chat has its own draft'); await w.click('Open Method'); assert.equal(await value(), 'Why this method?'); await enter();
    await w.until(`document.querySelector('.say').innerText.includes('compares two groups')`); assert.equal(await value(), ''); await pic(w, '33-reply-in-sheet'); await w.click('Close'); await w.until(`document.querySelector('.msg .lk')`); await pic(w, '34-reply'); assert.deepEqual(await w.run(cut), []);
    const asked = readFileSync(join(f.dir, 'asked.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).at(-1); assert.match(asked.input, /has Method open while writing/); assert.match(asked.input, /Compare both groups\./); assert.ok(!asked.input.includes(home));

    await w.click('Review draft'); await w.click('Approve'); await w.until(`document.querySelector('[aria-label^="Open Report ("].on')`, 15000); assert.equal(readFileSync(join(folder, 'steps/Report.md'), 'utf8'), 'It rose.');
    await w.click('More for this project'); await w.until(`document.querySelector('.menu')`); await w.click('Project folder'); await w.until(`document.querySelectorAll('.fls tbody tr').length===7`); await pic(w, '34b-folder'); assert.match(await w.run(`return document.querySelector('.fls').innerText`), /Report\.md[\s\S]*Made by Claude Test 1 from attendance and Method/); await w.click('attendance.csv'); await w.until(`document.querySelectorAll('.data tbody tr').length===1`); await pic(w, '34c-table'); await w.click('Close');
    await w.type('#chat', 'Add a letter to parents'); await w.click('Send'); await w.until(`document.querySelector('.nd.new')`); await pic(w, '35-second-plan'); await w.right('.goalrow', -300, 160); assert.deepEqual(await w.run(`return [...document.querySelectorAll('.menu button')].map(b=>b.innerText)`), ['Add a step', 'Move all to their default positions'], 'also while a plan is proposed'); await w.run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`); await w.until(`!document.querySelector('.menu')`); await w.run(`document.querySelector('[aria-label^="Open Report"]').click()`); await w.until(`document.querySelector('.sheet h1')?.innerText==='Report'`); await pic(w, '35b-plan-on-a-step'); await w.click('See the proposed plan'); await w.until(`document.querySelectorAll('.plan').length===2`); assert.ok(await w.run(`const mid=(e)=>{const r=e.getBoundingClientRect(),t=document.querySelector('.talk').getBoundingClientRect();return (r.left+r.right)/2-(t.left+t.right)/2},of=(q)=>[...document.querySelectorAll(q)];return of('.by-you>.said').length>0&&of('.by-you>.said').every(e=>mid(e)>0)&&of('.m:not(.by-you)>:is(.said,.doc)').length>0&&of('.m:not(.by-you)>:is(.said,.doc)').every(e=>mid(e)<0)`), 'the person is on the right, the others on the left'); await w.run(`document.querySelector('.scr').scrollTop=0`); await pic(w, '36a-conversation-top'); await w.run(`document.querySelector('.scr').scrollTop=1e5`); await pic(w, '36-conversation');
    assert.match(await w.run(`return document.querySelector('.plan.open').innerText`), /Method and Report would have to be done again/); await w.click('Not now'); await w.until(`document.querySelector('.plan.declined')`); await w.click('Close'); assert.ok(!await w.run(`return !!document.querySelector('.nd.new,.nd.redo')`));

    await w.type('#chat', 'Something slow'); await enter(); await w.until(`document.body.innerText.includes('Stop answer')`); await w.click('Stop answer'); await w.until(`document.querySelector('.say').innerText.includes('You stopped the answer')`); assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('a PDF is shown as pages and as text, and a paper is made from it', { timeout: 60_000 }, async () => {
  const f = fakes({ turns: [{ write: { 'Paper.tex': PAPER } }] });
  const home = folderFor('home'), paper = join(home, 'Smith 2020.pdf'); writeFileSync(paper, pdf(['School start times\nAttendance rose by 1.8 points.', 'Second page.']));
  const w = await launch({ ...f.env, TRELLIS_HOME: join(home, 'Trellis'), TRELLIS_PICK: paper });
  try {
    await w.until(`document.querySelector('#question')&&!document.querySelector('.load')`); await w.type('#question', 'Did attendance change?'); await w.click('Attach files'); await w.until(`document.querySelector('.chip')`);
    await w.click('Send'); await w.until(`document.querySelector('[aria-label^="Open Smith"]')`); await w.run(`document.querySelector('[aria-label^="Open Smith"]').click()`);
    await w.until(`document.querySelector('iframe.pages')`); await new Promise((r) => setTimeout(r, 1200)); await pic(w, '40-pdf');
    await w.click('Zoom out');
    await w.until("document.querySelector('.pdf-zoom .zoom-level')?.innerText === '90%'");
    assert.ok(await w.run("return document.querySelector('iframe.pages').clientWidth < document.querySelector('.pdf-viewport').clientWidth"));
    await w.click('Text the agents read'); await w.until(`document.querySelector('.bd pre')?.innerText.includes('[page 2]')`); await pic(w, '41-pdf-text');

    // from the PDF to a typeset paper
    await w.click('Connections'); await fields(w, 'Add a step that uses this'); await w.type('[aria-label="Name of the step"]', 'Paper'); await w.type('#goal', 'Write a one-page paper.'); await w.click('Typeset PDF, with LaTeX'); await w.until(`document.querySelectorAll('.tst li').length===4&&document.querySelector('.tst').innerText.includes('Text fits inside the PDF pages')`); await pic(w, '42-latex-step');
    await w.type('[aria-label="A new check in plain words"]', 'It is one page'); await w.click('Add'); await w.click('Add the step'); await w.until(`document.querySelector('.msg').innerText.includes('will write Paper')`);
    await w.until(`[...document.querySelectorAll('button:enabled')].some(b => b.getClientRects().length && b.innerText.trim().startsWith('Generate draft'))`);
    await w.click('Generate draft'); await w.until(`document.querySelector('.nd.ask')`, 30000);
    await w.click('Review draft'); await w.until(`document.querySelector('.pdf-page canvas')`); await new Promise((r) => setTimeout(r, 1200)); await pic(w, '43-paper'); await w.click('Change models'); await w.until(`document.querySelector('[aria-label="Does the work"]')&&!document.querySelector('.pdf-page canvas')`); await pic(w, '43b-paper-models'); await w.click('Cancel'); await w.until(`document.querySelector('.pdf-page canvas')`); assert.deepEqual(await w.run(`return [...document.querySelectorAll('.ibs button')].map(b=>b.getAttribute('aria-label')+(b.title?'':'!'))`), ['More actions for Paper', 'Larger', 'Close']); await pic(w, '180-icons'); await w.click('Larger'); await w.settle(); await pic(w, '181-icons-large'); await new Promise((r) => setTimeout(r, 700)); await pic(w, '45-larger'); await w.click('Evidence'); await w.until(`document.querySelector('.ev .sourced')`); await pic(w, '45c-larger-evidence'); assert.equal(await w.run(`return document.querySelector('.map') ? getComputedStyle(document.querySelector('.map')).display : 'none'`), 'none'); await w.click('Smaller'); await w.run(`document.querySelector('.ev .sourced button').click()`); await w.until(`document.querySelector('.ev ol')?.innerText.includes('Smith-2020.pdf')`); await pic(w, '45b-evidence'); await w.click('LaTeX'); await w.until(`[...document.querySelectorAll('.bd pre')].some(e=>e.innerText.includes('documentclass'))`); await w.click('Checks'); await w.until(`document.querySelectorAll('.res li').length===5&&[...document.querySelectorAll('.kind')].at(-1).innerText.includes('It is one page')`); await pic(w, '44-paper-checks');
    assert.match(await w.run(`return [...document.querySelectorAll('.res')].map(e=>e.innerText).join()`), /It has 1 page\.[\s\S]*Smith-2020\.pdf, page 1[\s\S]*title of 1 reference was found/); await w.click('Approve'); await w.until(`!document.querySelector('.sheet')&&document.querySelector('.goalrow')`);
    assert.deepEqual(filesOf(join(home, 'Trellis', 'Attendance-Change')), ['documents/Paper.pdf', 'documents/Paper.tex', 'papers/Smith-2020.pdf', 'steps/Question.md']);
    // asking for a change, about selected words, and setting the answer aside with a reason
    await w.click('Open Paper'); await w.click('Evidence'); await w.until(`document.querySelector('.ev .part p')`); await w.run(`const t=document.querySelector('.ev .part p').firstChild;getSelection().setBaseAndExtent(t,0,t,22)`); await w.until(`document.querySelector('.ft').innerText.includes('Revise selected passage')`); await w.click('Revise selected passage'); await w.until(`document.querySelector('.mark-ctx')?.innerText.includes('Marked passage (v1)')`); await w.click('Cancel'); await w.run(`getSelection().removeAllRanges()`); await w.until(`document.querySelector('.ft').innerText.includes('Ask for a change')`); await w.click('Ask for a change'); await w.click('Keep this instruction'); await w.type('#wish', 'Say that it is one district'); await pic(w, '46-ask-change'); await w.click('Send'); await w.until(`!document.querySelector('#wish')&&document.querySelector('.ft')?.innerText.includes('passed')`, 30000); await w.click('Checks'); await w.until(`[...document.querySelectorAll('.kind')].map(e=>e.innerText).join().includes('What was asked for was done: Say that it is one district')`); await pic(w, '47-change-checked');
    await w.click('Set aside'); await w.type('#wish', 'It became vague'); await w.click('Set it aside'); await w.until(`document.querySelector('.ft').innerText.includes('Approved')`);
    await w.click('History'); await w.until(`document.querySelectorAll('.told li').length===2`); await pic(w, '48-told'); await w.click('Take it back'); await w.until(`document.querySelectorAll('.told li').length===1`); assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('sources are found, shown, chosen, and only then used', { timeout: 60_000 }, async () => {
  const f = fakes({ turns: [{ write: { 'Report.md': 'A review says "Attendance rose by 1.8 points" [Sources.md, muller2020].' } }], talk: [{ say: 'I suggest a search first, then a report.', changes: [{ id: 'src', name: 'Sources', goal: 'Find studies on start times.', opens: ['question'], checks: ['It has a review'], format: 'sources' }, { id: 'rep', name: 'Report', goal: 'Answer the question.', opens: ['question', 'src'], checks: ['It is clear'] }] }] });
  const home = folderFor('home'), folder = join(home, 'Trellis', 'Attendance-Change'), net = await web(), w = await launch({ ...f.env, TRELLIS_HOME: join(home, 'Trellis'), TRELLIS_WEB: net.at });
  try {
    await w.until(`document.querySelector('#question')&&!document.querySelector('.load')`); await w.type('#question', 'Did attendance change?'); await w.click('Send'); await w.until(`document.querySelectorAll('.nd.new').length===2`);
    await w.click('See the details'); await w.until(`document.querySelector('.plan')?.innerText.includes('never your files')`); await w.click('Approve and start'); await w.until(`document.querySelector('.nd.ask')`, 20000);
    await w.click('Review draft'); await w.until(`document.querySelectorAll('.src').length===3`); await pic(w, '50-sources'); assert.ok(!existsSync(join(folder, 'steps/Sources.md'))); await w.run(`document.querySelectorAll('.src input')[1].click()`); await w.until(`document.querySelector('.src.out')`); await w.run(`document.querySelectorAll('.src button')[1].click()`); await w.until(`document.querySelector('.one-src h2').innerText===document.querySelectorAll('.src b')[1].innerText`); await pic(w, '51-choosing');
    await w.click('Approve 2 sources'); await w.until(`document.querySelectorAll('.src').length===2&&!document.querySelector('.src input')`); await w.run(`document.querySelector('.src button').click()`); await w.until(`document.body.innerText.includes('Copies of 1 of 1 papers')`); await w.click('Add full text only'); await w.until(`document.body.innerText.includes('Full text added')`); await pic(w, '52-approved'); assert.ok(existsSync(join(folder, 'papers/Muller-2020.pdf'))); assert.ok(!readFileSync(join(folder, 'steps/Sources.md'), 'utf8').includes('wei2018'));
    await w.click('Close'); await w.until(`document.querySelector('.nd.ask')`, 15000); await w.click('Review draft'); await w.click('Checks'); await w.until(`[...document.querySelectorAll('.res')].map(e=>e.innerText).join().includes('1 quote was found word for word')`); await w.click('Close');
    await fields(w); await w.click('List of sources'); await w.until(`document.body.innerText.includes('You see every source before it is used')`); await pic(w, '53-add-search'); assert.deepEqual(w.problems, []);
  } finally { await w.close(); net.close(); }
});

/** The voice of this Mac, as a WAV file, which is played again and again. Made without blocking, because the other tests run in this process too. */
const exec = promisify(execFile), wav = async (words: string) => { const dir = folderFor('voice'), a = join(dir, 'a.aiff'), b = join(dir, 'b.wav'); await exec('/usr/bin/say', ['-v', 'Samantha', '-o', a, `${words} [[slnc 1500]]`]); await exec('/usr/bin/afconvert', ['-f', 'WAVE', '-d', 'LEI16@48000', '-c', '1', a, b]); return b; };
const DRAFTS = [{ waitForPreview: true, step: { name: 'Comparison', goal: 'Compare the methods of the three papers.', opens: ['question'], checks: ['Every method is in the table'], page: [{ title: 'Methods', show: 'table', what: 'Each paper with its method.', beside: false }, { title: 'How it went', show: 'timeline', what: 'What came first.', beside: false }, { title: 'What stands out', show: 'cards', what: 'The main differences.', beside: false }, { title: 'Open questions', show: 'list', what: 'What the papers do not say.', beside: true }] }, note: 'I assumed the three papers are the ones you mean.' }, { step: { max_words: 300 }, note: 'It has a limit now.' }, { step: { goal: 'Write a letter to the parents.', checks: ['It names the date'] }, note: 'I left the date open.' }];
const PAGED = '# Comparison\n\nThree papers were compared.\n\n## Methods\n\n| Paper | Method |\n|---|---|\n| A | Survey |\n| B | Trial |\n\n## How it went\n\n- **2019** The survey.\n- **2021** The trial.\n\n## What stands out\n\n### Size\nThe trial is small.\n\n### Length\nThe survey is short.\n\n## Open questions\n\n- Who paid?\n';

/** Stands in for the speech model. It answers with the words only if it was given sound. */
const hearing = (dir: string) => { const at = join(dir, 'ear.cjs'); writeFileSync(at, `process.parentPort.on('message',({data:{id,sound}})=>process.parentPort.postMessage({id,text:sound.some(v=>Math.abs(v)>.02)?'Compare the three papers.':''}))`); return at; };

test('a step and its page are made from what the person says', { timeout: 60_000 }, async () => {
  const dir = folderFor('add'), f = fakes({ turns: [{ write: { 'Comparison.md': PAGED } }], drafts: DRAFTS }), ear = hearing(f.dir), s = make(join(dir, 'P'));
  const bytes = Buffer.alloc(300_000, 7), files = [['a.bin', bytes.length, createHash('sha256').update(bytes).digest('hex')]], host = createServer((_q, r) => { r.writeHead(200); r.write(bytes.subarray(0, 126_000)); setTimeout(() => r.end(bytes.subarray(126_000)), 1500); }); await new Promise<void>((ok) => host.listen(0, '127.0.0.1', ok));
  const data = folderFor('data'); writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: s.folder, recent: [{ id: s.project.id, folder: s.folder, name: 'P' }] }));
  const w = await launch({ ...f.env, TRELLIS_DATA: data, TRELLIS_MIC: 'yes', TRELLIS_VOICE: JSON.stringify({ helper: ear, from: `http://127.0.0.1:${(host.address() as AddressInfo).port}`, files }), SOUND: await wav('Compare the three papers in a table.') });
  try {
    await w.project(); await onMap(w, 'Add a step'); await w.until(`document.querySelector('#wish-step')`); await pic(w, '170-wish'); assert.equal(await w.run(`return !!document.querySelector('#goal')`), false, 'there is no form to fill in');
    // the first time, the speech model is downloaded, but only if the person wants it
    await w.click('Speak'); await w.until(`document.querySelector('.heard')?.innerText.includes('downloaded once')`); await pic(w, '177-model'); await w.click('Download it'); await w.until(`document.querySelector('.heard')?.innerText.includes('42%')`); await pic(w, '178-downloading'); await w.until(`document.querySelector('.heard')?.innerText.includes('is ready')`);
    // thrown away: nothing is written down
    await w.click('Speak'); await w.until(`document.querySelector('.rec time')`); await w.click('Throw the recording'); await w.until(`document.querySelector('.mic')`); assert.equal(await w.run(`return document.querySelector('#wish-step').value`), '');
    await w.click('Speak'); await w.until(`[...document.querySelectorAll('.lvl i')].some(e=>e.getBoundingClientRect().height>9)`); /* it shows that it hears something */ await w.wait(500); await pic(w, '171-speaking'); await w.click('Done speaking');
    await w.until(`document.querySelector('.making')`); assert.equal(await w.run(`return document.querySelector('#wish-step').value.trim()`), 'Compare the three papers.'); await pic(w, '172-making');
    writeFileSync(join(f.dir, 'preview-seen'), '');
    await w.until(`document.querySelectorAll('.blank .pane').length===4`); await w.settle(); await pic(w, '173-made'); assert.deepEqual(await w.run(cut), []); assert.deepEqual(await w.run(overlaps), []);
    const page = await w.run(`return document.querySelector('.sheet').innerText`); for (const x of ['Comparison', 'Compare the methods of the three papers.', 'I assumed the three papers', 'Open questions', 'Every method is in the table', 'Every part of its page is there']) assert.ok(page.includes(x), x);
    assert.equal(await w.run(`return document.querySelectorAll('.nd.new').length`), 1, 'the weave shows it before it is added'); assert.equal(JSON.parse(readFileSync(join(s.folder, '.trellis/project.json'), 'utf8')).steps.length, 2, 'nothing is in the plan yet');
    await w.type('#wish-step', 'At most 300 words.'); await w.click('Change it'); await w.until(`document.querySelector('.sheet').innerText.includes('At most 300 words')`); const asked = readFileSync(join(f.dir, 'drafts.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as string); assert.equal(asked.length, 2); assert.match(asked[1]!, /THE STEP AS IT IS NOW\n.*"Open questions"[\s\S]*At most 300 words\./); assert.equal(await w.run(`return document.querySelectorAll('.blank .pane').length`), 4, 'the rest stays as it was');
    await w.click('Details'); await w.until(`document.querySelector('#goal')?.value==='Compare the methods of the three papers.'`); await w.click('Its page'); await w.click('Add the step'); await w.until(`document.querySelector('[aria-label^="Open Comparison ("]')&&document.querySelector('.goalrow')`);
    await w.click('Open Comparison'); await w.click('Generate draft'); await w.until(`document.querySelectorAll('.pane.as-table tbody tr').length===2`, 15000); await w.settle(); await pic(w, '174-page'); assert.equal(await w.run(`return [document.querySelectorAll('.cds > .doc').length,document.querySelectorAll('.as-timeline li').length,document.querySelectorAll('.desk > aside .pane').length].join()`), '2,2,1'); assert.deepEqual(await w.run(cut), []);
    await w.click('Evidence'); await w.until(`document.querySelector('.ev')`); await w.click('Edit instructions'); await w.until(`document.querySelector('#goal')&&document.querySelector('#wish-step')`); await pic(w, '175-edit');
    // a step that has only a name gets instructions on request
    await w.click('Cancel'); await w.click('Close'); await w.until(`document.querySelector('.goalrow')`); await onMap(w, 'Add a step'); await w.until(`document.querySelector('#wish-step')`); await w.click('Set up step manually…'); await w.until(`document.querySelector('#goal')`); const offers = `[...document.querySelectorAll('button')].some(b=>b.innerText==='Suggest instructions')`; assert.equal(await w.run(`return ${offers}`), false);
    await w.type('[aria-label="Name of the step"]', 'Letter'); await w.until(offers); await pic(w, '176-suggest'); await w.click('Suggest instructions'); await w.until(`document.querySelector('.sheet').innerText.includes('Write a letter to the parents.')`); await pic(w, '176b-suggested'); assert.match(readFileSync(join(f.dir, 'drafts.jsonl'), 'utf8').trim().split('\n').at(-1)!, /Keep the name “Letter”/); assert.deepEqual(w.problems, []);
  } finally { await w.close(); host.close(); }
});

test('the right Option key: hold it to talk, or tap it to start and again to stop', { timeout: 40_000 }, async () => {
  const f = fakes({ turns: [{}] }), s = make(join(folderFor('key'), 'P')), data = folderFor('data'); writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: s.folder, recent: [{ id: s.project.id, folder: s.folder, name: 'P' }] }));
  const w = await launch({ ...f.env, TRELLIS_DATA: data, TRELLIS_MIC: 'yes', TRELLIS_VOICE: JSON.stringify({ helper: hearing(f.dir), files: [] }), SOUND: await wav('Compare the three papers in a table.') });
  const key = (type: 'down' | 'up', code = 'AltRight') => w.run(`(document.activeElement??document.body).dispatchEvent(new KeyboardEvent('key${type}',{code:'${code}',key:'${code === 'AltRight' ? 'Alt' : 'e'}',altKey:true,bubbles:true,cancelable:true}))`), tap = async () => { await key('down'); await key('up'); };
  const loud = `[...document.querySelectorAll('.lvl i')].some(e=>e.getBoundingClientRect().height>9)`, quiet = `!document.querySelector('.rec')&&![...document.querySelectorAll('.mic')].some(b=>b.disabled)`, chat = `document.querySelector('#chat').value.trim()`;
  try {
    await w.project(); assert.match(await w.run(`return document.querySelector('#chat').placeholder`), /hold right ⌥ to talk/); await w.run('document.activeElement?.blur()');
    await key('down'); await w.until(loud); await w.wait(500); await pic(w, '179-key'); await key('up'); await w.until(`${chat}==='Compare the three papers.'`); // held
    await w.type('#chat', ''); await w.until(quiet); await tap(); await w.until(loud); await w.wait(500); assert.ok(await w.run(`return !!document.querySelector('.rec time')`), 'after a tap it goes on listening'); await tap(); await w.until(`${chat}==='Compare the three papers.'`);
    await w.type('#chat', ''); await w.until(quiet); await key('down'); await w.until(loud); await key('down', 'KeyE'); await key('up'); await w.until(quiet); assert.equal(await w.run(`return ${chat}`), '', 'typing a letter with it records nothing');
    await key('down'); await w.wait(20); await w.run(`window.dispatchEvent(new Event('blur'))`); await key('up'); await w.until(quiet); assert.equal(await w.run(`return ${chat}`), '', 'nor does leaving the window');
    await onMap(w, 'Add a step'); await w.until(`document.querySelector('#wish-step')`); await w.run('document.activeElement?.blur()'); await tap(); await w.until(`document.querySelector('.sheet .rec time')`); await w.run(`window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true}))`); await w.until(quiet); assert.ok(await w.run(`return !!document.querySelector('#wish-step')`), 'Esc ends only the recording');
    await w.run(`document.querySelector('#chat').focus()`); await tap(); await w.until(`document.querySelector('.ask .rec time')&&!document.querySelector('.sheet .rec')`); await tap(); await w.until(quiet); assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('without the microphone the window says so and offers the way out', { timeout: 30_000 }, async () => {
  const f = fakes({ turns: [{}] }), w = await launch({ ...f.env, TRELLIS_HOME: folderFor('home'), TRELLIS_MIC: 'no', TRELLIS_VOICE: '{"files":[],"helper":"/dev/null"}' });
  try { await w.until(`document.querySelector('#question')&&!document.querySelector('.load')`); await w.click('Speak'); await w.until(`document.querySelector('.heard .lk')`); assert.match(await w.run(`return document.querySelector('.heard').innerText`), /does not let Trellis use the microphone\. Open System Settings/); await pic(w, '176-no-microphone'); assert.deepEqual(w.problems, []); } finally { await w.close(); }
});

test('an analysis shows its report, figure, checks and programs', { timeout: 90_000 }, async () => {
  const f = fakes({ turns: [{}], program: FIRST, report: REPORT }, { turns: [{}], program: SECOND }), home = folderFor('home'), csv = join(home, 'attendance.csv'), folder = join(home, 'Trellis', 'Attendance-Change'); writeFileSync(csv, DATA);
  const w = await launch({ ...f.env, TRELLIS_HOME: join(home, 'Trellis'), TRELLIS_PICK: csv, TRELLIS_PYTHON: PYTHON });
  try {
    await w.until(`document.querySelector('#question')&&!document.querySelector('.load')`); await w.type('#question', 'Did attendance change?'); await w.click('Attach files'); await w.until(`document.querySelector('.chip')`); await w.click('Send'); await w.until(`document.querySelector('.msg')?.innerText.includes('Hello.')`);
    await fields(w); await w.type('[aria-label="Name of the step"]', 'Analysis'); await w.type('#goal', 'Compare the change in attendance.'); await w.click('Results of a program'); await w.until(`document.querySelectorAll('.tst li').length===5`); if (await w.run(`return document.querySelector('[aria-label="What it can open"] .tog[aria-pressed=false]')!==null`)) await w.click('attendance'); await pic(w, '60-add-analysis'); assert.deepEqual(await w.run(cut), []);
    await w.type('[aria-label="A new check in plain words"]', 'It says what is uncertain'); await w.click('Add'); await w.click('Add the step'); await w.until(`document.querySelector('.msg').innerText.includes('write and run a program for Analysis')`); await w.click('Run experiment'); await w.until(`document.querySelector('.nd.ask')`, 60000);
    await w.click('Review draft'); await w.until(`document.querySelector('.ev img')`); assert.equal(await w.run(`return document.querySelector('.flip [aria-pressed=true]').innerText`), 'Report', 'what was found comes before the code'); await w.click('Code and numbers'); await w.until(`document.querySelector('.fig img')?.naturalWidth>300&&document.querySelectorAll('.nums tbody tr').length===2&&document.querySelector('.code').innerText.includes('groupby')`); await pic(w, '61-code'); assert.match(await w.run(`return document.querySelector('.desk aside').innerText`), /Both programs agree/); await w.click('The second'); await w.until(`document.querySelector('.code').innerText.includes('DictReader')`); await pic(w, '63-second'); await w.click('Report'); await w.until(`document.querySelector('.ev img')`); await pic(w, '61-report'); await w.click('Checks'); await w.until(`document.querySelectorAll('.res li.passed').length===4&&document.querySelectorAll('.res li.partly').length===1&&document.querySelectorAll('.res li.unchecked').length===1`); await pic(w, '62-analysis-checks');
    assert.ok(!existsSync(join(folder, 'results'))); await w.click('Approve'); await w.until(`!document.querySelector('.sheet')&&document.querySelector('.goalrow')`); assert.deepEqual(filesOf(folder).filter((f) => /^(code|results)/.test(f)), ['code/Analysis/program.py', 'code/Analysis/second-program.py', 'code/Analysis/trellis.py', 'results/Analysis/change.pdf', 'results/Analysis/change.png', 'results/Analysis/printed.txt', 'results/Analysis/results.json', 'results/Analysis/second-results.json']); assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('a skill is recommended, chosen, used, renewed, and taken out', { timeout: 60_000 }, async () => {
  const f = fakes({ turns: [{ write: { 'Report.md': 'It rose.' } }] }), home = folderFor('home'), mine = join(home, 'bus-letters'), file = join(mine, 'SKILL.md'), text = '---\nname: bus-letters\ndescription: Writes letters about buses to families.\n---\n\n1. Say when the bus comes, to the minute.\n2. Be kind.\n'; mkdirSync(mine); writeFileSync(file, text); writeFileSync(join(mine, 'send.py'), 'x');
  const w = await launch({ ...f.env, TRELLIS_HOME: join(home, 'Trellis'), TRELLIS_PICK_SKILL: mine });
  try {
    await w.until(`document.querySelector('#question')&&!document.querySelector('.load')`); await w.click('Settings'); await w.click('Skills'); await w.until(`document.querySelectorAll('.skr').length===4`); await pic(w, '69-skills'); assert.deepEqual(await w.run(cut), []); assert.match(await w.run(`return document.querySelector('.skd').innerText`), /github\.com\/Adkid-Zephyr[\s\S]*License: MIT/); await w.click('Add from a folder'); await w.until(`document.querySelectorAll('.skr').length===5&&document.querySelector('.skd h2').innerText==='Bus letters'`); assert.match(await w.run(`return document.querySelector('.skd').innerText`), /From a folder of yours[\s\S]*Say when the bus comes[\s\S]*One program in it\. Trellis does not run it/); await w.click('Read the full instructions'); await w.until(`document.querySelector('.skd pre')?.innerText.includes('Be kind')`); await pic(w, '70-library'); assert.deepEqual(await w.run(cut), []); await w.click('Settings');
    await w.type('#question', 'Did attendance change?'); await w.click('Send'); await w.until(`document.querySelector('.goalrow')`);
    await fields(w); await w.type('[aria-label="Name of the step"]', 'Report'); await w.type('#goal', 'Compare what the sources say.'); await pic(w, '71-step-skill'); await w.click('Choose a skill'); await w.until(`document.querySelector('.skr em')?.innerText==='Recommended'&&document.querySelector('.skd h2').innerText==='Human writing'`); await pic(w, '72-chooser'); assert.match(await w.run(`return document.querySelector('.skills').innerText`), /Recommended by Claude Test 1\. You decide\.[\s\S]*read like a person wrote it/); assert.deepEqual(await w.run(cut), []);
    await w.click('Bus letters'); await w.click('Use this skill'); await w.until(`document.querySelector('.skc b')?.innerText==='Bus letters'`); assert.equal(await w.run(`return document.querySelector('#goal').value`), 'Compare what the sources say.'); await w.click('Add the step'); await w.until(`document.querySelector('.msg').innerText.includes('will write Report')&&!document.querySelector('.sheet')`); await w.click('Generate draft'); await w.until(`document.querySelector('.nd.ask')`, 15000); await w.click('Review draft'); await w.until(`document.querySelector('.who').innerText.includes('with the skill Bus letters')`); await w.click('Approve'); await w.until(`!document.querySelector('.sheet')&&document.querySelector('.goalrow')`);
    writeFileSync(file, text.replace('to the minute', 'and where')); await w.click('Settings'); await w.click('Skills'); await w.until(`document.querySelectorAll('.skr').length===5`); await w.click('Bus letters'); await w.click('Add from a folder'); await w.until(`document.querySelector('.upd')?.innerText.includes('and where')&&document.querySelector('.upd').innerText.includes('to the minute')`); await pic(w, '73-renewed'); await w.click('Use it for Report'); await w.until(`!document.querySelector('.upd')`); await w.click('Take it out'); await w.click('Take it out'); await w.until(`document.querySelectorAll('.skr').length===4`); await w.click('Settings'); await w.until(`document.body.innerText.includes('out of date')`); assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('settings: skills are added from GitHub, renewed, taken out and put back', { timeout: 60_000 }, async () => {
  const net = await web(), dir = mkdtempSync(join(tmpdir(), 'trellis-sk-')), s = make(join(dir, 'Study')), data = join(dir, 'data'); mkdirSync(data); writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: s.folder })); const w = await launch({ ...fakes({ turns: [{}] }).env, TRELLIS_DATA: data, TRELLIS_WEB: net.at }), says = (t: string) => w.until(`document.body.innerText.includes(${JSON.stringify(t)})`), rows = (n: number) => w.until(`document.querySelectorAll('.skr').length===${n}`);
  try {
    await w.project(); await w.click('Settings'); await w.click('Skills'); await rows(4); await w.click('Add from GitHub'); await w.type('.cnx input', 'https://github.com/some-one/nothing'); await w.click('Look at it'); await says('it is private'); await w.type('.cnx input', 'https://github.com/some-one/bus-skills'); await w.click('Look at it'); await says('2 skills are there'); await says('Trellis has not reviewed it'); await rows(2); await pic(w, '150-github'); assert.deepEqual(await w.run(cut), []);
    await w.click('Add this skill'); await rows(5); await w.until(`document.querySelector('.skd h2').innerText==='Bus letters'`); await says('github.com/Some-One/bus-skills'); await says('License: Be Nice License 1.0'); await w.click('Get the newest version'); await says('You have the newest version.'); await pic(w, '151-from-github'); assert.deepEqual(await w.run(cut), []);
    await w.click('Take it out'); await w.click('Take it out'); await rows(4); await w.click('Human writing'); await w.click('Take it out'); await w.click('Take it out'); await rows(3); await says('They came with Trellis'); await pic(w, '152-taken-out'); assert.deepEqual(await w.run(cut), []); await w.click('Put back'); await rows(4); await w.until(`document.querySelector('.skd h2').innerText==='Human writing'`); assert.deepEqual(w.problems, []);
  } finally { await w.close(); net.close(); }
});

test('language: the window speaks it, agents are told, and your own words stay', { timeout: 60_000 }, async () => {
  const f = fakes({ turns: [{ write: { 'Read-it.md': 'Attendance rose.' } }], talk: [{ say: 'Guten Tag.' }] }, { turns: [{}] }), home = folderFor('language'), data = folderFor('data'), s = make(join(home, 'Settings'), [], { name: 'Read it', needs: ['question'] }); writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: s.folder }));
  let w = await launch({ ...f.env, TRELLIS_DATA: data }); const speak = async (tag: string) => { await w.run(`const e=document.querySelector('.lang select');e.value='${tag}';e.dispatchEvent(new Event('change',{bubbles:true}))`); await w.until(`document.documentElement?.lang==='${tag}'&&!!document.querySelector('.lang select')`); }, text = () => w.run(`return document.body.innerText`) as Promise<string>;
  try {
    await w.project(); await w.type('#chat', 'Not sent yet'); await w.click('Settings'); await w.click('Appearance'); await speak('de'); await pic(w, '85-german'); assert.match(await text(), /Einstellungen/); assert.deepEqual(await w.run(cut), []); assert.equal(JSON.parse(readFileSync(join(data, 'settings.json'), 'utf8')).language, 'de');
    await w.run(`document.querySelector('.top .nav:not(.every)').click()`); await w.until(`document.querySelector('.goalrow')`); assert.equal(await w.run(`return document.querySelector('#chat').value`), 'Not sent yet'); assert.match(await text(), /0 von 1/); assert.match(await w.run(`return document.querySelector('.wv').innerText`), /Read it/, 'the name of a step is yours'); await pic(w, '86-german-project');
    await w.run(`document.querySelector('.ask .b.k').click()`); await w.until(`document.body.innerText.includes('Guten Tag.')`); await w.run(`document.querySelector('.msg .b.k').click()`); await w.until(`!!document.querySelector('.nd.ask')`, 20000); assert.match(readFileSync(join(f.dir, 'asked.jsonl'), 'utf8'), /The person reads German/); assert.match(readFileSync(join(f.dir, 'claude-saw-0.json'), 'utf8'), /The person reads German/);
    await w.run(`document.querySelector('.nd.ask').click()`); await w.until(`!!document.querySelector('.sheet .ft')`); await w.run(`document.querySelectorAll('.tabs button')[1].click()`); await w.until(`!!document.querySelector('.res')`); await pic(w, '87-german-checks'); assert.ok(!/Every quote matches|You have not decided|Checked by programs/.test(await text()), await text());
    for (const [tag, word] of [['ja', '設定'], ['ar', 'الإعدادات']] as const) { await w.run(`document.querySelector('.gear:not(.here)').click()`); await w.until(`!!document.querySelector('.setn')`); await w.run(`document.querySelectorAll('.setn button')[2].click()`); await w.until(`!!document.querySelector('.lang')`); await speak(tag); assert.ok((await text()).includes(word)); await pic(w, `88-${tag}`); await w.run(`document.querySelector('.top .nav:not(.every)').click()`); await w.until(`document.querySelector('.goalrow')`); await pic(w, `89-${tag}-project`); await w.run(`document.querySelector('.nd.ask').click()`); await w.until(`!!document.querySelector('.sheet .ft')`); await pic(w, `89-${tag}-sheet`); await w.run(`document.querySelector('.ib').click()`); }
    assert.equal(await w.run(`return document.documentElement.dir`), 'rtl'); assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('settings: models for every step, the look of the window, and project folders', { timeout: 60_000 }, async () => {
  const f = fakes({ turns: [{}], usage: { five_hour: { utilization: 2, resets_at: '2026-12-22T13:10:00Z' }, seven_day: { utilization: 54.6, resets_at: '2026-12-27T16:00:00Z' }, other: null } }), home = folderFor('home'), data = folderFor('data'), env = { ...f.env, TRELLIS_DATA: data, TRELLIS_HOME: join(home, 'Trellis'), TRELLIS_PICK_HOME: join(home, 'Research') };
  const old = make(join(home, 'Old project')); const s = make(join(home, 'P')); s.change([{ do: 'add', id: 'talk', set: step({ name: 'Slides', needs: ['report'] }) }]); s.setCoordinator({ ...claude, effort: 'high' });
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: s.folder, recent: [{ id: s.project.id, folder: s.folder, name: s.project.name }, { id: old.project.id, folder: old.folder, name: 'Old one' }, { id: 'gone', folder: join(home, 'Gone'), name: 'Lost one' }] }));
  const plan = () => JSON.parse(readFileSync(join(s.folder, '.trellis/project.json'), 'utf8')), bg = `getComputedStyle(document.querySelector('.app')).backgroundColor`;
  let w = await launch(env);
  try {
    await w.project(); await w.click('Settings'); // the list of sections stays where it is, on short and on long pages, also after scrolling
    const places: string[] = [], tall = new Set<boolean>(); for (const n of ['Agents and models', 'Skills', 'Appearance', 'Project folders', 'Devices', 'Skills', 'Agents and models']) { await w.click(n); await w.until(`document.querySelector('.setn [aria-pressed=true]').innerText===${JSON.stringify(n)}`); await new Promise((r) => setTimeout(r, 250)); const [at, long] = await w.run(`const p=document.querySelector('.page'),b=document.querySelector('.setn').getBoundingClientRect();const x=[b.left+' '+b.top+' '+b.width,p.scrollHeight>p.clientHeight];p.scrollTop=9999;return x`); places.push(at); tall.add(long); }
    assert.equal(new Set(places).size, 1, places.join(' | ')); assert.equal(tall.size, 2, 'both short and long pages were seen'); await w.until(`document.querySelector('.ag').innerText.includes('45% left')`); assert.match(await w.run(`return document.querySelector('.ag').innerText`), /This session, 5 hours\s+98% left[\s\S]*This week\s+45% left[\s\S]*Codex[\s\S]*did not say how much/); await pic(w, '80-agents'); assert.deepEqual(await w.run(cut), []);
    const lines: number[][] = await w.run(`return [...document.querySelectorAll('.models .mp')].map(e=>[e.offsetHeight,...[...e.querySelectorAll('select')].map(x=>x.offsetWidth)])`); assert.equal(lines.length, 8); assert.ok(lines.every(([h]) => h! < 40), 'a model and how hard it thinks stand on one line'); assert.ok(lines.every(([, model, effort]) => model! >= 100 && effort! >= 70), 'model and reasoning selectors remain usable in both tables');
    await w.click('Saving allowance'); await w.until(`document.querySelector('.seg [aria-pressed=true]')?.innerText==='Saving allowance'`); assert.equal(plan().coordinator.effort, 'high'); await w.click('Apply to'); await w.until(`!document.querySelector('.preset-preview')`); assert.deepEqual(plan().steps.filter((x: { worker?: object }) => x.worker).map((x: { worker: { model: string; effort: string }; checker: { model: string; effort: string } }) => [x.worker.model, x.worker.effort, x.checker.model, x.checker.effort]), [['claude-quick-1', 'low', 'gpt-test-1', 'low'], ['claude-quick-1', 'low', 'gpt-test-1', 'low']]); assert.equal(plan().coordinator.model, 'claude-quick-1');
    await w.run(`const e=document.querySelector('[aria-label="Slides: does the work"]');e.value='gpt-test-1';e.dispatchEvent(new Event('change',{bubbles:true}))`); await w.until(`document.body.innerText.includes('Custom per-step models')`); assert.deepEqual([plan().steps.at(-1).worker.provider, plan().steps.at(-1).checker.provider], ['codex', 'claude']);

    await w.click('Appearance'); await w.until(`document.querySelectorAll('.tile').length===8`); await pic(w, '81-look'); assert.deepEqual(await w.run(cut), []); await w.click('Loom'); const was = await w.run(`return ${bg}`);
    for (const [i, name] of ['Midnight', 'Pine', 'Slate', 'High contrast', 'Daylight', 'Linen'].entries()) { await w.click(name); await pic(w, `82-${i}-${name.split(' ')[0]!.toLowerCase()}`); } assert.notEqual(await w.run(`return ${bg}`), was);
    const choose = (name: string, v: string) => w.run(`const e=document.querySelector('[aria-label="${name}"]');e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('change',{bubbles:true}))`), face = (of: string) => w.run(`return getComputedStyle(document.querySelector('${of}')).fontFamily`); await w.until(`document.querySelectorAll('[aria-label="App font"] optgroup option').length>20`, 25000); await choose('App font', 'Avenir Next'); await choose('Code font', 'Courier New'); assert.match(await face('.setn'), /Avenir Next/); assert.match(await face('.smp code'), /Courier New/); assert.match(await face('.smp.doc'), /Avenir Next/); await w.run(`document.querySelector('.fnt').scrollIntoView({block:'center'})`); await pic(w, '84-fonts'); assert.deepEqual(await w.run(cut), []);
    await choose('Reading font', 'serif'); await w.click('Off'); await w.click('Solid'); assert.match(await w.run(`return getComputedStyle(document.querySelector('.smp')).fontFamily`), /serif/); assert.equal(await w.run(`return getComputedStyle(document.querySelector('.kl path')??document.body).animationName`), 'none');

    await w.click('Project folders'); await w.until(`document.querySelectorAll('.in table')[0]?.rows.length===3`); await pic(w, '83-folders'); assert.deepEqual(await w.run(cut), []); await w.click('Change'); await w.until(`document.querySelector('.dfl').innerText.includes('Research')`); await w.click('Remove Lost one'); await w.until(`document.querySelector('.leave')?.innerText.includes('only the entry in Trellis')`); await w.click('Remove from project list'); await w.until(`!document.body.innerText.includes('Lost one')`);
    await assert.rejects(w.run(`await window.trellis.openAt('/etc')`), /not in your list/); await w.run(`[...document.querySelectorAll('.in button')].find(b=>b.innerText==='Open').click()`); await w.until(`document.querySelector('.goalrow')`); assert.equal(JSON.parse(readFileSync(join(data, 'settings.json'), 'utf8')).last, old.folder);
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
  w = await launch(env); try { // the look stays, from the first moment
    await w.until(`document.documentElement.dataset.strand==='solid'`); await w.until(`document.activeElement?.id==='question'&&!document.querySelector('.load')&&!document.querySelector('.goalrow')`); await pic(w, '86-first'); await w.project(); await pic(w, '84-linen-project'); assert.doesNotMatch(await w.run(`return getComputedStyle(document.querySelector('.say .doc')).fontFamily`), /ui-serif/); assert.equal(await w.run(`return document.documentElement.dataset.tone`), 'light'); await fields(w); await pic(w, '85-linen-step'); await w.click('Close without'); await w.click('Trellis'); await w.until(`document.querySelector('.save')?.innerText.includes('Research')`);
    // the logo leads to a new project from everywhere, also when it is already open, and the models for new work are in Settings only
    const asks = () => w.until(`document.activeElement?.id==='question'`), leave = () => w.run(`document.activeElement.blur()`); await asks(); await leave(); await w.click('Trellis'); await asks(); await w.click('All projects'); await w.click('Trellis'); await asks(); await w.click('Settings'); await w.click('Trellis'); await asks(); assert.equal(await w.run(`return document.querySelectorAll('select').length`), 0); await pic(w, '86-new-project');
    await w.click('Settings'); await w.until(`document.querySelector('.models.usual')`); await w.run(`const s=document.querySelector('[aria-label="Checks new steps"]'),t=document.querySelector('[aria-label="Does the work in new steps"]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(t,'claude-quick-1');t.dispatchEvent(new Event('change',{bubbles:true}))`); await w.until(`document.querySelector('[aria-label="Does the work in new steps"]').value==='claude-quick-1'`); await pic(w, '87-usual'); await w.click('Skills'); await w.until(`document.querySelectorAll('.ski').length>=4`); await pic(w, '88-skills');
    await w.run(`document.querySelector('.switcher').click()`); await w.until(`document.querySelector('.goalrow')`); await fields(w); await w.until(`document.querySelector('[aria-label="Does the work"]')?.value==='claude-quick-1'`); assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('several projects at once: one is watched while another works, and a result goes from one to the next', { timeout: 60_000 }, async () => {
  const f = fakes({ turns: [{ write: { 'Findings.md': 'It rose by 2 points.' }, ms: 1200 }, { write: { 'Draft.md': 'We ask for money.' } }, { write: { 'Findings.md': 'It rose by 3 points.' } }] }), home = folderFor('home'), data = folderFor('data');
  const study = make(join(home, 'School start times'), [], { name: 'Method', needs: ['question'] }, 'Did attendance change after schools started later?'); study.change([{ do: 'add', id: 'f', set: step({ name: 'Findings', needs: ['question'] }) }, { do: 'add', id: 'p', set: step({ name: 'Paper', needs: ['f', 'method'] }) }]);
  const grant = make(join(home, 'District grant'), [], { name: 'Outline' }, 'Apply for a district grant'), bus = make(join(home, 'Bus survey'), [], { name: 'Letter' }, 'Ask families about the bus');
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: study.folder, recent: [...[study, grant, bus].map((s) => ({ id: s.project.id, folder: s.folder, name: s.project.name })), { id: 'x', folder: join(home, 'Lost'), name: 'Family interviews' }] }));
  const w = await launch({ ...f.env, TRELLIS_DATA: data }), inList = (name: string) => w.run(`[...document.querySelectorAll('.prow')].find(b=>b.innerText.includes(${JSON.stringify(name)})).click()`), page = async (name: string) => { await w.until(`document.querySelector('.goalrow h1')?.innerText.includes(${JSON.stringify(name)})`); };
  try {
    await w.project(); await w.until(`document.querySelector('.nav.every')`); await w.run(`await window.trellis.go(['findings'])`); await w.until(`document.querySelector('.nd.work')`);
    await w.click('All projects'); await w.until(`document.querySelectorAll('.prow').length===4&&document.querySelectorAll('.mn').length>=8&&document.querySelector('.every header').innerText.includes('1 working')&&document.querySelector('.every header').innerText.includes('1 not found')`); await inList('District grant'); await page('district grant');
    assert.ok(!/Add a step|Bring in/.test(await w.run(`return document.querySelector('.goalrow').innerText`) as string), 'the map offers these');
    await w.right('.goalrow', -300, 160); await pic(w, '90-more'); assert.ok(await w.run(`const t=[...document.querySelectorAll('.menu button')].map(b=>b.innerText);return t.includes('Bring in a result')&&!t.includes('Project folder')`)); await w.run(`[...document.querySelectorAll('.menu button')].find(b=>b.innerText==='Bring in a result').click()`); await w.until(`document.querySelector('.bring')`); await pic(w, '91-bring'); await w.click('Bring in Findings from Did attendance'); await w.until(`document.querySelector('.goalrow')&&document.body.innerText.includes('From Did attendance change')`);
    await fields(w); await w.type('[aria-label="Name of the step"]', 'Draft'); await w.type('#goal', 'Write the proposal.'); await w.click('Findings'); await w.click('Question'); await w.click('Add the step'); await w.until(`document.querySelector('.goalrow')`);
    await w.until(`document.querySelector('.cnt')?.innerText==='1'`, 15000); await pic(w, '92-grant'); await w.click('All projects'); await w.until(`document.querySelector('.msg').innerText.includes('pending approval')`); await pic(w, '93-all'); assert.deepEqual(await w.run(cut), []);
    assert.deepEqual(await w.run(touched), []); assert.equal(await w.run(`return document.querySelectorAll('.between').length`), 1); await w.click('Review now'); await w.until(`document.querySelector('.doc')?.innerText.includes('2 points')`); await w.click('Approve'); await w.until(`!document.querySelector('.sheet')&&document.querySelector('.goalrow')`);
    await w.click('All projects'); await w.until(`!document.querySelector('.cnt')`); await pic(w, '94-all-linked'); await inList('District grant'); await page('district grant'); await w.run(`await window.trellis.go(['draft'])`); await w.until(`document.querySelector('.nd.ask')`, 15000); await w.click('Review draft'); await w.until(`document.querySelector('.ft')`); await w.click('Approve'); await w.until(`!document.querySelector('.sheet')&&document.querySelector('.goalrow')`);

    await w.click('All projects'); await inList('Did attendance'); await w.until(`document.querySelector('.sheet h1')?.innerText==='Findings'`); await w.click('Run again'); await w.until(`document.querySelector('.ft').innerText.includes('passed')`, 15000); await w.click('Approve'); await w.until(`document.querySelector('.cnt')?.innerText==='1'`); await w.click('All projects'); await w.until(`document.querySelector('.prow em')`); await pic(w, '95-newer'); await inList('District grant'); await w.until(`document.querySelector('.sheet h1')?.innerText==='Draft'`); await w.click('Overview'); await page('district grant'); await pic(w, '96-grant-newer');
    await w.click('See it'); await w.until(`document.querySelector('.two')?.innerText.includes('3 points')`); assert.match(await w.run(`return document.querySelector('.ft').innerText`), /Draft would have to be done again/); await pic(w, '97-compare'); await w.click('Use the newer version'); await w.until(`document.body.innerText.includes('It rose by 3 points')&&!document.querySelector('.two')`); await w.click('History'); await w.until(`document.querySelector('table').innerText.includes('version 2 there')`); await w.click('Close'); await w.until(`document.querySelector('.goalrow')&&document.body.innerText.includes('Out of date')`);
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('the coordinator of all projects answers, suggests, and only a click connects them', { timeout: 60_000 }, async () => {
  const link = (item: string, used_by: string[]) => ({ project: 'did-attendance-change-after-schools-star', item, into: 'apply-for-a-district-grant', used_by });
  const f = fakes({ turns: [{ write: { 'Findings.md': 'It rose by 2 points.' } }], overall: [{ say: 'Start with the study. Its **findings** wait for your approval, and the grant could use them.', show_project: 'did-attendance-change-after-schools-star', show_item: 'findings', ms: 700 }, { say: 'The draft of the grant can open the findings of your study.', links: [link('findings', ['draft'])] }, { say: 'Two more could help.', links: [link('method', ['draft']), link('question', [])] }] }), home = folderFor('home'), data = folderFor('data');
  const study = make(join(home, 'School start times'), [], { name: 'Method', needs: ['question'] }, 'Did attendance change after schools started later?'); study.change([{ do: 'add', id: 'f', set: step({ name: 'Findings', needs: ['question'] }) }]);
  const grant = make(join(home, 'District grant'), [], { name: 'Aims' }, 'Apply for a district grant'); grant.change([{ do: 'add', id: 'd', set: step({ name: 'Draft', needs: ['aims'] }) }]);
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: study.folder, recent: [study, grant].map((s) => ({ id: s.project.id, folder: s.folder, name: s.project.name })) }));
  const w = await launch({ ...f.env, TRELLIS_DATA: data }), ask = async (text: string) => { await w.type('#chat', text); await w.click('Send'); }, says = (text: string) => w.until(`document.querySelector('.msg')?.innerText.includes(${JSON.stringify(text)})`, 15000);
  try {
    await w.project(); await w.run(`await window.trellis.go(['findings'])`); await w.until(`document.querySelector('.nd.ask')`, 15000);
    await w.click('All projects'); await w.until(`document.querySelectorAll('.prow').length===2`); assert.ok(await w.run(`return !!document.querySelector('.gb.ask .mic[aria-label="Speak instead of typing"]')&&!document.querySelector('[aria-label="Add files to the project"]')`)); await ask('What should I look at first?'); await says('Thinking'); await says('Start with the study'); await pic(w, '101-answer'); assert.equal(await w.run(`return document.querySelector('#chat').value`), '');
    await ask('Use the findings in the grant'); await says('can open the findings'); await w.until(`document.querySelectorAll('.between.new').length===1`); await says('Copies Findings from'); await pic(w, '102-suggestion'); assert.deepEqual(await w.run(cut), []); assert.deepEqual(await w.run(touched), []);
    await w.click('Approve'); await w.until(`document.querySelectorAll('.between').length===1&&!document.querySelector('.between.new')`);
    await ask('What else?'); await says('Two more could help'); await w.click('See the 2 suggestions'); await w.until(`document.querySelectorAll('.plan.open').length===2`); await pic(w, '103-details'); await w.click('Approve Method'); await w.until(`document.querySelectorAll('.plan.approved').length===2`); await w.click('Not now: Question'); await w.until(`document.querySelector('.plan.declined')`); await pic(w, '104-decided'); await w.click('Close');
    await w.until(`document.querySelectorAll('.between').length===2`); await says('pending approval'); await pic(w, '105-after'); await w.click('Conversation'); await w.click('Open Findings'); await w.until(`document.querySelector('.ft')?.innerText.includes('passed')`); assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('a smaller window, stopping, opening again, and a moved folder', { timeout: 60_000 }, async () => {
  const f = fakes({ turns: [{ hang: true }] }), data = folderFor('data'), folder = join(folderFor('home'), 'Bus times'), notes = join(folderFor('files'), 'Interview with a very long file name about buses.md'), plan = join(folderFor('files'), 'Plan.txt');
  writeFileSync(notes, 'The 7:40 bus is full.'); writeFileSync(plan, 'Ask ten families.');
  make(folder, [notes, plan], { goal: 'Answer.', checks: ['It answers'], minutes: 10, tries: 1 }, 'Why do so many students in the outer districts miss the first bus of the morning, and what would help them most?');
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: folder }));
  const env = { ...f.env, TRELLIS_DATA: data }, begin = async () => { const w = await launch(env, [900, 640]); await w.until(`document.querySelector('.load.full')||(document.querySelector('.nav:not(.every)')&&!document.querySelector('.load'))`); await w.run(`window.dispatchEvent(new Event('keydown'))`); await w.project(); return w; };
  let w = await begin();
  try {
    await pic(w, '15-small'); assert.deepEqual(await w.run(cut), []);
    await w.click('Open Report'); await w.until(`document.querySelector('.sheet')`); await w.settle(); await pic(w, '16-small-sheet'); assert.deepEqual(await w.run(cut), []);
    await w.click('Edit instructions'); await w.until(`document.querySelector('#goal')`); await pic(w, '17-small-edit'); assert.deepEqual(await w.run(cut), []); await w.click('Cancel'); await w.click('Close');
    await w.click('Generate draft'); await w.until(`document.querySelector('.nd.work')`); await w.until(`document.querySelector('.msg').innerText.includes('Stop')`); await w.click('Stop'); await w.until(`document.body.innerText.includes('You stopped this')`);
    assert.deepEqual(w.problems, []); await w.close();
    w = await begin(); assert.match(await w.text(), /You stopped this/); await w.close();
    renameSync(folder, `${folder} moved`); w = await launch(env, [900, 640]); await w.until(`document.querySelector('.load.halt')`); await pic(w, '13-halt'); await w.click('Continue'); await w.until(`document.querySelector('.lost')&&!document.querySelector('.load')`); await pic(w, '14-moved');
    assert.ok(!existsSync(folder), 'a moved folder is asked about, never made again');
  } finally { await w.close(); }
});

test('settings: disconnecting an agent and signing in again', { timeout: 60_000 }, async () => {
  const f = fakes({ turns: [{ hang: true }], sign: { ms: 0 } }), data = folderFor('data'), s = make(join(folderFor('home'), 'P')), env = { ...f.env, TRELLIS_DATA: data }, claudes = `document.querySelector('.ag section')`; writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: s.folder }));
  let w = await launch(env); const open = async () => { await w.project(); }, says = (t: string) => w.until(`${claudes}?.innerText.includes(${JSON.stringify(t)})`);
  const kept = () => JSON.parse(readFileSync(join(data, 'settings.json'), 'utf8')).accounts, mine = join(data, 'sign-ins/claude');
  try {
    await open(); await w.click('Generate draft'); await w.until(`document.querySelector('.goalrow+*')&&document.body.innerText.includes('Working')`); await w.click('Settings'); await says('me@example.org, Pro'); await says('Uses the sign-in of Claude Code on this computer'); await pic(w, '120-account'); assert.deepEqual(await w.run(cut), []);
    await w.click('Disconnect'); await says('Claude Code itself stays signed in'); await pic(w, '121-disconnect'); assert.deepEqual(await w.run(cut), []); await w.click('Keep it'); await w.click('Disconnect'); await w.click('Disconnect Claude'); await says('Disconnected'); await says('This computer is signed in as me@example.org'); await pic(w, '122-disconnected'); assert.match(await w.run(`return document.querySelector('[aria-label="Report: does the work"]').selectedOptions[0].text`), /not connected/); assert.deepEqual(await w.run(cut), []); assert.deepEqual(kept(), { claude: 'off' });
    await w.click('Did attendance'); await w.until(`document.body.innerText.includes('stopped')`); await w.close();
    w = await launch(env); await open(); await w.click('Run'); await w.until(`document.body.innerText.includes('Claude is disconnected')`); await pic(w, '123-waits'); assert.equal((await w.text()).split('Claude is disconnected').length, 2, 'said once'); await w.click('Open Settings'); await says('Disconnected');
    await w.click('Sign in to another account'); await says('Finish signing in in your browser'); await w.until(`document.querySelector('[aria-label="Code from the page"]')`); await pic(w, '124-sign-in'); assert.deepEqual(await w.run(cut), []); await w.click('Cancel'); await says('Sign in to another account'); assert.ok(!existsSync(mine)); assert.equal(await w.run(`return !!document.querySelector('.in > .err')`), false);
    f.set({ turns: [{ write: { 'Report.md': 'It rose.' } }], sign: { code: true } }); await w.click('Sign in to another account'); await w.until(`document.querySelector('[aria-label="Code from the page"]')`); await w.type('[aria-label="Code from the page"]', 'abc'); await w.click('Send'); await says('own@example.org, Max'); await says('Signed in for Trellis only'); await pic(w, '125-own'); assert.ok(existsSync(mine));
    await w.click('Disconnect'); await says('Trellis signs out of this account'); await w.click('Disconnect Claude'); await says('Disconnected'); assert.ok(!existsSync(mine)); await w.click('Use this computer'); await says('me@example.org, Pro'); assert.ok(!existsSync(join(f.dir, 'SIGNED-OUT-THE-COMPUTER')));
    f.set({ signedIn: false, turns: [] }); await w.click('Check again'); await says('Claude is signed out'); await w.click('Sign in'); await says('own@example.org'); assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('settings: another service is connected with a key, and checks the work of Claude', { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'trellis-svc-')), data = join(dir, 'data'), f = fakes({ turns: [{ write: { 'Report.md': 'Attendance rose.' } }] }, { turns: [] }), seen: string[] = [];
  const lab = createServer(async (q, r) => { let b = ''; for await (const x of q) b += x; if (q.headers.authorization !== 'Bearer stand-in') return void r.writeHead(401).end('{}'); if (q.url === '/v1/models') return void r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: ['gemini-test-1', 'claude-other', 'qwen-test-2'].map((id) => ({ id })) }));
    const text = JSON.parse(b).messages[0].content as string; seen.push(text); r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { content: text.includes('"ready"') ? '{"ready":true}' : JSON.stringify({ unsupported: [], checks: [...text.matchAll(/^(check-\d+): /gm)].map((m) => ({ id: m[1], pass: true, reason: 'The lab agrees.', quote: '', missing: '' })) }) } }] })); });
  await new Promise<void>((ok) => lab.listen(0, '127.0.0.1', ok));
  const s = make(join(dir, 'Study')); mkdirSync(data); writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: s.folder })); const w = await launch({ ...f.env, TRELLIS_DATA: data }), says = (t: string) => w.until(`document.body.innerText.includes(${JSON.stringify(t)})`);
  try {
    await w.project(); await w.click('Settings'); await w.click('Another service'); await w.type('.cnx input', 'University AI'); await w.type('.cnx .fl:nth-of-type(2) input', `http://127.0.0.1:${(lab.address() as { port: number }).port}/v1`); await w.type('.cnx input[type=password]', 'wrong'); await pic(w, '130-connect'); assert.deepEqual(await w.run(cut), []);
    await w.click('Connect'); await says('did not accept the key'); await w.type('.cnx input[type=password]', 'stand-in'); await w.click('Connect'); await says('Which models of University AI'); await says('qwen-test-2'); await w.run(`document.querySelectorAll('.mls input')[1].click()`); await w.run(`document.querySelectorAll('.mls input')[1].click()`); await pic(w, '131-models'); assert.deepEqual(await w.run(cut), []);
    await w.click('Use these 2 models'); await says('Connect another service'); await pic(w, '132-connected'); assert.ok(!(await w.run(`return document.documentElement.outerHTML`) as string).includes('stand-in')); assert.ok(!readFileSync(join(data, 'settings.json'), 'utf8').includes('stand-in'));
    const options = await w.run(`return [...document.querySelector('[aria-label="Report: checks it"]').options].map(o=>o.text)`) as string[]; assert.ok(options.includes('gemini-test-1') && !options.includes('claude-other'), String(options)); // never one more Claude to check Claude
    await w.run(`const e=document.querySelector('[aria-label="Report: checks it"]');e.value=[...e.options].find(o=>o.text==='gemini-test-1').value;e.dispatchEvent(new Event('change',{bubbles:true}))`); await w.until(`document.querySelector('[aria-label="Report: checks it"]').selectedOptions[0].text==='gemini-test-1'`); await w.click('Settings');
    await w.click('Generate draft'); await w.until(`document.body.innerText.includes('Your approval')||document.body.innerText.includes('is written.')`); await w.click('Open Report'); await says('gemini-test-1 read it'); await w.click('Checks'); await says('The lab agrees.'); await says('Judged by gemini-test-1'); assert.ok(seen.some((x) => x.includes('Attendance rose.'))); await w.click('Close'); await w.click('Settings');
    await w.run(`document.querySelectorAll('.ag section')[3].querySelectorAll('button')[1].click()`); await says('Trellis deletes its copy of the key'); await w.click('Disconnect University AI'); await w.until(`document.querySelectorAll('.ag section').length===3`); await says('gemini-test-1 (not connected)'); assert.ok(!readFileSync(join(data, 'sign-ins/services.json'), 'utf8').includes('stand-in')); assert.deepEqual(w.problems, []);
  } finally { await w.close(); lab.close(); lab.closeAllConnections(); }
});

test('settings: Gemini is connected with Google’s page, checks the work of Claude, and is not offered as the coordinator', { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'trellis-gem-')), data = join(dir, 'data'), f = fakes({ turns: [{ write: { 'Report.md': 'Attendance rose.' } }] }, { turns: [] }, { signedIn: true }), s = make(join(dir, 'Study')); mkdirSync(data); writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: s.folder }));
  const w = await launch({ ...f.env, TRELLIS_DATA: data }), says = (t: string) => w.until(`document.body.innerText.includes(${JSON.stringify(t)})`), press = (t: string) => w.run(`[...document.querySelectorAll('.ag section')[2].querySelectorAll('button')].find(b=>b.textContent===${JSON.stringify(t)}).click()`), names = (l: string) => w.run(`return [...document.querySelector('[aria-label=${JSON.stringify(l)}]').options].map(o=>o.text)`) as Promise<string[]>;
  try {
    await w.project(); await w.click('Settings'); await says('Not connected'); await says('it can suspend your access to Antigravity'); await says('This computer is signed in as me@example.org'); await pic(w, '140-gemini'); assert.deepEqual(await w.run(cut), []); assert.ok(!(await names('Report: checks it')).includes('Gemini T1'));
    await press('Sign in to another account'); await w.until(`document.querySelector('[placeholder="Code from Google’s page"]')`); await pic(w, '141-gemini-code'); assert.deepEqual(await w.run(cut), []); await w.type('.acc input', 'bad'); await press('Send'); await says('did not accept the code'); await press('Use this computer’s sign-in'); await says('Uses the sign-in of Antigravity on this computer'); await says('40% left'); await pic(w, '142-gemini-on'); assert.deepEqual(await w.run(cut), []);
    assert.ok(!(await names('Coordinator for new projects')).some((x) => /Gemini|Antigravity/.test(x))); const can = await names('Report: checks it'); assert.ok(can.includes('Gemini T1') && !can.some((x) => x.startsWith('Claude')), String(can));
    await w.run(`const e=document.querySelector('[aria-label="Report: checks it"]');e.value=[...e.options].find(o=>o.text==='Gemini T1').value;e.dispatchEvent(new Event('change',{bubbles:true}))`); await w.until(`document.querySelector('[aria-label="Report: checks it"]').selectedOptions[0].text==='Gemini T1'`); await w.click('Settings');
    await w.click('Generate draft'); await w.until(`document.body.innerText.includes('Your approval')||document.body.innerText.includes('is written.')`); await w.click('Open Report'); await says('Gemini T1 read it'); await w.click('Checks'); await says('Judged by Gemini T1'); await pic(w, '143-gemini-checked'); assert.ok(readFileSync(join(f.dir, 'agy-asked.jsonl'), 'utf8').includes('Attendance rose.')); assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('without a sign-in it says what to do', { timeout: 30_000 }, async () => {
  const f = fakes({ signedIn: false, turns: [] }), w = await launch({ ...f.env, TRELLIS_HOME: folderFor('home') });
  try {
    await w.until(`document.querySelector('.load.halt')`); assert.match(await w.text(), /Claude is signed out/); assert.equal(await w.run(`return document.querySelectorAll('.lg .no').length`), 1); await w.click('Continue'); await w.until(`!document.querySelector('.load')`); if (shots) await w.shot(join(shots, '18-signed-out.png'));
    f.set({ turns: [] }, { turns: [] }); await w.click('Check again'); await w.until(`document.querySelector('#question')`);
  } finally { await w.close(); }
});

test('what a program lacks stands above how it works, and a program from before is still shown', { timeout: 40_000 }, async () => {
  const f = fakes({ turns: [] }, { turns: [{}] }), dir = folderFor('stages'), csv = join(dir, 'attendance.csv'), data = folderFor('data'); writeFileSync(csv, DATA); const s = make(join(dir, 'Study'), [csv]), old = FIRST.replace(/^# .*\n/gm, '');
  s.change([...['Code', 'Old code'].map((name) => ({ do: 'add' as const, id: name.toLowerCase().replace(' ', '-'), set: step({ name, format: 'code', needs: [s.project.steps.find((x) => x.file.endsWith('.csv'))!.id] }) })), { do: 'remove', id: 'report' }]);
  const by = { by: 'codex' as const, model: codex.name }, put = (name: string, program: string, results: object[]) => { const x = s.project.steps.find((y) => y.name === name)!, a = s.begin(x.id), text = writeCode({ says: 'It compares both groups.', apart: false, packages: '', hands: [], differs: [] }, program); writeFileSync(join(s.attemptDir(a), x.file), text); s.update(a, { state: 'ready', sha: sha(text), results: results as never }); };
  put('Code', FIRST, [{ check: DESCRIBED, ...by, pass: false, reason: 'Stage 1 also leaves out two rows.', quote: 'Every row is used.' }, { check: COVERED, ...by, pass: false, reason: 'The test for chance is in no stage.' }]); put('Old code', old, []);
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: s.folder })); const w = await launch({ ...f.env, TRELLIS_DATA: data }), main = () => w.run(`return document.querySelector('.desk>div').innerText`) as Promise<string>;
  try {
    await w.project(); await w.click('Open Code'); await w.until(`document.querySelectorAll('.stages > li').length===3`); assert.match(await main(), /^A description does not fit its code\s+Stage 1 also leaves out two rows\.\s+“Every row is used\.”\s+Ask Claude Test 1 to fix this\s+What is missing from the plan\s+The test for chance[\s\S]*What goes in[\s\S]*Codex Test 1 compared them with the code and found a difference/); assert.doesNotMatch(await main(), /part of the plan/); await w.settle(); await pic(w, '183-doubts'); assert.deepEqual(await w.run(cut), []); await w.click('Close');
    await w.click('Open Old code'); await w.until(`document.querySelector('.sheet h1')?.innerText==='Old code'&&document.querySelector('.desk>div>.code')`); assert.match(await main(), /What goes in\s+attendance\.csv[\s\S]*What comes out[\s\S]*difference[\s\S]*import pandas/); assert.ok(!await w.run(`return !!document.querySelector('.flip, .stages')`)); await pic(w, '184-old-code'); assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('the plan for a paper: every page can be seen and changed before it is approved, and each kind of work has its own', { timeout: 200_000, skip: !existsSync(join(PYTHON, 'bin/python')) }, async () => {
  const slides = String.raw`\documentclass[aspectratio=169]{beamer}\title{Later starts}\date{}\begin{document}\begin{frame}{Later starts and attendance}Six schools\end{frame}\begin{frame}{It rose by 1.6 points more}In the schools that moved.\end{frame}\begin{thebibliography}{9}\bibitem{paper} \emph{Later starts}.\end{thebibliography}\end{document}
% file paper = Final-paper.tex`;
  const paper = String.raw`\documentclass{article}\title{Later starts}\date{}\begin{document}\maketitle\section{Question}We asked whether attendance rose.\section{What was found}It rose by 1.6 points more~\cite{muller2020}.\begin{thebibliography}{9}\bibitem{muller2020} Ana Müller. \emph{School start times \& attendance: a review}. 2020.\end{thebibliography}\end{document}`;
  const f = fakes({ turns: [{ write: { 'Background.md': '# Background\n\nA review says "Attendance rose by 1.8 points" [Literature.md, muller2020].\n\nNobody has compared schools nearby.' } }, { write: { 'Research-plan.md': '# Research plan\n\n## Question\n\nDid attendance change more where school moved?\n\n## Data\n\nThe file attendance.csv, which is real.\n\n## Method\n\nCompare the mean change of both groups.\n\n## Main measure\n\nThe difference between the two means.\n\n## Robustness\n\nRepeat without the largest school.\n\n## Resources\n\nThis Mac.\n\n## Limits\n\nOther changes may explain the difference.\n' } },
    { write: { 'Results.md': '# Results\n\nAttendance rose by 1.6 points more in the schools that moved.\n\nSix schools are too few to be sure.' } }, { write: { 'Reproduction-guide.md': '## Inputs and environment\nUse attendance.csv on this Mac.\n## How to repeat the run\n- Run the approved code.\n## Expected outputs\nMean changes for both groups.\n## Known gaps\n- School identities are withheld.' } }, { write: { 'Paper.tex': paper } }, { write: { 'Final-paper.tex': paper } }, { write: { 'Reviewer-response.md': '## Response to reviewers\nSee the revised results.\n## Before submission\n- Verify author names.\n## Open decisions\n- Confirm the venue.' } }, { write: { 'Slides.tex': slides } }], program: FIRST.replace('stayed.\nm =', 'stayed.\n# Plan: Compare the mean change of both groups\nm ='), report: REPORT }, { turns: [{}], program: SECOND });
  const home = folderFor('home'), csv = join(home, 'attendance.csv'), folder = join(home, 'Trellis', 'Attendance-Change'), net = await web(); writeFileSync(csv, DATA);
  const w = await launch({ ...f.env, TRELLIS_HOME: join(home, 'Trellis'), TRELLIS_PICK: csv, TRELLIS_PYTHON: PYTHON, TRELLIS_WEB: net.at }), tab = `document.querySelector('.tabs [aria-selected=true]')?.innerText`, page = `document.querySelector('.sheet .scr')`;
  // The map scrolls horizontally on a long plan. Every node must be reachable.
  const outside = cut.replace('.scr,.page', '.scr,.page,.map');
  const fine = async (n: string) => { await pic(w, n); assert.deepEqual(await w.run(outside), [], n); assert.ok(await w.run(`const e=${page};return e.scrollWidth<=e.clientWidth+1`), `${n} is not wider than its page`); };
  const ready = async (name: string) => { await w.until(`document.querySelector('[aria-label^="Open ${name} ("].ask')`, 60_000); await w.click(`Open ${name}`); await w.until(`document.querySelector('.sheet h1')?.innerText==='${name}'&&!document.querySelector('.blank')`); }, approve = async (label = 'Approve') => { await w.click(label); await w.until(`!document.querySelector('.sheet')`); };
  try {
    await w.until(`document.querySelector('#question')&&!document.querySelector('.load')`); await w.type('#question', 'Did attendance change?'); await w.click('Research Paper'); assert.match(await w.run(`return document.querySelector('#question').placeholder`), /research question/); await w.click('Ask me at every step'); await w.click('Send'); await w.until(`document.querySelectorAll('.nd.new').length===15`); assert.ok(!(await w.run(`return document.querySelector('.map').innerText`) as string).includes('Data')); await fine0();
    assert.equal(await w.run(`return [...document.querySelectorAll('.nd.new')].every(node => {
      node.scrollIntoView({block:'nearest',inline:'center',behavior:'instant'});
      const rect=node.getBoundingClientRect();
      return rect.left>=0 && rect.right<=innerWidth;
    })`), true);
    await w.click('See the details'); await w.until(`document.querySelectorAll('.plan section').length===15`); await pic(w, '149-details'); assert.deepEqual(await w.run(`return [...document.querySelectorAll('.talk .m')].filter(e=>e.scrollHeight>e.clientHeight+1).length`), 0, 'the whole plan can be read'); await w.click('Close');
    // every step can be opened while it is only proposed, and its page shows what it will hold
    for (const [name, kind] of [['Hardware', 'Document'], ['Literature', 'Sources'], ['Background', 'Review'], ['Brainstorm', 'Ideas'], ['Research plan', 'Plan'], ['Code', 'Program'], ['Experiment', 'Run'], ['Results', 'Results'], ['Reproduction guide', 'Results'], ['Next move', 'Options'], ['Paper', 'Paper'], ['Paper review', 'Reviews'], ['Final paper', 'Paper'], ['Reviewer response', 'Document'], ['Slides', 'Slides']]) { await w.click(`Open ${name}`); await w.until(`document.querySelector('.sheet h1')?.innerText==='${name}'&&document.querySelector('${name === 'Hardware' ? '.give' : '.blank'}')&&${tab}==='${kind}'`); await fine(`150-${name}`); await w.click('Close'); await w.until(`!document.querySelector('.sheet')`); }
    await w.click('Open Research plan'); await w.click('Add a file'); await w.until(`[...document.querySelectorAll('.blank .chip')].some(e=>e.innerText==='attendance')`); await w.click('Close'); await w.click('Open Code'); await w.until(`[...document.querySelectorAll('.blank .chip')].some(e=>e.innerText==='attendance')`); // the program gets it too
    await w.click('Change this step'); await w.until(`document.querySelector('#goal')`); await w.type('#goal', 'Compare both groups exactly as planned.'); await w.click('Save changes'); await w.until(`document.querySelector('.todo')?.innerText==='Compare both groups exactly as planned.'`); await w.click('Back to the plan'); await w.until(`document.querySelectorAll('.nd.new').length===15`);
    await w.click('Open Next move'); await w.click('More actions for Next move'); await w.click('Remove step from plan'); await w.until(`document.querySelector('.ft').innerText.includes('only proposed')`); await w.click('Keep it'); await w.click('Close');
    await w.click('Approve and start'); await w.until(`document.querySelector('.msg').innerText.includes('Hardware is yours to provide')`); await w.click('Add Hardware'); await w.until(`/^The experiment runs on this Mac: .+, \\d+ cores, \\d+ GB of memory\\./.test(document.querySelector('#give')?.value)`); await fine('150-hardware'); await w.click('Save this'); await w.until(`!document.querySelector('#give')`); await w.click('Close');
    await ready('Literature'); await fine('151-literature'); await w.click('Approve 3 sources'); await w.until(`!document.querySelector('.src input')`); await w.click('Close');
    await ready('Background'); await w.until(`document.querySelectorAll('.cites li').length===3&&document.querySelector('.ev .sourced')`); assert.match(await w.run(`return document.querySelector('.desk aside').innerText`), /It uses 1 of 3[\s\S]*Cited once[\s\S]*Not used/); await fine('152-background'); await approve();
    await ready('Brainstorm'); await w.until(`document.querySelectorAll('.ways section').length===9`); assert.match(await w.run(`return document.querySelector('.pick').innerText`), /Compare matched schools[\s\S]*Proposed by Claude Test 1[\s\S]*Compare neighbors[\s\S]*Proposed by Codex Test 1[\s\S]*Ask the teachers[\s\S]*Proposed by Claude Quick 1/); await fine('152-ideas'); await approve('Choose B');
    await ready('Research plan'); await w.until(`document.querySelectorAll('.desk .pane').length===7`); await fine('153-plan'); await w.click('Evidence'); await w.until(`document.querySelector('.ev')`); await approve();
    await ready('Code'); await w.until(`document.querySelectorAll('.stages > li').length===3`); assert.match(await w.run(`return document.querySelector('.desk>div').innerText`), /What goes in\s+attendance\.csv[\s\S]*Read the data[\s\S]*Compare the two groups[\s\S]*From the plan: “Compare the mean change of both groups”[\s\S]*Draw the result[\s\S]*It names no part of the plan[\s\S]*Claude Test 1 wrote these descriptions\. Codex Test 1 compared them[\s\S]*What comes out[\s\S]*moved change\s+Mean change in rows with group = moved[\s\S]*Mean change in attendance by group/); assert.ok(!await w.run(`return document.querySelector('.stages details').open`)); await w.run(`document.querySelectorAll('.stages summary')[1].click()`); await w.until(`document.querySelectorAll('.stages .code')[1].innerText.includes('groupby')`); assert.equal(await w.run(`const c=document.querySelectorAll('.stages .code')[1],n=+c.querySelector('.ln').textContent.split('\\n')[0];return n>10`), true, 'with the numbers the lines have in the program'); await fine('154-how'); await w.run(`document.querySelector('.scr').scrollTop=1e5`); await fine('154-how-end');
    await w.click('Code'); await w.until(`document.querySelector('.desk>div>.code')?.innerText.includes('import pandas')`); assert.match(await w.run(`return document.querySelector('.desk aside').innerText`), /It compares the change in both groups[\s\S]*In Trellis, on this Mac/); await fine('154-code'); await approve();
    await ready('Experiment'); await w.until(`[...document.querySelectorAll('.flip button')].some(b=>b.innerText==='Code and numbers')`); await w.click('Code and numbers'); await w.until(`document.querySelector('.fig img')?.naturalWidth>300`); await fine('154-experiment'); await approve();
    await ready('Results'); await w.until(`document.querySelectorAll('.nums tr').length===2&&document.querySelectorAll('.nums tr.un').length===1&&document.querySelector('.fig img')?.naturalWidth>300`); await fine('155-results'); await approve();
    await ready('Reproduction guide'); await fine('155b-reproduction'); await approve();
    await ready('Next move'); await w.until(`document.querySelectorAll('.ways section').length===2`); await fine('156-next'); await approve('Choose A');
    await ready('Paper'); await w.until(`document.querySelectorAll('.heads li').length===2&&document.querySelector('.pdf-page canvas')`); await new Promise((r) => setTimeout(r, 1200)); await fine('157-paper'); await w.click('What was found'); await w.until(`document.querySelector('.pdf-scroll')?.scrollTop === 0`); await w.click('Evidence'); await w.until(`document.querySelector('.ev .computed')`); await fine('158-paper-evidence'); await w.click('LaTeX'); await w.until(`document.querySelector('.bd pre')?.innerText.includes('documentclass')`); await approve();
    await ready('Paper review'); await w.until(`document.querySelector('.sheet .scr').innerText.includes('Must be fixed')`); assert.match(await w.run(`return document.querySelector('.sheet .scr').innerText`), /Claude Test 1[\s\S]*Must be fixed[\s\S]*Codex Test 1[\s\S]*Must be fixed/); await fine('158-review'); await w.click('Change models'); await w.until(`document.querySelector('[aria-label="Reviewer 2"]')`); await fine('158b-review-models'); await w.click('Cancel'); await approve(); await ready('Final paper'); await approve();
    await ready('Reviewer response'); await fine('158c-response'); await approve();
    await ready('Slides'); await w.until(`document.querySelectorAll('.deck li').length===3`); assert.match(await w.run(`return document.querySelector('.deck').innerText`), /Later starts and attendance[\s\S]*It rose by 1\.6 points more[\s\S]*References[\s\S]*1 of 3/); await w.click('Next'); await w.until(`document.querySelector('.deck').innerText.includes('2 of 3')&&(document.querySelector('.slide-frame.cur[data-page="2"] img')?.naturalWidth>0||document.querySelector('iframe.pages')?.src.includes('page=2'))`); await new Promise((r) => setTimeout(r, 1200)); await fine('159-slides'); await approve();
    // the buttons, the line under the name and the tabs are in the same place on every step
    const rows = new Set<string>(); for (const name of ['Question', 'Hardware', 'attendance', 'Literature', 'Background', 'Brainstorm', 'Research plan', 'Code', 'Experiment', 'Results', 'Reproduction guide', 'Next move', 'Paper', 'Paper review', 'Final paper', 'Reviewer response', 'Slides']) { await w.click(`Open ${name}`); await w.until(`document.querySelector('.sheet h1')?.innerText==='${name}'&&document.querySelector('.scr').innerText.trim()+(document.querySelector('iframe')?'x':'')`); await w.settle(); rows.add(await w.run(`return ['.sheet','.dh .row','.dh .who','.dh .tabs'].map(q=>Math.round(document.querySelector(q).getBoundingClientRect().top)).join()`)); await fine(`160-${name}`); await w.click('Close'); await w.until(`!document.querySelector('.sheet')`); }
    assert.equal(rows.size, 1, [...rows].join(' | '));
    assert.ok(existsSync(join(folder, 'documents/Slides.pdf'))); assert.deepEqual(w.problems, []);
  } finally { await w.close(); net.close(); }
  async function fine0() { await pic(w, '149-paper-plan'); assert.deepEqual(await w.run(overlaps), []); assert.deepEqual(await w.run(outside), []); }
});

test('a program for your own hardware: read it, take it there, and bring the results back', { timeout: 60_000 }, async () => {
  const program = "from trellis import value, rules\n# %% Count\n# The difference is counted by hand.\nrules('Counted by hand.')\nvalue('gain', 1.6, 'The difference between the two groups, in points')", f = fakes({ turns: [{}], program, code: { runs: 'own_hardware', packages: 'torch==2.9' }, report: '# Result\n\nAttendance rose by 1.6 points more. It ran on the hardware of the person.' }), home = folderFor('own'), data = join(home, 'data'), kit = join(home, 'kit'), there = join(kit, 'Attendance-to-run'); mkdirSync(data); mkdirSync(kit);
  const s = make(join(home, 'Attendance')); s.change([{ do: 'remove', id: 'report' }, { do: 'add', id: 'code', set: step({ name: 'Code', format: 'code' }) }, { do: 'add', id: 'experiment', set: step({ name: 'Experiment', format: 'run', needs: ['code'] }) }]); writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: s.folder }));
  const w = await launch({ ...f.env, TRELLIS_DATA: data, TRELLIS_PYTHON: PYTHON, TRELLIS_PICK_KIT: kit, TRELLIS_PICK: join(there, 'trellis-results.json') }), fine = async (n: string) => { await pic(w, n); assert.deepEqual(await w.run(cut), [], n); };
  try {
    await w.project(); await w.until(`document.querySelector('[aria-label^="Open Code ("]')`); await w.click('Start'); await w.until(`document.querySelector('[aria-label^="Open Code ("].ask')`, 25000); await w.click('Open Code'); await w.until(`document.querySelector('.desk aside')?.innerText.includes('It needs torch==2.9')`); await fine('170-own-code'); await w.click('Approve');
    await w.until(`document.querySelector('.msg').innerText.includes('Experiment runs on your own hardware')`); await fine('171-own-turn'); await w.click('Open Code'); await w.until(`[...document.querySelectorAll('.desk button')].some(b=>b.textContent==='Save the folder')`); await fine('170-own-approved'); await w.click('Close'); await w.until(`!document.querySelector('.sheet')`); await w.click('Open Experiment'); await w.until(`document.querySelector('.give')?.innerText.includes('It installs torch==2.9')`); await fine('172-own-bring');
    await w.click('Choose the results'); await w.until(`document.body.innerText.includes('trellis-results.json')`); await w.click('Save the folder'); for (let i = 0; i < 50 && !existsSync(join(there, 'How-to-run-it.txt')); i++) await new Promise((r) => setTimeout(r, 100));
    await promisify(execFile)(join(PYTHON, 'bin/python'), ['run.py'], { cwd: there }); await w.click('Choose the results'); await w.until(`[...document.querySelectorAll('.flip button')].some(b=>b.innerText==='Code and numbers')`, 25000); await w.click('Code and numbers'); await w.until(`document.querySelector('.desk')?.innerText.includes('It ran on your own hardware')`, 25000); await fine('173-own-results'); assert.ok(!await w.run(`return [...document.querySelectorAll('[aria-label="Which program"]')].some(e=>e.checkVisibility())`));
    await w.click('Approve'); await w.until(`!document.querySelector('.sheet')`); assert.ok(existsSync(join(s.folder, 'steps/Experiment.md'))); assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('a program runs on a computer that you reach with ssh, and its results come in', { timeout: 60_000 }, async () => {
  const program = "import os, time\nfrom trellis import value, rules\n# %% Count\n# The difference is counted by hand.\nrules('Counted by hand.')\nprint('Step 1 of 2', flush=True)\nwhile os.path.exists(os.path.expanduser('~/wait')): time.sleep(.05)\nvalue('gain', 1.6, 'The difference between the two groups, in points')", far = there(), f = fakes({ turns: [{}], program, code: { runs: 'own_hardware', packages: 'torch==2.9', conflicts: [{ asked: 'write the results to a CSV file', rule: 'only numbers and figures are handed over', done: 'it hands over the numbers' }] }, report: '# Result\n\nAttendance rose by 1.6 points more.' }), home = folderFor('ssh'), data = join(home, 'data'); mkdirSync(data); writeFileSync(join(far.home, 'wait'), '');
  const s = make(join(home, 'Attendance')); s.change([{ do: 'remove', id: 'report' }, { do: 'add', id: 'code', set: step({ name: 'Code', format: 'code' }) }, { do: 'add', id: 'experiment', set: step({ name: 'Experiment', format: 'run', needs: ['code'] }) }]); writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: s.folder }));
  const w = await launch({ ...f.env, TRELLIS_DATA: data, TRELLIS_PYTHON: PYTHON, TRELLIS_SSH: process.env.TRELLIS_SSH! }), fine = async (n: string) => { await pic(w, n); assert.deepEqual(await w.run(cut), [], n); };
  try {
    await w.project(); await w.until(`document.querySelector('[aria-label^="Open Code ("]')`); await w.click('Start'); await w.until(`document.querySelector('[aria-label^="Open Code ("].ask')`, 25000); await w.click('Open Code'); await w.until(`document.querySelector('.differs')?.innerText.includes('write the results to a CSV file')`); await fine('174-differs'); await w.click('Approve');
    await w.until(`!document.querySelector('.sheet')&&document.querySelector('.msg').innerText.includes('Trellis can start it there with ssh')`); await w.click('Open Experiment'); await w.until(`document.querySelector('#far-host')`); await w.type('#far-host', 'far away'); await w.click('Send it and start it there'); await w.until(`document.body.innerText.includes('Write the name you use with ssh')`);
    await w.type('#far-host', 'me@far'); await w.click('It starts jobs with Slurm'); await w.click('Preparation and folder'); await w.until(`document.querySelector('#far-options')&&document.querySelector('#far-setup')?.checkVisibility()`); await w.type('#far-setup', `PATH="${join(PYTHON, 'bin')}:$PATH"`); await fine('175-ssh'); await w.click('Send it and start it there');
    await w.until(`document.querySelector('.far.on')?.innerText.includes('Job 101 is in line on me@far')`); const look = async () => { await w.until(`[...document.querySelectorAll('.far.on button')].some(b=>b.innerText==='Look now'&&!b.disabled)`); await w.click('Look now'); }; // it is grey while Trellis looks
    far.flag('free'); for (let i = 0; i < 40 && !await w.run(`return !!document.querySelector('.far.on')?.innerText.includes('Step 1 of 2')`); i++) { await look(); await w.wait(200); } await fine('176-running-there'); await w.click('Show pipeline map'); await w.until(`document.querySelector('[data-node-id=experiment]')`); assert.match(await w.run(`return document.querySelector('[data-node-id=experiment]').textContent`), /On your hardware/);
    rmSync(join(far.home, 'wait'));
    // Automatic polling can already have collected the result and removed the button.
    const finished = `[...document.querySelectorAll('.flip button')].some(b=>b.innerText==='Code and numbers')`, own = `document.querySelector('.desk')?.innerText.includes('It ran on your own hardware')`;
    for (let i = 0; i < 40 && !await w.run(`return !!(${finished})`); i++) {
      await w.wait(250);
      await w.run(`[...document.querySelectorAll('.far.on button')].find(b => b.innerText === 'Look now' && !b.disabled)?.click()`);
    }
    await w.until(finished, 15000); await w.click('Code and numbers'); await w.until(own);
    assert.equal(far.jobs(), 1); await w.until(`[...document.querySelectorAll('.ft button')].some(b=>b.innerText==='Approve')`, 15000); await w.click('Approve'); await w.until(`!document.querySelector('.sheet')`); assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('a brainstorm keeps what came in, earlier tries can be compared, and exceptions stay visible', { timeout: 60_000 }, async () => {
  const f = fakes({ turns: [{ write: { 'Report.md': '# Result\n\nAttendance rose in every school.\n\nThis is one year only.' } }, { write: { 'Report.md': '# Result\n\nAttendance rose in most schools.\n\nThis is one year only.' } }], ideas: [3], slow: 2500 }, { turns: [{ pass: [false], reason: 'It goes further than the data.' }], ideas: [1, 0, 1, 0], groups: [{ letters: ['A', 'B'], common: 'Both compare schools that are alike.', differences: [{ letter: 'A', only_here: 'It pairs each school with one of the same size.' }, { letter: 'B', only_here: 'It uses only schools next to each other.' }] }] }), home = folderFor('kept'), data = join(home, 'data'); mkdirSync(data);
  const s = make(join(home, 'Attendance'), [], { needs: ['question'] }); s.change([{ do: 'add', id: 'ideas', set: step({ name: 'Brainstorm', format: 'ideas', checks: [] }) }, { do: 'change', id: 'report', set: { needs: ['question', 'ideas'] } }]); writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: s.folder }));
  const w = await launch({ ...f.env, TRELLIS_DATA: data }), fine = async (n: string) => { await pic(w, n); assert.deepEqual(await w.run(cut), [], n); };
  try {
    await w.project(); await w.until(`document.querySelector('[aria-label^="Open Brainstorm ("]')`); await w.click('Start'); await w.click('Contributors'); await w.until(`document.querySelector('#panel-team').innerText.includes('Claude Test 1: proposing ideas for Brainstorm')`); assert.ok(!/check|writ/i.test(await w.run(`return document.querySelector('#panel-team').innerText`)), 'nobody checks or writes yet'); assert.match(await w.run(`return document.querySelector('.msg').innerText`), /Claude Test 1 and Codex Test 1 are proposing ideas for Brainstorm/); await w.until(`document.querySelector('#panel-team').innerText.includes('Codex Test 1: finished proposing')`); assert.match(await w.run(`return document.querySelector('.msg').innerText`), /^Claude Test 1 is proposing ideas for Brainstorm/); assert.match(await w.run(`return document.querySelector('[aria-label^="Open Brainstorm ("]').innerText`), /Claude Test 1$/); await fine('176-ideas-team'); await w.until(`document.querySelector('.msg').innerText.includes('Codex Test 1 gave 1 of 3 ideas')`, 20000); await fine('177-ideas-missing'); await w.click('Close contributors'); await w.click('Open Brainstorm'); await w.until(`document.querySelector('.replies')?.innerText.includes('4 of 6 ideas are here')`); await fine('178-ideas-page');
    await w.click('Ask Codex Test 1 again'); await w.until(`document.querySelector('.replies')?.innerText.includes('5 of 6 ideas are here')`, 15000); await w.until(`[...document.querySelectorAll('.ft button')].some(b=>b.innerText==='Go on with 5 ideas')`, 15000); await w.click('Go on with 5 ideas'); await w.until(`document.querySelectorAll('.ways section').length===5`, 15000); assert.match(await w.run(`return document.querySelector('.pick').innerText`), /These 5 ideas go in 4 different directions[\s\S]*Proposed by Claude Test 1[\s\S]*Much like B\.[\s\S]*It pairs each school[\s\S]*Proposed by Codex Test 1[\s\S]*Much like A\./); await fine('180-ideas-alike'); await w.click('Checks'); await w.until(`document.querySelector('.res .partly')?.innerText.includes('5 of 6 received')`); await fine('179-ideas-checks'); await w.click('Ideas'); await w.click('Choose A');
    await w.until(`!document.querySelector('.sheet')&&document.querySelector('.goalrow')`); await w.until(`document.querySelector('[aria-label^="Open Report ("].ask')||[...document.querySelectorAll('.mid .row button')].some(b=>b.innerText==='Generate draft')`); if (!await w.run(`return !!document.querySelector('[aria-label^="Open Report ("].ask')||!!document.querySelector('[aria-label^="Open Report ("].work')`)) await w.click('Generate draft'); await w.until(`document.querySelector('[aria-label^="Open Report ("].ask')`, 20000); await w.click('Open Report'); await w.click('History'); await w.until(`document.querySelector('.try')`); await w.click('Compare'); await w.until(`document.querySelector('.diff del')?.innerText.includes('every school')&&document.querySelector('.diff ins')?.innerText.includes('most schools')`); await fine('180-tries');
    await w.type('[aria-label="Why you accept it anyway"]', 'It is only a pilot.'); await w.click('Accept anyway'); await w.until(`document.querySelector('.warn-pill')?.innerText.includes('1 step with warnings')`); assert.match(await w.text(), /1 approved exception/); assert.match(await w.run(`return document.querySelector('.msg').innerText`), /All 2 steps are finished[\s\S]*with 1 step with warnings and 1 approved exception/); await fine('181-finished'); await w.click('1 step with warnings'); await w.until(`document.querySelector('.open')?.innerText.includes('5 of 6')`); assert.ok(!/It is only a pilot/.test(await w.run(`return document.querySelector('.open').innerText`) as string)); await fine('182-open'); await w.click('See the checks'); await w.until(`document.querySelector('.sheet [aria-selected=true]')?.innerText==='Checks'`); assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('a brainstorm is done again with other models, from its own page', { timeout: 60_000 }, async () => {
  const f = fakes({ turns: [] }, { turns: [{}] }), folder = join(folderFor('home'), 'Study'), data = folderFor('data'), s = make(folder); s.change([{ do: 'add', id: 'ideas', set: step({ name: 'Brainstorm', format: 'ideas', checks: [] }) }, { do: 'remove', id: 'report' }]);
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: folder })); const w = await launch({ ...f.env, TRELLIS_DATA: data }), by = () => w.run(`return [...document.querySelectorAll('.who .dot')].map(e=>e.nextSibling.textContent)`), ways = (n: number) => w.until(`document.querySelectorAll('.ways section').length===${n}`, 15000);
  try {
    await w.project(); await w.click('Generate ideas'); await w.until(`document.querySelector('[aria-label^="Open Brainstorm ("].ask')`, 15000); await w.click('Open Brainstorm'); await ways(6); await pic(w, '120-ideas'); assert.ok(await w.run(`const p=document.querySelector('.pick');return [...p.querySelectorAll(':scope > p')].every(e=>e.clientWidth===p.clientWidth)`), 'the text uses the whole width'); assert.deepEqual(await by(), ['Claude Test 1', 'Codex Test 1']); assert.deepEqual(await w.run(cut), []);
    await w.click('Change models'); await w.until(`document.querySelector('.who-does')`); await w.click('Three models'); await w.until(`document.querySelector('[aria-label="Third model"]')`); await pic(w, '121-models'); assert.deepEqual(await w.run(cut), []); await w.click('Cancel'); await ways(6); assert.deepEqual(await by(), ['Claude Test 1', 'Codex Test 1'], 'nothing was changed');
    await w.click('Change models'); await choose(w, 'First model', 'claude-quick-1'); await w.click('Run again'); await w.until(`document.querySelector('.pick')?.innerText.includes('Proposed by Claude Quick 1')`, 15000); assert.deepEqual(await by(), ['Claude Quick 1', 'Codex Test 1']); assert.ok(!/Claude Test 1/.test(await w.run(`return document.querySelector('.pick').innerText`) as string)); await pic(w, '122-again');
    await w.click('History'); await w.until(`document.querySelector('.tries')`); assert.match(await w.run(`return document.querySelector('.tries').innerText`) as string, /by Claude Test 1[\s\S]*It was done again/); assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('a written step is done again with another model and without a checker, from its own page', { timeout: 60_000 }, async () => {
  const f = fakes({ turns: [{ write: { 'Report.md': 'Attendance rose in every school of the district, and it stayed higher in the year after the change, although the schools differ in size and in how their pupils travel. '.repeat(4) } }, { write: { 'Report.md': 'It rose in most schools.' } }] }, { turns: [{}] }), folder = join(folderFor('home'), 'Study'), data = folderFor('data'); make(folder);
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: folder })); const w = await launch({ ...f.env, TRELLIS_DATA: data }), by = () => w.run(`return [...document.querySelectorAll('.who .dot')].map(e=>e.nextSibling.textContent)`);
  try {
    await w.project(); await w.click('Open Report'); await w.until(`document.querySelector('.ft')`); assert.ok(!/Change models/.test(await w.run(`return document.querySelector('.sheet').innerText`) as string), 'nothing has run yet'); await w.click('Close'); await w.click('Generate draft'); await w.until(`document.querySelector('[aria-label^="Open Report ("].ask')`, 15000); await w.click('Open Report'); await w.until(`document.querySelector('.sheet').innerText.includes('in every school')`); await pic(w, '123-report'); assert.deepEqual(await by(), ['Claude Test 1', 'Codex Test 1']);
    await w.click('Change models'); await choose(w, 'Does the work', 'claude-quick-1'); await choose(w, 'Checks the work', ''); await w.until(`document.querySelector('.who-does').innerText.includes('Programs still check it')`); await pic(w, '124-report-models'); assert.deepEqual(await w.run(cut), []); await w.click('Run again');
    await w.until(`document.querySelector('.sheet').innerText.includes('in most schools')&&document.querySelector('.ft').innerText.includes('Approve')`, 15000); assert.deepEqual(await by(), ['Claude Quick 1']); await w.click('History'); await w.until(`document.querySelector('.tries')?.innerText.includes('by Claude Test 1')`); assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('a later decision goes into an earlier document, a later one can be kept, and a text can be checked again', { timeout: 60_000 }, async () => {
  const folder = join(folderFor('later'), 'Study'), data = folderFor('data'), s = make(folder), f = fakes({ turns: [{ write: { 'Report.md': 'It takes 299 trials.' } }, { write: { 'Report.md': 'It takes 299 trials, and all of them are scored.' } }] }, { turns: [{}] });
  s.change([{ do: 'add', id: 'plan', set: step({ name: 'Plan', needs: ['report'] }) }, { do: 'add', id: 'proposal', set: step({ name: 'Proposal', needs: ['report', 'plan'] }) }]);
  for (const id of ['report', 'plan', 'proposal']) { const a = s.begin(id), text = `First ${id}`; writeFileSync(join(s.attemptDir(a), s.step(id).file), text); s.update(a, { state: 'ready', sha: sha(text) }); s.approve(id, sha(text)); }
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: folder })); const w = await launch({ ...f.env, TRELLIS_DATA: data });
  const foot = (words: string) => w.until(`document.querySelector('.ft')?.innerText.includes('${words}')`, 15000), tick = (words: string) => w.run(`[...document.querySelectorAll('.ft label')].find(l=>l.innerText.includes('${words}')).querySelector('input').click()`), saved = () => JSON.parse(readFileSync(join(folder, '.trellis/project.json'), 'utf8'));
  try {
    await w.project(); await w.click('Open Proposal'); await foot('Ask for a change'); await w.click('Ask for a change'); await w.until(`document.querySelector('#wish')`); await w.type('#wish', 'Use 299 trials everywhere.');
    await tick('Change earlier documents instead'); await w.until(`document.querySelector('.before')`); assert.equal(await w.run(`return document.querySelector('.before').innerText.replace(/\\s+/g,' ').trim()`), 'Report Plan'); await tick('Report'); await pic(w, '150-earlier'); assert.deepEqual(await w.run(cut), []); await w.click('Send');
    await w.until(`!document.querySelector('.before')`); await w.click('Close'); await w.until(`document.querySelector('[aria-label^="Open Report ("].ask')`, 15000); await w.click('Open Report'); await w.until(`document.querySelector('.sheet').innerText.includes('299 trials')`); await w.click('Approve'); await w.until(`!document.querySelector('.sheet')`);
    assert.deepEqual([saved().versions.plan[0].fits, saved().versions.proposal[0].fits], [{ report: 2 }, { report: 2 }]);
    await w.click('Open Report'); await foot('Approved.'); await w.click('Change models'); await w.until(`document.querySelector('.who-does')`); await pic(w, '151-check-again'); assert.deepEqual(await w.run(cut), []); await w.click('Only check it again'); await w.until(`document.querySelector('.ft')?.innerText.includes('Approved.')&&!document.querySelector('.who-does')`, 15000); assert.equal(saved().versions.report.length, 2, 'nothing was written');
    await w.click('Ask for a change'); await w.until(`document.querySelector('#wish')`); assert.equal(await w.run(`return document.querySelector('.ft').innerText.includes('earlier documents')`), false, 'nothing comes before it'); await w.type('#wish', 'Say that all are scored.'); await w.click('Send'); await w.until(`document.querySelector('.sheet').innerText.includes('all of them are scored')`, 15000); await w.click('Approve'); await w.until(`!document.querySelector('.sheet')`);
    await w.click('Open Plan'); await foot('Out of date'); await pic(w, '152-still-fits'); assert.deepEqual(await w.run(cut), []); await w.click('It still fits'); await foot('Approved.'); assert.deepEqual(saved().versions.plan[0].fits, { report: 3 }); assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('many ideas are compared in a table, another one can be taken later, and a source can be added by hand', { timeout: 60_000 }, async () => {
  const net = await web(), folder = join(folderFor('hand'), 'Study'), data = folderFor('data'), s = make(folder, [], { name: 'Ideas', format: 'ideas', checks: [] }), brief = { cost: 'Low', time: '1 school year', risk: 'Six schools are few', fit: 'Good' }, f = fakes({ turns: [{}], short: brief }, { turns: [{}], short: brief });
  s.change([{ do: 'add', id: 'sources', set: step({ name: 'Sources', format: 'src', checks: [], checker: null }) }, { do: 'add', id: 'plan', set: step({ name: 'Plan', needs: ['ideas'] }) }]);
  const put = (id: string, text: string) => { const a = s.begin(id); writeFileSync(join(s.attemptDir(a), s.step(id).file), text); s.update(a, { state: 'ready', sha: sha(text) }); return sha(text); };
  put('sources', '# Sources\n\n- Searched\n\n## stone2021\n\n- Title: Buses and absence\n- Authors: Eva Stone\n- Year: 2021\n- Kind: paper\n- DOI: 10.1234/bus\n- Details from: OpenAlex\n\n> Absence fell.\n');
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: folder })); const w = await launch({ ...f.env, TRELLIS_DATA: data, TRELLIS_WEB: net.at });
  const foot = (words: string) => w.until(`document.querySelector('.ft')?.innerText.includes('${words}')`, 15000), saved = () => JSON.parse(readFileSync(join(folder, '.trellis/project.json'), 'utf8'));
  try {
    await w.project(); await w.click('Open Ideas'); await w.click('Generate options'); await w.until(`document.querySelectorAll('.brief tbody tr').length===6`, 15000); assert.match(await w.run(`return document.querySelector('.brief tbody tr').innerText`) as string, /^A\. .*Low.*1 school year.*Six schools are few.*Good/s); await pic(w, '153-compared'); assert.deepEqual(await w.run(cut), []);
    await w.click('Choose B'); await w.until(`!document.querySelector('.sheet')`); await w.click('Open Ideas'); await w.until(`document.querySelector('.pick')?.innerText.includes('You can still take another idea.')`); await pic(w, '154-another'); assert.deepEqual(await w.run(cut), []); await w.click('Take C instead'); await w.until(`document.querySelector('.ways .on h3')?.innerText.startsWith('C.')`); assert.equal(saved().versions.ideas.length, 2); await w.click('Close');
    await w.click('Open Sources'); await w.until(`document.querySelector('.by-hand')`); await w.type('.by-hand input', 'https://health.example/guide'); await pic(w, '155-by-hand'); assert.deepEqual(await w.run(cut), []); await w.click('Add source'); await w.until(`document.querySelectorAll('.src').length===2`); await foot('Approve 2 sources');
    await w.click('Complete the details of 1 paper'); await w.until(`!document.querySelector('.sheet').innerText.includes('Complete the details')`); await foot('Approve 2 sources'); await w.click('Approve 2 sources'); await foot('Approved.'); await w.until(`document.querySelector('.by-hand input')`); await pic(w, '156-added'); assert.match(readFileSync(join(folder, 'steps/Sources.md'), 'utf8'), /- Volume: 7[\s\S]*## health/); assert.deepEqual(w.problems, []);
  } finally { await w.close(); net.close(); }
});

test('the time of a step is shown before and while it works, can be extended, and stopped work goes on from its draft', { timeout: 60_000 }, async () => {
  const f = fakes({ turns: [{ write: { 'Report.md': 'It says "words that are nowhere" [Question.md].' } }, { hang: true }, { write: { 'Report.md': 'It rose in most schools.' } }] }), folder = join(folderFor('home'), 'Study'), data = folderFor('data'); make(folder, [], { minutes: 60 });
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: folder })); const w = await launch({ ...f.env, TRELLIS_DATA: data }), foot = (words: string, ms?: number) => w.until(`document.querySelector('.ft')?.innerText.includes('${words}')`, ms), later = (min: number) => w.run(`window.__now??=Date.now;Date.now=()=>window.__now()+${min}*60000;window.dispatchEvent(new Event('focus'))`);
  try {
    await w.project(); await w.click('Open Report'); await foot('up to 1 h per try, max 2 tries per run'); await pic(w, '140-limit'); assert.deepEqual(await w.run(cut), []);
    await w.click('Change'); await w.until(`document.querySelector('#goal')`); await w.click('2 hours'); await w.run(`[...document.querySelectorAll('button')].find(b=>b.innerText==='2 hours').scrollIntoView({block:'center'})`); await pic(w, '141-limit-edit'); assert.deepEqual(await w.run(cut), []); await w.click('Save'); await foot('up to 2 h per try');
    await w.click('Generate draft'); await foot('try 2 of 2', 15000); for (let i = 0; i < 200 && !existsSync(join(f.dir, 'pids')); i++) await new Promise((r) => setTimeout(r, 50)); /* the stand-in is at work, so stopping it counts as its turn */ await later(20); await foot('20 min of 2 h'); await pic(w, '142-time'); assert.deepEqual(await w.run(cut), []); await w.click('Close');
    await later(116); await w.until(`document.querySelector('.msg').innerText.includes('Report has 4 min left. After that it is stopped.')`); await pic(w, '143-soon'); assert.deepEqual(await w.run(cut), []); await w.click('Add 30 minutes'); await w.until(`!document.querySelector('.msg').innerText.includes('left')`);
    await w.click('Open Report'); await foot('1 h 56 min of 2 h 30 min'); await w.click('Stop'); await foot('The last finished draft is kept'); await pic(w, '144-kept'); assert.deepEqual(await w.run(cut), []);
    await w.click('Continue'); await w.until(`document.querySelector('.sheet').innerText.includes('in most schools')&&document.querySelector('.ft').innerText.includes('Approve')`, 15000); assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('paper map moves before approval and preserves unrelated project lines', { timeout: 60_000 }, async () => {
  const home = folderFor('home'), data = folderFor('data'), study = make(join(home, 'Study'));
  const other = make(join(home, 'Other'), [], {}, 'Other study');
  other.link(study, 'question', ['report']);
  other.change([{ do: 'add', id: 'a', set: step({ name: 'Summary', needs: ['report'] }) }, { do: 'add', id: 'b', set: step({ name: 'Slides', needs: ['a'] }) }]);
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: study.folder, recent: [study, other].map((s) => ({ id: s.project.id, folder: s.folder, name: s.project.name })) }));
  const w = await launch({ ...fakes({ turns: [] }).env, TRELLIS_HOME: home, TRELLIS_DATA: data });
  const overview = async (count: number) => {
    await w.click('All projects');
    await w.until(`document.querySelectorAll('.mini svg > g[transform]').length===${count} && document.querySelector('.between')`);
    assert.deepEqual(await w.run(touched), []);
    return w.run(`return [...document.querySelectorAll('.mini svg > g[transform]')].map(g=>[...g.querySelectorAll('.mini-line')].map(p=>p.getAttribute('d'))).filter(row=>row.length<=3).sort((a,b)=>a.length-b.length)`);
  };
  const map = async () => {
    await w.settle();
    return w.run(`const el=document.querySelector('.wv');return {width:el.clientWidth, stroke:getComputedStyle(el.querySelector('.base .th')).stroke,
      edges:[...el.querySelectorAll('.st[data-from]')].map(g=>g.dataset.from+'>'+g.dataset.to).sort(),
      at:[...el.querySelectorAll('.nd')].map(n=>{const r=n.getBoundingClientRect();return [n.dataset.nodeId,r.x+r.width/2,r.y+r.height/2,n.style.left,n.style.top]})}`);
  };
  try {
    await w.until(`document.querySelector('.nav.every')&&!document.querySelector('.load')`);
    const before = await overview(2);
    assert.equal(before.length, 2);
    await w.click('Trellis'); await w.until(`document.querySelector('#question')`);
    await w.click('Research Paper');
    assert.equal(await w.run("return document.querySelector('.review-level [aria-pressed=true]').innerText"), 'Basic');
    await w.click('Standard');
    await w.type('#question', 'Study attendance'); await w.click('Send');
    await w.until(`document.querySelectorAll('.nd.new').length===15`);
    const initial = await map();
    await w.drag('.nd[data-node-id=background]', 0, 55);
    await w.until(`!document.querySelector('.map.moving')`);
    const moved = await map();
    assert.equal(moved.width, initial.width);
    assert.deepEqual(moved.edges, initial.edges);
    for (const [i, [id, x, y]] of initial.at.entries()) {
      assert.ok(Math.abs(moved.at[i][1] - x) < 1, id);
      assert.ok(Math.abs(moved.at[i][2] - y - (id === 'background' ? 55 : 0)) < 1, id);
    }
    assert.equal(await w.run('return (await window.trellis.look()).project.steps.length'), 1);
    await w.click('See the details'); await w.until(`document.querySelector('.plan.open .pf')`);
    await w.run(`[...document.querySelectorAll('.plan.open .pf button')].find(b=>b.innerText==='Approve').click()`);
    await w.until(`!document.querySelector('.nd.new') && document.querySelector('.nd[data-node-id=background]') && !document.querySelector('.sheet')`);
    const checked = await w.run('return (await window.trellis.look()).project.steps.filter(s => s.checker).map(s => s.name)');
    assert.ok(checked.includes('Experiment') && checked.includes('Final paper') && !checked.includes('Slides'));
    const approved = await map();
    assert.equal(approved.stroke, initial.stroke);
    assert.deepEqual(approved.edges, moved.edges);
    const positions = (m: typeof approved) => m.at.map((n: string[]) => n.slice(3));
    assert.deepEqual(positions(approved), positions(moved));
    assert.deepEqual(await overview(3), before);
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('a step is moved anywhere on the map with the mouse and the keyboard, stays there after a restart, and goes back', { timeout: 60_000 }, async () => {
  const f = fakes({ turns: [] }), folder = join(folderFor('home'), 'Study'), data = folderFor('data'), s = make(folder); s.change([{ do: 'add', id: 'talk', set: step({ name: 'Slides', needs: ['report'] }) }, { do: 'add', id: 'letter', set: step({ name: 'Letter', needs: ['report'] }) }]); writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: folder }));
  type Spots = Record<string, [number, number]>; let w = await launch({ ...f.env, TRELLIS_DATA: data }); const at = async (): Promise<Spots> => { await w.settle(); return w.run(`return Object.fromEntries([...document.querySelectorAll('.nd')].map(e=>{const r=e.getBoundingClientRect();return [e.querySelector('b').innerText,[r.x+r.width/2,r.y+r.height/2]]}))`); };
  const places = () => JSON.parse(readFileSync(join(folder, '.trellis/project.json'), 'utf8')).places, item = (n: string) => `[...document.querySelectorAll('.menu button')].find(b=>b.innerText===${JSON.stringify(n)})`, gone = `!document.querySelector('.menu')`, ONE = 'Move to its default position', ALL = 'Move all to their default positions';
  /** Everything stands where it was, except what was moved, by exactly so much. */
  const same = (now: Spots, was: Spots, moved: Spots = {}) => { for (const n in was) for (const i of [0, 1] as const) assert.ok(Math.abs(now[n]![i] - was[n]![i] - (moved[n]?.[i] ?? 0)) < 1.5, `${n}: ${was[n]} became ${now[n]}`); };
  try {
    await w.project(); const was = await at(); await pic(w, '125-before'); await w.right('[aria-label^="Open Slides ("]'); assert.ok(await w.run(`return ${item(ONE)}.disabled&&${item(ALL)}.disabled`), 'everything is there already'); await w.run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`); await w.until(gone);
    await w.drag('[aria-label^="Open Slides ("]', -300, 230, false); await w.until(`document.querySelector('.map.moving')`); same(await at(), was, { Slides: [-300, 230] }); await w.run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`); await w.until(`!document.querySelector('.map.moving')`); same(await at(), was); assert.equal(places(), undefined, 'Escape puts it back');
    await w.drag('[aria-label^="Open Slides ("]', 0, 0); await w.until(`document.querySelector('.sheet')`); await w.click('Close'); await w.until(`!document.querySelector('.sheet')`); await w.wait(800); // a click still opens it
    await w.drag('[aria-label^="Open Slides ("]', -300, 230); await w.until(`!document.querySelector('.map.moving')`); assert.ok(!await w.run(`return !!document.querySelector('.sheet')`), 'moving a step does not open it'); const one = await at(); same(one, was, { Slides: [-300, 230] }); await pic(w, '126-anywhere'); assert.deepEqual(await w.run(cut), []);
    await w.drag('[aria-label^="Open Letter ("]', -930, 20); await w.until(`!document.querySelector('.map.moving')`); const two = await at(); same(two, one, { Letter: [-930, 20] }); assert.ok(two.Letter![0] < two.Report![0], 'also before what it uses'); await pic(w, '127-back');
    const kept = places(); await w.close(); w = await launch({ ...f.env, TRELLIS_DATA: data }); await w.project(); same(await at(), two); assert.deepEqual(places(), kept);
    await w.run(`const e=document.querySelector('[aria-label^="Open Report ("]');e.focus();e.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',shiftKey:true,bubbles:true}))`); await w.until(`!document.querySelector('.map.moving')`); for (let i = 0; i < 50 && places().at.report.y === kept.at.report.y; i++) await w.wait(60); same(await at(), two, { Report: [0, -24] });
    await w.click('Open Slides'); await w.until(`document.querySelector('.sheet h1')?.innerText==='Slides'`); await w.wait(800); await pic(w, '128-band'); assert.deepEqual(await w.run(overlaps), []); await w.click('Close'); await w.until(`!document.querySelector('.sheet')`); await w.wait(800);
    // one step goes back, then all; the last one that goes back leaves nothing to keep
    const before = await at(); await w.right('[aria-label^="Open Slides ("]'); await w.settle(); await pic(w, '129-menu'); assert.deepEqual(await w.run(cut), []); await w.run(`${item(ONE)}.click()`); await w.until(`${gone}&&!document.querySelector('.map.moving')`); const partly = await at(); same({ ...partly, Slides: was.Slides! }, before, { Slides: [was.Slides![0] - before.Slides![0], was.Slides![1] - before.Slides![1]] }); same({ ...was, Slides: partly.Slides! }, was);
    await w.click('Conversation'); await w.until(`document.querySelector('.sheet h1')?.innerText==='Conversation'`); await w.click('Conversation'); await w.until(`!document.querySelector('.sheet')`); await w.wait(800);
    await w.right('.goalrow', -300, 160); assert.deepEqual(await w.run(`return [...document.querySelectorAll('.menu button')].map(b=>b.innerText)`), ['Add a step', ALL]); await w.run(`${item(ALL)}.click()`); await w.until(`${gone}&&!document.querySelector('.map.moving')`); same(await at(), was); assert.equal(places(), undefined);
    await w.drag('[aria-label^="Open Slides ("]', -80, 60); await w.until(`!document.querySelector('.map.moving')`); await w.right('[aria-label^="Open Slides ("]'); await w.run(`${item(ONE)}.click()`); await w.until(`${gone}&&!document.querySelector('.map.moving')`); same(await at(), was); assert.equal(places(), undefined);
    // a name, also of the question, and removing asks first
    for (const [old, name] of [['Slides', 'Talk'], ['Question', 'Our question']] as const) { await w.right(`[aria-label^="Open ${old} ("]`); await w.run(`${item('Rename')}.click()`); await w.until(`document.querySelector('.menu input')?.value===${JSON.stringify(old)}`); await w.type('.menu input', name); if (old === 'Slides') await pic(w, '129b-rename'); await w.run(`document.querySelector('.menu form').requestSubmit()`); await w.until(`document.querySelector('[aria-label^="Open ${name} ("]')&&${gone}`); }
    await w.right('[aria-label^="Open Letter ("]'); await w.drag('.goalrow h1', 0, 0); await w.until(gone); await w.right('[aria-label^="Open Letter ("]'); await w.run(`${item('Remove step from plan…')}.click()`); await w.until(`document.querySelector('.ft')?.innerText.includes('Remove Letter from the plan?')`); await w.until(`!!document.querySelector('[aria-label^="Open Letter ("]')`); await w.settle(); assert.ok(await w.run(`const n=document.querySelector('.nd.cut').getBoundingClientRect(),m=document.querySelector('.map').getBoundingClientRect();return n.top>=m.top&&n.bottom<=m.bottom`), 'it stays on the map while it is asked'); await pic(w, '129c-remove'); await w.click('Keep it'); await w.until(`!document.querySelector('.ft')?.innerText.includes('Remove Letter from the plan?')`); assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('the question is changed before anything was made from it, and the work still starts from there, also after the app was closed', { timeout: 60_000 }, async () => {
  const f = fakes({ turns: [{ write: { 'Report.md': 'It rose.' } }] }), folder = join(folderFor('home'), 'Study'), s = make(folder); s.rewrite('question', 'Did it change in large schools?');
  const data = folderFor('data'); writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: folder })); const w = await launch({ ...f.env, TRELLIS_DATA: data }), foot = `document.querySelector('.ft').innerText`;
  try {
    await w.project(); await w.click('Open Question'); await w.until(`document.querySelector('.ft')`); assert.match(await w.run(`return ${foot}`) as string, /The plan was made before this change\. Still to do: Report\.[\s\S]*Update the plan[\s\S]*Start again/); await pic(w, '119-question-early'); assert.deepEqual(await w.run(cut), []);
    const card = `const r=document.querySelector('.sheet').getBoundingClientRect();return [r.width,r.height,innerWidth]`, [, tall] = await w.run(card); assert.ok(tall < 380, `one sentence does not need a card of ${tall} pixels`);
    await w.click('Settings'); await w.click('Appearance'); await w.until(`document.querySelectorAll('.tile').length===8`); await pic(w, '119b-width'); await w.click('Full'); await w.click('Did attendance change?'); await w.until(`document.querySelector('.sheet')`); const [wide, , room] = await w.run(card); assert.equal(wide, room - 48); await pic(w, '119c-wide');
    await w.click('Start again'); await w.until(`document.querySelector('[aria-label^="Open Report ("].ask')`, 15000); await w.click('Open Question'); await w.until(`document.querySelector('.ft')`); assert.ok(!/Start again|Still to do/.test(await w.run(`return ${foot}`) as string)); await w.click('Update the plan'); await w.until(`!document.querySelector('.sheet')&&document.querySelector('.say')?.innerText.includes('Hello.')`); assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('a ready-made plan: grant directions from three models, the applicant’s choice, and a locked outline', { timeout: 150_000 }, async () => {
  const proposal = String.raw`\documentclass{article}\begin{document}\section{Aim}Compare attendance in schools with different start times.\end{document}`;
  const outline = { write: { 'Outline.md': 'Aims, then plan.' } };
  const f = fakes({ turns: [{ write: { 'Requirements.md': '## Eligibility and fit\nUnknown.\n## Required materials\nAt most 15 pages.\n## Funding rules\nUnknown.\n## Review criteria\nUnknown.\n## Deadlines\nUnknown.\n## Missing documents\n- Guide to proposals, governs length, https://health.example/guide\n## Open questions\n- Ask for the complete call.' } }, { write: { 'Requirements.md': '## Eligibility and fit\nUnknown.\n## Required materials\nAt most 15 pages.\n## Funding rules\nUnknown.\n## Review criteria\nUnknown.\n## Deadlines\nUnknown.\n## Missing documents\nNone.\n## Open questions\n- Ask for the complete call.' } }, outline, outline,
    { write: { 'Work-plan.md': '## Specific aims\nCompare schools.\n## Milestones\n- **Spring** Collect records.\n## Team and resources\nResearch team.\n## Risks and alternatives\nSchool dropout.\n## Approvals and stewardship\nConfirm data access.' } },
    { write: { 'Evaluation-and-impact.md': 'Compare changes in attendance.' } },
    { write: { 'Budget-justification.md': '## Cost breakdown\nResearch time.\n## Totals and limits\nPending.\n## Justification\nCompare school records.\n## To confirm\n- Pay rates.' } },
    { write: { 'Draft.tex': proposal } }, { write: { 'Proposal.tex': proposal } }, { write: { 'Summary.tex': proposal } },
    { write: { 'Submission-checklist.md': '## Readiness\nBlocked.\n## Compliance matrix\nCheck length.\n## Panel concerns\nClarify sample.\n## Submission schedule\nConfirm deadline.\n## Applicant decisions\nVerify rates.' } },
  ] }), home = folderFor('home'), net = await web(), w = await launch({ ...f.env, TRELLIS_WEB: net.at, TRELLIS_HOME: join(home, 'Trellis') });
  const doc = `document.querySelector('.sheet')`;
  try {
    await w.until(`document.querySelector('#question')&&!document.querySelector('.load')`); await w.type('#question', 'A proposal for our study'); await w.click('Grant Proposal'); assert.match(await w.run(`return document.querySelector('#question').placeholder`), /funding request/); await pic(w, '110-new-template'); assert.deepEqual(await w.run(cut), []);
    await w.click('Ask me at every step'); await w.click('Send'); await w.until(`document.querySelectorAll('.nd.new').length===14`); await w.settle(); await pic(w, '111-template'); assert.deepEqual(await w.run(overlaps), []); assert.deepEqual(await w.run(cut), []);
    // a proposed plan is drawn in the look that the Appearance page shows
    const drawn = (g: string) => w.run(`const at=document.querySelector(${JSON.stringify(g)}).querySelector('.th'),all=[...at.children].map(p=>getComputedStyle(p));return JSON.stringify([all.map(c=>c.opacity),all[2].strokeWidth,all[2].stroke])`), dashes = `return getComputedStyle(document.querySelector('.base .new .th')).strokeDasharray`;
    for (const look of ['Fine', 'Solid', 'Threads']) {
      await w.click('Settings'); await w.until(`!!document.querySelector('.setn')`); await w.click('Appearance'); await w.until(`!!document.querySelector('.prev')`); await w.click('Linen'); await w.click(look); const want = await drawn('.prev .base > g'); await w.click('Attendance-Change'); await w.until(`document.querySelectorAll('.nd.new').length===14`);
      assert.equal(await drawn('.base .new'), want, look); assert.equal(await w.run(dashes), 'none'); assert.ok(await w.run(`return new Set([...document.querySelectorAll('.base .new .th')].map(e=>getComputedStyle(e).stroke)).size`) as number === 1, 'pending connections share the ordinary waiting style'); await pic(w, `118-proposed-${look}`); }
    await w.click('Approve and start'); await w.until(`document.querySelector('.msg').innerText.includes('Funding call is yours to provide')`); await pic(w, '112-your-turn'); await w.click('Add Funding call'); await w.until(`document.querySelector('.give')`); await pic(w, '113-give'); await w.type('#give', 'Proposals have at most 15 pages.'); await w.click('Save what I wrote'); await w.until(`!document.querySelector('#give')`); await w.click('Close');
    await w.click('Open Team and budget'); await w.until(`document.querySelector('#give')?.value.includes('Principal investigator')`); await pic(w, '113b-team'); await w.click('Save this'); await w.until(`!document.querySelector('#give')`); await w.click('Close');
    await w.until(`document.querySelector('[aria-label^="Open Requirements ("].ask')`, 60_000); await w.click('Open Requirements'); await w.until(`document.querySelectorAll('.desk .pane').length===7`);
    await w.until(`document.querySelector('.status-banner')?.innerText.includes('not among your files')`); await pic(w, '113c-missing'); await w.click('Add health.example/guide'); await w.until(`!document.querySelector('.status-banner')`); assert.ok(await w.run(`return document.body.innerText.includes('Advice')`)); await w.click('Run again'); await w.until(`document.querySelector('.desk')?.innerText.includes('None.')&&[...document.querySelectorAll('.ft button')].some(b=>b.innerText==='Approve')`, 60_000); await pic(w, '113d-again'); await w.click('Evidence'); await w.until(`document.querySelector('.ev')`); await w.click('Approve'); await w.until(`document.querySelector('[aria-label^="Open Direction ("].ask')`, 60_000);
    await w.click('See the options'); await w.until(`document.querySelectorAll('.ways section').length===9`); await w.settle();
    const proposers = await w.run(`return [...document.querySelectorAll('.ways section > p.g:first-of-type')].map(p=>p.innerText.trim())`) as string[];
    for (const model of ['Claude Test 1', 'Codex Test 1', 'Claude Quick 1']) assert.equal(proposers.filter((p) => p === 'Proposed by ' + model).length, 3, model);
    await pic(w, '114-options'); assert.ok(!await w.run(`return [...document.querySelectorAll('.ft button')].some(b=>b.innerText==='Approve'&&b.checkVisibility())`));
    await w.type('[aria-label="What else counts for your choice"]', 'Take over the timeline of A.'); await w.click('Choose B'); await w.until(`!${doc}`); await w.click('Open Direction'); await w.until(`document.querySelector('.ways .on')?.innerText.includes('You chose this')`); await w.until(`document.querySelector('.pick')?.innerText.includes('This counts as well: Take over the timeline of A.')`);
    assert.match(await w.run(`return document.querySelector('.ways .on h3').innerText`) as string, /^B\. Compare neighbors/);
    await pic(w, '115-chosen'); await w.click('Close');
    await w.until(`document.querySelector('[aria-label^="Open Outline ("].ask')`, 60_000);
    const outlineJob = JSON.parse(readFileSync(join(f.dir, 'claude-saw-2.json'), 'utf8'));
    assert.match(readFileSync(join(outlineJob.cwd, 'Direction.md'), 'utf8'), /\*\*You chose B\. Compare neighbors\*\*/, 'Outline receives the applicant’s choice even when every model recommends A');
    await w.click('Open Outline'); await w.click('Edit instructions'); await w.until(`document.querySelector('#most')`); await w.click('Wait, then lock it'); await w.type('#most', '200'); await w.until(`document.querySelector('.tst').innerText.includes('At most 200 words')`); await pic(w, '116-limits'); await w.click('Save changes'); await w.until(`document.querySelector('.ft').innerText.includes('Run again')`); await w.click('Run again'); await w.until(`document.querySelector('.ft').innerText.includes('passed')`, 15000);
    await w.click('Approve'); await w.until(`!${doc}`); await w.click('Open Outline'); await w.until(`document.querySelector('.ft').innerText.includes('Approved and locked')`); assert.ok(!/Change models/.test(await w.run(`return ${doc}.innerText`) as string), 'a locked step keeps its result'); await w.click('Unlock'); await w.type('#wish', 'The call changed'); await pic(w, '117-unlock'); await w.click('Unlock'); await w.until(`document.querySelector('.ft').innerText.includes('Approved.')`); await w.click('Close');
    for (const name of ['Evidence of need', 'Work plan', 'Evaluation and impact', 'Budget justification', 'Draft', 'Panel review', 'Proposal', 'Summary', 'Submission checklist']) {
      await w.until(`document.querySelector('[aria-label^="Open ${name} ("].ask')`, 60_000);
      await w.click('Open ' + name);
      await w.until(`document.querySelector('.sheet h1')?.innerText==='${name}' && !document.querySelector('.blank')`);
      if (name === 'Summary') {
        await w.click('Checks'); await w.until(`document.querySelector('.sheet').innerText.includes('At most 1 page')`);
        await w.click('Paper');
      }
      if (name === 'Submission checklist') await w.until(`document.querySelector('.sheet').innerText.includes('Blocked.')`);
      if (name === 'Panel review') { // one place to decide on every comment
        await w.until(`document.querySelector('.rulings')`); await w.click('Decide on '); await w.until(`document.querySelector('.ruling select')`); await w.run(`const e=document.querySelector('.ruling select');e.value='not';e.dispatchEvent(new Event('change',{bubbles:true}))`); await w.until(`document.querySelector('.rulings summary').innerText.includes('1 decided.')`); await pic(w, '117b-rulings'); assert.deepEqual(await w.run(cut), []);
      }
      if (name === 'Evidence of need') {
        await w.click('Approve 3 sources'); await w.until(`!document.querySelector('.src input')`); await w.click('Close');
      } else await w.click('Approve');
      await w.until(`!${doc}`);
    }
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('a project is removed: its folder stays, or goes to the Trash if you say so', { timeout: 60_000 }, async () => {
  const f = fakes({ turns: [{ hang: true }] }), home = folderFor('home'), data = folderFor('data'), bin = folderFor('bin'), a = make(join(home, 'First'), [], {}, 'First'), b = make(join(home, 'Second'), [], {}, 'Second'), c = make(join(home, 'Third'), [], {}, 'Third'), d = make(join(c.folder, 'Inner'), [], {}, 'Inner'); b.link(a, 'question'); writeFileSync(join(b.folder, 'My photo.jpg'), 'x');
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: b.folder, recent: [b, a, c, d].map((s) => ({ id: s.project.id, folder: s.folder, name: s.project.name })) }));
  const kept = () => JSON.parse(readFileSync(join(data, 'settings.json'), 'utf8')), box = `document.querySelector('.leave')`, says = (t: string) => w.until(`${box}?.innerText.includes(${JSON.stringify(t)})`), press = (t: string) => w.run(`[...${box}.querySelectorAll('button')].find(e=>e.innerText===${JSON.stringify(t)}).click()`),
    chooseFolder = (trash: boolean) => w.run(`${box}.querySelectorAll('input[name=folder]')[${Number(trash)}].click()`);
  const w = await launch({ ...f.env, TRELLIS_DATA: data, TRELLIS_HOME: join(home, 'Trellis'), TRELLIS_TRASH: bin });
  try {
    // from All projects: the folder stays
    await w.project(); await w.click('All projects'); await w.until(`document.querySelectorAll('.prow').length===4`); await pic(w, '160-all'); await w.click('More actions for First'); await w.click('Remove project'); await says('Remove from project list only'); await pic(w, '161-keep'); assert.deepEqual(await w.run(cut), []); await press('Cancel'); await w.until(`!${box}`);
    await w.click('More actions for First'); await w.click('Remove project'); await says('Remove from project list only'); await press('Remove from project list'); await w.until(`!${box}&&document.querySelectorAll('.prow').length===3`); assert.ok(existsSync(join(a.folder, '.trellis/project.json'))); assert.deepEqual(kept().recent.map((r: { name: string }) => r.name), ['Second', 'Third', 'Inner']);
    // a step that runs has to be stopped first
    await w.run(`[...document.querySelectorAll('.prow')].find(e=>e.innerText.includes('Second')).click()`); await w.until(`document.querySelector('.goalrow')`); await w.click('Generate draft'); await w.until(`document.querySelector('.nd.work')`); await w.click('More for this project'); await w.until(`document.querySelector('.menu')`); await w.click('Project folder'); await w.click('Remove project'); await says('Stop it first'); assert.ok(!(await w.run(`return ${box}.innerText`) as string).includes('Remove from project list only')); await press('Cancel'); await w.until(`!${box}`); await w.click('Close'); await w.click('Stop'); await w.until(`!document.querySelector('.nd.work')`);
    // from its own folder page: the folder goes to the Trash, with a word about what else is in it
    await w.click('More for this project'); await w.until(`document.querySelector('.menu')`); await w.click('Project folder'); await w.click('Remove project'); await says('Remove from project list only'); await chooseFolder(true); await says('My photo.jpg. It goes to the Trash too'); await pic(w, '162-trash'); assert.deepEqual(await w.run(cut), []); await press('Remove and move folder to Trash'); await w.until(`!${box}&&document.querySelectorAll('.prow').length===2`);
    assert.ok(!existsSync(b.folder) && existsSync(join(bin, 'Second', 'My photo.jpg')) && existsSync(join(c.folder, '.trellis'))); assert.equal(kept().last, undefined);
    // a folder with another project in it is never deleted
    await w.click('Settings'); await w.click('Project folders'); await w.until(`document.querySelector('[aria-label="Remove Third"]')||[...document.querySelectorAll('button')].some(b=>b.innerText.startsWith('Remove Third'))`); await w.click('Remove Third'); await says('Remove from project list only'); await chooseFolder(true); await press('Remove and move folder to Trash'); await says('Trellis does not delete it'); assert.ok(existsSync(d.folder)); await chooseFolder(false); await press('Remove from project list'); await w.until(`!${box}`); await w.click('Remove Inner'); await says('Remove from project list only'); await press('Remove from project list'); await w.until(`document.querySelector('.page').innerText.includes('None yet')`); await pic(w, '163-none'); await w.click('Trellis'); await w.until(`document.querySelector('#question')`); assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('devices: a phone is added with a code, works in its own project, and loses access when it is removed', { timeout: 60_000 }, async () => {
  const f = fakes({ turns: [{ write: { 'Report.md': 'Attendance rose by 2 points.' }, ms: 300 }], usage: { five_hour: { utilization: 2, resets_at: '2026-12-22T13:10:00Z' } } }), home = folderFor('home'), data = folderFor('data'), at = `127.0.0.1:${30000 + (process.pid % 9000)}`;
  const s = make(join(home, 'School start times')), other = make(join(home, 'Grant'), [], { name: 'Outline' }, 'Apply for a grant'); other.change(['Call rules', 'Budget', 'Draft', 'Slides'].map((name, i, all) => ({ do: 'add', id: `x${i}`, set: step({ name, needs: ['question', ...(i ? [`x${i - 1}`] : [])] }) }))); writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: s.folder, recent: [s, other].map((x) => ({ id: x.project.id, folder: x.folder, name: x.project.name })) }));
  const w = await launch({ ...f.env, TRELLIS_DATA: data, TRELLIS_NET: at, TRELLIS_TAILSCALE: join(import.meta.dirname, 'tailscale.cjs') }); let phone: typeof w | undefined;
  try {
    await w.project(); await w.click('Settings'); await w.click('Devices'); await w.until(`document.body.innerText.includes('No other device is connected')`); await pic(w, '140-devices'); await w.click('Add a device'); await w.until(`document.querySelector('.pair .code')`); await pic(w, '141-add-device'); assert.match(await w.text(), /Waiting for the pairing page to open/); await w.click('Connect from anywhere'); await w.until(`document.querySelector('.pair .dfl')`); await pic(w, '140b-from-anywhere'); await w.click('Turn on'); await w.until(`document.querySelector('.dfl').innerText.includes('Open the sign-in page')`); writeFileSync(join(data, 'devices/tailscale/state/signed'), ''); await w.until(`document.querySelector('.pair .addr')?.innerText==='http://100.99.1.2'`); await pic(w, '141b-add-over-tailscale'); assert.match(await w.text(), /me@example.org/); await w.click('Same network'); assert.deepEqual(await w.run(cut), []);
    const code = await w.run(`return document.querySelector('.pair .code').innerText`) as string, wide = `document.documentElement.scrollWidth>innerWidth||[...document.querySelectorAll('.top button,.goalrow button,.foot button,.dh button:not([role=tab]),.ft button')].some(e=>{const r=e.getBoundingClientRect();return e.getClientRects().length&&(r.left<0||r.right>innerWidth+1)})`;
    phone = await launch({ TRELLIS_PAGE: `https://${at}/#${code.replace(' ', '')}` }, [390, 844], true); const p = phone, fits = async (n: string) => { await pic(p, n); assert.equal(await p.run(`return ${wide}`), false, n); };
    await p.until(`document.querySelector('.join input')?.value.length===8`); await w.until(`document.querySelector('.why.come')?.innerText.includes('has opened the page')`); await fits('142-join'); await p.type('.join label:nth-of-type(2) input', 'Test phone'); await p.click('Connect'); await w.until(`document.querySelector('.devs')?.innerText.includes('Connected now')`); await pic(w, '143-device-listed');
    await w.click('List'); await w.until(`document.querySelector('.devs .device-list')`);
    await w.click('Rename'); await w.type('.device-detail input', 'Travel phone'); await w.click('Save');
    await w.until(`document.querySelector('.device-detail h2')?.innerText==='Travel phone'`);
    await w.click('Map'); await w.until(`document.querySelector('.devs .device-map')`);
    await p.project(); await fits('144-phone-project'); assert.ok(!(await p.run(`return [...document.querySelectorAll('button')].filter(b=>b.checkVisibility()).map(b=>b.innerText+b.ariaLabel).join()`)).match(/Open a project|Speak/));
    // work started on the phone is seen at the computer, and approved on the phone
    assert.equal(await p.run(`return document.querySelector('.view-toggle [aria-pressed=true]').innerText`), 'List');
    await p.click('Weave'); await p.click('Connect'); await fits('144-phone-connect');
    await p.click('Report'); await p.click('Question');
    await p.until(`document.querySelector('.connection-dialog[open] .err')`);
    await p.click('Cancel'); await p.click('Done'); await p.click('List');
    await p.click('Generate draft');
    await p.until(`document.querySelector('.step-list tr:first-child .st-badge.ask')`, 15000);
    await w.click('Did attendance'); await w.until(`document.querySelector('.nd.ask')`);
    await p.resize(375, 667);
    await p.settle();
    assert.ok(await p.run(`const b=document.querySelector('.msg .k'), r=b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))`), 'the review action receives taps');
    await p.click('Review draft'); await p.until(`document.querySelector('.ft')`); await p.settle(); await fits('145-phone-read');
    assert.ok(await p.run(`return document.querySelector('.sheet .scr').clientHeight>300 && !document.querySelector('.band-toggle,#chat')`));
    await p.resize(844, 390); await p.settle();
    assert.ok(await p.run(`return document.querySelector('.sheet .scr').clientHeight>100 && document.querySelector('.ft .k').getBoundingClientRect().bottom<=innerHeight`));
    await p.click('Ask for a change'); await p.resize(390, 500); await p.type('#wish', 'Please clarify.'); await p.settle();
    assert.ok(await p.run(`return document.querySelectorAll('textarea').length===1 && document.querySelector('.ft .k').getBoundingClientRect().bottom<=innerHeight`));
    await p.click('Cancel'); await p.resize(390, 844);
    await p.click('Approve'); await p.until(`!document.querySelector('.ft')`); assert.equal(s.project.versions.report, undefined); await w.until(`!document.querySelector('.nd.ask')`);
    await p.click('Conversation'); await p.until(`document.querySelector('.talk')`);
    assert.ok(await p.run(`return document.querySelector('#chat').clientWidth>innerWidth*.75`));
    await p.click('Close'); await p.until(`document.querySelector('.goalrow')`);
    // each window has its own project
    await p.click('All projects'); await p.until(`document.querySelectorAll('.prow').length===2`); await fits('146-phone-all'); await p.run(`[...document.querySelectorAll('.prow')].find(b=>b.innerText.includes('grant')).click()`); await p.until(`document.querySelector('.goalrow h1')?.innerText.includes('grant')`); assert.match(await w.run(`return document.querySelector('.goalrow h1').innerText`), /attendance/i); await p.click('Weave'); await p.until(`document.querySelector('.map')`); await fits('151-phone-long'); assert.ok(await p.run(`const m=document.querySelector('.map');return m.scrollWidth>m.clientWidth`)); assert.deepEqual(await p.run(overlaps), []); await fields(p); await p.settle(); assert.ok(await p.run(`return document.querySelector('.sheet').getBoundingClientRect().top>=Math.max(...[...document.querySelectorAll('.top .nav')].map(e=>e.getBoundingClientRect().bottom))`), 'the page starts below the projects'); await fits('147-phone-step'); await p.click('Close without');
    await p.click('Trellis'); await p.until(`document.querySelector('.save')`); await fits('148-phone-new'); await p.click('Settings'); await p.until(`document.querySelector('.ag')`); await fits('149-phone-settings'); assert.ok(!(await p.text()).includes('Disconnect'));
    // what is refused is refused by the computer, not only hidden
    const says = await p.run(`void fetch('/events?page=second-page');await new Promise(r=>setTimeout(r,300));const r={};for(const n of ['connect','disconnect','connectService','addDevice','editDevice','removeDevice','devices','showProject','setHome','openProject','pickFiles','addSkill','constructor','usual'])r[n]=(await(await fetch('/api/'+n,{method:'POST',headers:{'x-trellis-page':'second-page'},body:'["claude"]'})).json());return r`) as Record<string, { error?: string }>;
    assert.equal(says.usual!.error, undefined); delete says.usual; for (const [n, x] of Object.entries(says)) assert.match(x.error ?? 'it was done', /only be done at the computer/, n);
    await w.click('Settings'); await w.click('Devices'); await w.until(`document.querySelector('.devs')`); await w.click('Pause access'); await w.until(`document.querySelector('.devs').innerText.includes('Access paused')`);
    await p.until(`document.querySelector('.cut')?.innerText.includes('paused')`);
    await w.click('Resume access'); await w.until(`document.querySelector('.device-host').innerText.includes('Listening')`);
    await p.run('setTimeout(()=>location.reload(),100)'); await p.project();
    await w.until(`document.querySelector('.devs').innerText.includes('Connected now')`);
    await w.click('Remove Travel phone'); await w.click('Remove Travel phone'); await p.until(`document.querySelector('.cut:not([hidden])')||document.querySelector('.join')`, 15000); await pic(p, '150-phone-removed'); await w.until(`!document.querySelector('.devs')`);
    await w.click('Add a device'); await w.until(`document.querySelector('.pair .code')`); await w.click('iOS app (preview)');
    await w.until(`document.querySelector('.pair img') && document.querySelector('.pair').innerText.includes('test build')`);
    await pic(w, '151-ios-preview'); await w.until(`document.querySelector('.pair-top button:enabled')`); await w.click('Cancel'); await w.until(`!document.querySelector('.pair')`);
    assert.deepEqual(w.problems, []); assert.deepEqual(p.problems.filter((x) => !/Failed to load resource|ERR_/.test(x)), []);
  } finally { await phone?.close(); await w.close(); }
});
});

test('bulk writer preview changes only selected pending writers in one project', { timeout: 30_000 }, async () => {
  const home = folderFor('writers'), data = folderFor('data'), f = fakes({ turns: [] });
  const s = make(join(home, 'Study'), [], {}, 'Study'), other = make(join(home, 'Other'), [], {}, 'Other');
  s.change([{ do: 'add', id: 'next', set: step({ name: 'Next', needs: ['report'] }) }]);
  const read = (folder: string) => JSON.parse(readFileSync(join(folder, '.trellis/project.json'), 'utf8'));
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: s.folder, recent: [s, other].map((x) => ({ folder: x.folder, id: x.project.id, name: x.project.name })) }));
  const w = await launch({ ...f.env, TRELLIS_DATA: data });
  try {
    await w.project(); await w.click('Settings'); await w.click('Agents and models');
    await w.click('Change unstarted writers');
    await w.run(`const pick = document.querySelector('[aria-label="New writer for selected steps: how hard it thinks"]'); pick.value = 'high'; pick.dispatchEvent(new Event('change', { bubbles: true }))`);
    await w.until(`document.body.innerText.includes('Change 2 writers in Study')`);
    await w.run(`document.querySelectorAll('details[open] input[type="checkbox"]')[1].click()`);
    await w.click('Change 1 writer in Study');
    await w.until(`document.querySelector('[aria-label="Report: does the work: how hard it thinks"]')?.value === 'high'`);
    await w.click('Appearance'); await w.click('Agents and models');
    const [first, next] = read(s.folder).steps.slice(1);
    assert.deepEqual([first.worker.effort, next.worker.effort, first.checker, read(other.folder).steps[1].worker.effort], ['high', 'low', codex, 'low']);
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('a finished grant still shows a blocked checklist and the unpriced budget after reopening', { timeout: 30_000 }, async () => {
  const folder = join(folderFor('grant'), 'Study'), data = folderFor('data'), f = fakes({ turns: [] });
  const s = make(folder, [], { name: 'Budget justification', checks: [], checker: undefined }, 'NSF instrument');
  s.change([{ do: 'add', id: 'audit', set: step({ name: 'Submission checklist', needs: ['budget-justification'], checks: [], checker: undefined }) }]);
  const runner = new Runner({ claude: {
    info: async () => { throw new Error('unused'); }, limits: async () => true,
    ask: async () => ({ document: s.current('budget-justification') ? 'BLOCKED pending prices.' : '| Item | Amount |\n| --- | --- |\n| Meter | Pending |' }),
  } });
  for (const id of ['budget-justification', 'submission-checklist']) {
    await runner.start(s, id);
    assert.equal(s.state(id), 'needs-you');
    assert.ok(s.view().reviewNotes?.[id]?.length);
    s.approve(id, s.project.attempts[id]!.sha!);
  }
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: folder }));
  const w = await launch({ ...f.env, TRELLIS_DATA: data });
  try {
    await w.project();
    await w.until(`document.body.innerText.includes('Submission blocked')`);
    assert.match(await w.text(), /Unpriced · 0 priced, 1 missing/);
    await w.click('Review checklist');
    await w.until(`document.querySelector('.sheet')?.innerText.includes('BLOCKED pending prices')`);
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('dragging between ports changes inputs without moving steps, and a return line can wait for the first result', { timeout: 35_000 }, async () => {
  const f = fakes({ turns: [] }), folder = join(folderFor('links'), 'Study'), data = folderFor('data'), s = make(folder);
  s.change([{ do: 'add', id: 'review', set: step({ name: 'Review', needs: ['report'] }) }]);
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: folder }));
  const w = await launch({ ...f.env, TRELLIS_DATA: data });
  const link = async (from: string, to: string) => {
    await w.settle();
    const src = `[data-port="${from}"]`, dst = `[data-node-id="${to}"]`;
    await w.hover(`[data-node-id="${from}"]`);
    await w.hover(src);
    await w.until(`getComputedStyle(document.querySelector('${src}')).opacity === '1'`);
    const [dx, dy] = await w.run(`const rect=s=>document.querySelector(s).getBoundingClientRect(),a=rect('${src}'),b=rect('${dst}');return [b.x+b.width/2-a.x-a.width/2,b.y+b.height/2-a.y-a.height/2]`);
    await w.drag(src, dx, dy);
    await w.until(`document.querySelector('.connection-dialog[open] select')?.value === '${to}'`);
  };
  const select = async (label: string, value: string) => {
    const selector = `.connection-dialog[open] select[aria-label="${label}"]`;
    await w.until(`document.querySelector('${selector}')`);
    await w.run(`const s=document.querySelector('${selector}');s.value='${value}';s.dispatchEvent(new Event('change',{bubbles:true}))`);
  };
  try {
    await w.project();
    await link('question', 'review'); await w.click('Connect steps');
    await w.until(`document.querySelector('.st[data-from="question"][data-to="review"]')`);
    await link('question', 'review'); await w.click('Disconnect');
    await w.until(`!document.querySelector('.st[data-from="question"][data-to="review"]')`);
    await link('review', 'report'); await w.click('Save feedback');
    await w.until(`document.querySelector('.feedback-pin')`);
    await pic(w, 'feedback-arcs');
    const saved = JSON.parse(readFileSync(join(folder, '.trellis/project.json'), 'utf8'));
    assert.equal(saved.places, undefined);
    assert.deepEqual(saved.steps[1].feedback, { review: 0 });
    assert.deepEqual(saved.steps[2].needs, ['report']);
    await link('report', 'review');
    assert.match(await w.run(`return document.querySelector('.connection-dialog .err').innerText`), /Connect another input to Review/);
    assert.equal(await w.run(`return document.querySelector('.connection-dialog .k').disabled`), true);
    await w.click('Cancel');
    await w.clickThread('.return-link .link-hit', 0.3);
    await w.until(`document.querySelector('.connection-dialog[open] select[aria-label="Feedback version"]')`);
    await w.click('Cancel');
    await w.run(`document.querySelector('.feedback-pin').click()`);
    await select('Feedback version', '-1');
    await w.click('Disconnect');
    await w.until(`!document.querySelector('.feedback-pin')`);
    const disconnected = JSON.parse(readFileSync(join(folder, '.trellis/project.json'), 'utf8'));
    assert.equal(disconnected.steps[1].feedback, undefined);
    assert.deepEqual(disconnected.steps[2].needs, ['report']);

    // Give Review another input, then disconnect the two agent steps via the list.
    await w.run(`document.querySelector('[data-port="question"]').focus()`);
    await w.key('Enter');
    await w.until(`document.querySelector('.connection-dialog[open] select')?.value === 'review'`);
    assert.equal(await w.run(`return document.querySelector('.connection-dialog .k').innerText.trim()`), 'Connect steps');
    assert.equal(await w.run(`return document.querySelector('.connection-dialog optgroup[label="Existing connections"] option').value`), 'report');
    await w.click('Connect steps');
    await w.until(`document.querySelector('.st[data-from="question"][data-to="review"]')`);
    await w.click('Connect from Report');
    await select('Destination step', 'review');
    await w.click('Disconnect');
    await w.until(`!document.querySelector('.st[data-from="report"][data-to="review"]')`);
    const changed = JSON.parse(readFileSync(join(folder, '.trellis/project.json'), 'utf8'));
    assert.deepEqual(changed.steps[2].needs, ['question']);
    assert.deepEqual(changed.steps[1].needs, ['question']);
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('Weave reveals a centered handle, supports two-step selection and confirms thread removal', { timeout: 35_000 }, async () => {
  const f = fakes({ turns: [] }), folder = join(folderFor('connect'), 'Study'), data = folderFor('data');
  const s = make(folder, [], {}, 'Do later school start times improve attendance?');
  s.change([{ do: 'add', id: 'review', set: step({ name: 'Review', needs: ['report'] }) }]);
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: folder }));
  const w = await launch({ ...f.env, TRELLIS_DATA: data });
  const node = (id: string) => `[data-node-id="${id}"]`;
  const tap = (sel: string) => w.drag(sel, 0, 0);
  const thread = '.link-hit[data-from="question"][data-to="review"]';
  try {
    await w.project();
    await w.hover('.goalrow h1'); await w.settle();
    assert.ok(await w.run(`return [...document.querySelectorAll('.step-port')].every(b=>getComputedStyle(b).opacity==='0' && getComputedStyle(b).pointerEvents==='none')`));
    for (const scale of [1, 1.25, 2]) {
      await w.resize(850, 760, scale); await w.settle();
      assert.ok(await w.run(`return document.querySelector('.ttl .ib').getBoundingClientRect().right < document.querySelector('.view-toggle').getBoundingClientRect().left`));
      await w.hover(node('report')); await w.settle();
      assert.ok(await w.run(`const b=document.querySelector('[data-port=report]'),center=e=>{const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]};const [x,y]=center(b);return getComputedStyle(b).opacity==='1' && ['path','circle'].every(s=>{const [a,c]=center(b.querySelector(s));return Math.hypot(x-a,y-c)<.01})`));
    }
    await w.hover('.goalrow h1');
    await w.run(`document.querySelector('[data-node-id=report]').focus()`);
    await w.key('Tab'); await w.settle();
    assert.equal(await w.run(`return document.activeElement.dataset.port`), 'report');
    await w.key('Enter'); await w.until(`document.querySelector('.connection-dialog[open]')`);
    await w.click('Cancel');
    assert.equal(await w.run("return !!document.querySelector('.map-tools .connect-mode')"), false);
    await w.click('More for this project');
    await w.run("return [...document.querySelectorAll('.menu [role=menuitem]')].find(b=>b.innerText==='Connect').click()");
    await w.until("document.querySelector('.connect-guide')"); await tap(node('question'));
    await w.until(`document.querySelector('[data-node-id=review][data-link=target]')`);
    assert.equal(await w.run(`return document.querySelector('[data-node-id=report]').dataset.link`), undefined);
    await tap(node('review')); await w.click('Connect steps');
    await w.until(`document.querySelector('${thread}')`);
    await tap(node('report')); await w.key('Escape');
    await w.until(`!document.querySelector('.connect-guide')`);
    await w.settle(); await w.clickThread(thread);
    await w.until(`document.querySelector('.connection-dialog[open] .k')?.innerText==='Disconnect'`);
    await w.click('Cancel');
    assert.ok(await w.run(`return !!document.querySelector('${thread}')`));
    await w.clickThread(thread); await w.click('Disconnect');
    await w.until(`!document.querySelector('${thread}')`);
    const saved = JSON.parse(readFileSync(join(folder, '.trellis/project.json'), 'utf8'));
    assert.equal(saved.places, undefined);
    assert.deepEqual(saved.steps[2].needs, ['report']);
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('Connect supports node dragging and removing a named input or feedback without aiming at a strand', { timeout: 35_000 }, async () => {
  const folder = join(folderFor('connect-drag'), 'Study'), data = folderFor('data'), s = make(folder);
  s.change([{ do: 'add', id: 'review', set: step({ name: 'Review', needs: ['report'] }) }]);
  for (const [id, text] of [['report', 'Draft'], ['review', 'First'], ['review', 'Second']] as const) {
    const a = s.begin(id);
    writeFileSync(join(s.attemptDir(a), s.step(id).file), text);
    s.update(a, { state: 'ready', sha: sha(text) });
    s.approve(id, sha(text));
  }
  s.change([{ do: 'change', id: 'report', set: { feedback: { review: 1 } } }]);
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: folder }));
  const w = await launch({ ...fakes({ turns: [] }).env, TRELLIS_DATA: data });
  const saved = () => JSON.parse(readFileSync(join(folder, '.trellis/project.json'), 'utf8'));
  const choose = async (pair: string) => {
    await w.run(`const s=document.querySelector('.connect-guide select');s.value='${pair}';s.dispatchEvent(new Event('change',{bubbles:true}))`);
    await w.until(`document.querySelector('.connection-dialog[open]')`);
  };
  try {
    await w.project();
    await w.click('More for this project');
    await w.run("return [...document.querySelectorAll('.menu [role=menuitem]')].find(b=>b.innerText==='Connect').click()");
    await w.until("document.querySelector('.connect-guide')");
    await w.settle();
    const [dx, dy] = await w.run(`const rect=id=>document.querySelector('[data-node-id='+id+']').getBoundingClientRect(),a=rect('question'),b=rect('review');return [b.x+b.width/2-a.x-a.width/2,b.y+b.height/2-a.y-a.height/2]`);
    await w.drag('[data-node-id=question]', dx, dy);
    await w.until(`document.querySelector('.connection-dialog[open] select')?.value==='review'`);
    await w.click('Connect steps');
    await w.until(`document.querySelector('.connect-guide option[value="question:review"]')`);
    assert.deepEqual(saved().steps[2].needs, ['report', 'question']);
    assert.equal(saved().places, undefined);
    await choose('question:review');
    await w.click('Disconnect');
    await w.until(`!document.querySelector('.connect-guide option[value="question:review"]')`);
    assert.deepEqual(saved().steps[2].needs, ['report']);
    await choose('review:report');
    assert.equal(await w.run(`return document.querySelector('[aria-label="Feedback version"]').value`), '1');
    await w.click('Disconnect…');
    const preview = await w.run(`return document.querySelector('.connection-dialog').innerText`);
    assert.match(preview, /last approved version of Report did not use this input/);
    assert.doesNotMatch(preview, /need to run/);
    await w.click('Cancel');
    assert.deepEqual(saved().steps[1].feedback, { review: 1 });
    await choose('review:report');
    await w.click('Disconnect…');
    await w.click('Disconnect');
    await w.until(`!document.querySelector('.feedback-pin')`);
    assert.equal(saved().steps[1].feedback, undefined);
    assert.equal(saved().versions.review.length, 2);
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('right-click disconnects only the chosen input or feedback and protects the final input', { timeout: 35_000 }, async () => {
  const folder = join(folderFor('line-menu'), 'Study'), data = folderFor('data'), s = make(folder);
  s.change([{ do: 'add', id: 'review', set: step({ name: 'Review', needs: ['report', 'question'] }) }]);
  s.change([{ do: 'change', id: 'report', set: { feedback: { review: 0 } } }]);
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: folder }));
  const w = await launch({ ...fakes({ turns: [] }).env, TRELLIS_DATA: data });
  const saved = () => JSON.parse(readFileSync(join(folder, '.trellis/project.json'), 'utf8'));
  const extra = '.link-hit[data-from=question][data-to=review]';
  try {
    await w.project(); await w.settle();
    await w.right('.feedback-pin');
    await w.click('Disconnect Review ↶ Report');
    await w.until("document.querySelector('.connection-dialog[open] .k')?.innerText==='Disconnect'");
    assert.equal(await w.run("return document.querySelectorAll('.connection-dialog select').length"), 0);
    await w.click('Cancel');
    assert.deepEqual(saved().steps[1].feedback, { review: 0 });
    await w.click('Zoom in');
    await w.clickThread('.return-link .link-hit', 0.3, 'right');
    await w.click('Disconnect Review ↶ Report'); await w.click('Disconnect');
    await w.until("!document.querySelector('.feedback-pin')");
    assert.equal(saved().steps[1].feedback, undefined);
    await w.click('Reset zoom'); await w.settle();
    // The two inputs share the first stretch of this line.
    await w.clickThread(extra, 0.17, 'right');
    assert.deepEqual(await w.run("return [...document.querySelectorAll('.menu [role=menuitem]')].map(b=>b.innerText).sort()"),
      ['Disconnect Question → Report', 'Disconnect Question → Review']);
    await w.key('Escape'); await w.until("!document.querySelector('.menu')");
    assert.deepEqual(saved().steps[2].needs, ['report', 'question']);
    await w.clickThread(extra, 0.55, 'right');
    await w.click('Disconnect Question → Review'); await w.click('Disconnect');
    await w.until(`!document.querySelector('${extra}')`);
    assert.deepEqual(saved().steps[2].needs, ['report']);
    await w.settle();
    await w.clickThread('.link-hit[data-from=report][data-to=review]', 0.55, 'right');
    await w.click('Disconnect Report → Review');
    await w.until("document.querySelector('.connection-dialog[open] .k')?.disabled");
    assert.match(await w.run("return document.querySelector('.connection-dialog .err').innerText"), /Connect another input/);
    await w.click('Cancel');
    assert.deepEqual(saved().steps[2].needs, ['report']);
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('History compares saved results and keeps a decision when the step is reopened', { timeout: 35_000 }, async () => {
  const f = fakes({ turns: [] }), folder = join(folderFor('rounds'), 'Study'), data = folderFor('data'), s = make(folder);
  for (const text of ['A short trial.', 'A longer trial.']) {
    const a = s.begin('report');
    writeFileSync(join(s.attemptDir(a), s.step('report').file), text);
    s.update(a, { state: 'ready', sha: sha(text) });
    s.approve('report', a.sha!);
  }
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: folder }));
  const w = await launch({ ...f.env, TRELLIS_DATA: data });
  const compare = async () => {
    await w.until(`document.querySelector('.nd[data-node-id="report"]') && !document.querySelector('.sheet')`);
    await w.click('Open Report'); await w.until(`document.querySelector('.sheet')`);
    await w.click('History'); await w.until(`document.querySelector('.round-toggle')`);
    await w.click('Compare rounds'); await w.until(`document.querySelector('.rounds .diff ins')?.textContent.includes('longer')`);
  };
  try {
    await w.project(); await compare();
    await w.type('.reflection textarea', 'Try a second sample.');
    await w.run(`const e=document.querySelector('.reflection select');e.value='continue';e.dispatchEvent(new Event('change',{bubbles:true}))`);
    await w.run(`document.querySelector('.reflection button.k').click()`);
    await w.until(`document.querySelector('.reflection button.k')?.innerText === 'Saved'`);
    await w.click('Close'); await compare();
    assert.equal(await w.run(`return document.querySelector('.reflection textarea').value`), 'Try a second sample.');
    assert.equal(await w.run(`return document.querySelector('.reflection select').value`), 'continue');
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('graph zoom keeps the workflow editable, anchors the pointer, and leaves the toolbar at normal size', { timeout: 35_000 }, async () => {
  const f = fakes({ turns: [] }), folder = join(folderFor('zoom'), 'Study'), data = folderFor('data'), s = make(folder);
  s.change([{ do: 'add', id: 'review', set: step({ name: 'Review', needs: ['report'] }) },
    { do: 'change', id: 'report', set: { feedback: { review: 0 } } }]);
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: folder }));
  const w = await launch({ ...f.env, TRELLIS_DATA: data });
  const at = async () => w.run(`const box=s=>document.querySelector(s).getBoundingClientRect(),r=box('[data-node-id=report]');
    return { x:r.x+r.width/2,y:r.y+r.height/2,node:r.width,toolbar:box('.graph-zoom').width,level:document.querySelector('.zoom-level').innerText }`);
  const shortcut = (key: string) => w.run(`const e=document.querySelector('.zoom-level');e.focus();e.dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(key)},bubbles:true}))`);
  try {
    await w.project(); await w.settle();
    const start = await at();
    await w.click('Zoom out');
    assert.ok((await at()).node < start.node);
    await shortcut('0');
    assert.equal((await at()).level, '100%');
    await w.click('Zoom in'); await w.click('Zoom in'); await shortcut('+');
    const large = await at();
    assert.equal(large.level, '150%');
    assert.equal(large.toolbar, start.toolbar);
    assert.equal(large.node, start.node * 1.5);
    assert.ok(Math.abs(large.x - start.x) <= 2);
    await w.run(`document.querySelector('.wv').dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,ctrlKey:true,deltaY:-100,clientX:${large.x},clientY:${large.y}}))`);
    const wheel = await at();
    assert.ok(wheel.node > large.node);
    assert.ok(Math.hypot(wheel.x - large.x, wheel.y - large.y) < 2);
    await w.run(`document.querySelector('.map').scrollTop=75`);
    await w.drag('.map', -65, -45);
    const panned = await at();
    assert.ok(Math.abs(panned.x - wheel.x + 65) < 2);
    await w.settle();
    await w.click('Open Report'); await w.until(`document.querySelector('.sheet')`);
    await w.key('Escape'); await w.until(`document.querySelector('.zoom-level')`); await w.settle();
    const restored = await at();
    assert.equal(restored.level, panned.level);
    assert.ok(Math.hypot(restored.x - panned.x, restored.y - panned.y) < 2);
    await w.click('List'); await w.until(`document.querySelector('.step-list')`);
    await w.click('Weave'); await w.until(`document.querySelector('.zoom-level')`); await w.settle();
    assert.equal((await at()).level, panned.level);
    await w.click('Fit graph to view');
    assert.equal((await at()).level, '100%');
    assert.equal(JSON.parse(readFileSync(join(folder, '.trellis/project.json'), 'utf8')).places, undefined);
    await w.click('Zoom in'); await w.click('Zoom in');
    await w.clickThread('.return-link .link-hit', 0.3);
    await w.until(`document.querySelector('.connection-dialog[open]')`);
    assert.equal(await w.run(`return document.querySelector('.connection-dialog').getBoundingClientRect().width`), 400);
    await w.click('Cancel');
    const before = await at();
    await w.drag('[data-node-id=report]', -65, 45); await w.until(`!document.querySelector('.map.moving')`); await w.settle();
    const moved = await at();
    assert.ok(Math.hypot(moved.x - before.x + 65, moved.y - before.y - 45) < 2);
    await w.click('Reset zoom');
    assert.equal((await at()).node, start.node);
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('fit graph brings a long workflow into view without changing the project', { timeout: 25_000 }, async () => {
  const f = fakes({ turns: [] }), folder = join(folderFor('wide'), 'Study'), data = folderFor('data'), s = make(folder);
  s.change(Array.from({ length: 13 }, (_, i) => ({ do: 'add', id: 'n' + i, set: step({ name: 'Step ' + i, needs: [i ? 'n' + (i - 1) : 'report'] }) })));
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: folder }));
  const w = await launch({ ...f.env, TRELLIS_DATA: data });
  const overflow = `const m=document.querySelector('.map');return m.scrollWidth-m.clientWidth`;
  try {
    await w.project(); await w.settle();
    assert.ok(await w.run(overflow) > 0);
    await w.click('Fit graph to view');
    assert.equal(await w.run(overflow), 0);
    assert.ok(await w.run(`return [...document.querySelectorAll('.nd')].every(e=>{const r=e.getBoundingClientRect();return r.left>=0 && r.right<=innerWidth})`));
    await w.click('Reset zoom');
    assert.ok(await w.run(overflow) > 0);
    assert.equal(JSON.parse(readFileSync(join(folder, '.trellis/project.json'), 'utf8')).places, undefined);
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('one connected company can create a manual quick draft and inspect step usage', async () => {
  const f = fakes({ signedIn: false, turns: [] });
  const w = await launch({ ...f.env, TRELLIS_HOME: folderFor('quick') });
  try {
    await w.until(`document.querySelector('.load.halt')`);
    await w.click('Continue');
    await w.until(`document.querySelector('#question') && !document.querySelector('.load')`);
    assert.match(await w.text(), /One draft by Codex/);
    await w.type('#question', 'Make a draft.');
    await w.click('Send');
    await w.until(`document.querySelector('[data-node-id=draft].new')`);
    await w.click('Approve and start');
    await w.until(`document.querySelector('[data-node-id=draft].ask')`);
    await w.click('Review draft');
    await w.until(`document.querySelector('.ft')?.innerText.includes('Approve')`);
    await w.click('Approve');
    await w.until(`document.querySelector('[data-node-id=draft].on')`);
    await w.click('More for this project');
    await w.click('Activity log');
    await w.until(`document.querySelector('.sheet')?.innerText.includes('Step usage')`);
    const cells = await w.run("return [...document.querySelectorAll('.kind table tbody tr:first-child td')].map(c=>c.innerText)");
    assert.deepEqual([cells[0], cells[1], cells[3]], ['Codex Test 1', '1', '123']);
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('template preview explains the review level and lets the author edit an example before sending', async () => {
  const w = await launch({ ...fakes({ turns: [] }).env, TRELLIS_HOME: folderFor('preview') }, [1024, 740]);
  try {
    await w.until("document.querySelector('#question') && !document.querySelector('.load')");
    await w.click('Research Paper');
    await w.until("document.querySelector('.plan-preview summary')?.innerText.includes('14 steps · 3 using multiple models · 1 input from you')");
    await w.click('Standard');
    await w.click('14 steps');
    const list = () => w.run("return document.querySelector('.plan-preview dl dd').innerText");
    assert.match(await list(), /Research plan.*Code.*Experiment.*Results.*Final paper/);
    await pic(w, 'review-preview');
    await w.click('Grant Proposal');
    assert.match(await list(), /Requirements.*Budget justification.*Proposal.*Summary.*Submission checklist/);
    assert.doesNotMatch(await w.run("return document.querySelector('.review-level').innerText"), /local experiments/);
    await w.click('Rigorous');
    assert.match(await list(), /Work plan/);
    await w.click('Use example');
    assert.match(await w.run("return document.querySelector('#question').value"), /attendance/);
    await w.type('#question', 'My own idea.');
    await w.click('Basic');
    assert.equal(await w.run("return document.querySelector('#question').value"), 'My own idea.');
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});

test('the desktop picker retains readable files from a mixed selection', async () => {
  const home = folderFor('batch'), good = join(home, 'usable.md'), bad = join(home, 'oversize.md');
  writeFileSync(good, 'A valid selected file.'); writeFileSync(bad, 'a'.repeat(310000));
  const w = await launch({ ...fakes({ turns: [] }).env, TRELLIS_HOME: join(home, 'Trellis'), TRELLIS_PICK: [good, bad].join(':') });
  try {
    await w.until("document.querySelector('#question') && !document.querySelector('.load')");
    await w.click('Attach files');
    await w.until("document.querySelector('dialog.input-picker')?.innerText.includes('Ready · 1')");
    await w.click('Add ready files');
    await w.until("!document.querySelector('dialog.input-picker') && document.body.innerText.includes('usable')");
    assert.ok(!(await w.run("return document.body.innerText.includes('oversize.md')")));
    assert.deepEqual(w.problems, []);
  } finally { await w.close(); }
});
