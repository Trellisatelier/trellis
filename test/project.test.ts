import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Plain, Store, sha } from '../src/engine/project.ts';
import type { Result } from '../src/shared/types.ts';
import { claude, codex, make as project, step } from './make.ts';

const fresh = () => mkdtempSync(join(tmpdir(), 'trellis-'));
const make = (folder = join(fresh(), 'School'), files: string[] = []) => project(folder, files);
/** Pretends an agent wrote this and it was checked. */
function drafted(s: Store, text: string, results: Result[] = [], id = 'report') {
  const a = s.begin(id);
  writeFileSync(join(s.attemptDir(a), s.step(id).file), text);
  s.update(a, { state: 'ready', sha: sha(text), results });
  return a.sha!;
}
const bad: Result = { check: 'c', by: 'codex', pass: false, reason: 'no' };

test('a project is ordinary files, and only approved work is among them', () => {
  const csv = join(fresh(), 'data.csv'); writeFileSync(csv, 'school,change\nA,1.8\n');
  const s = make(undefined, [csv]);
  assert.deepEqual(readdirSync(s.folder, { recursive: true }).map(String).filter((f) => !f.startsWith('.') && !f.endsWith('.trellis-version')).sort(), ['data', 'data/data', 'data/data.csv', 'data/data/v1', 'data/data/v1/data.csv', 'steps', 'steps/Question', 'steps/Question.md', 'steps/Question/v1', 'steps/Question/v1/Question.md'].sort());
  assert.equal(s.state('report'), 'waiting');
  const id = drafted(s, 'It rose.');
  assert.equal(s.state('report'), 'needs-you');
  assert.ok(!existsSync(join(s.folder, 'steps/Report.md')), 'a draft is not in the folder');
  s.approve('report', id);
  assert.equal(readFileSync(join(s.folder, 'steps/Report.md'), 'utf8'), 'It rose.');
  assert.equal(s.state('report'), 'accepted');
  assert.deepEqual(Store.open(s.folder).view().states, { question: 'accepted', data: 'accepted', report: 'accepted' });
});

test('files already in the folder are never replaced', () => {
  const folder = fresh(); mkdirSync(join(folder, 'steps')); writeFileSync(join(folder, 'steps/Question.md'), 'mine'); writeFileSync(join(folder, 'steps/Report.md'), 'mine too'); writeFileSync(join(folder, 'steps/notes.txt'), 'n');
  const s = make(folder, [join(folder, 'steps/notes.txt')]);
  assert.equal(readFileSync(join(folder, 'steps/Question.md'), 'utf8'), 'mine');
  s.approve('report', drafted(s, 'new'));
  assert.equal(readFileSync(join(folder, 'steps/Report.md'), 'utf8'), 'mine too');
  assert.equal(readFileSync(join(folder, 'steps/Report-2.md'), 'utf8'), 'new');
  assert.ok(!existsSync(join(folder, 'steps/notes-2.txt')), 'a file already there is used in place');
  assert.throws(() => make(folder), Plain);
});

test('you can change your question here, and what was made from it is out of date', () => {
  const s = make(); s.approve('report', drafted(s, 'one')); const old = s.read('question');
  assert.throws(() => s.rewrite('question', '  '), /Write something/); assert.throws(() => s.rewrite('question', `${old}\n`), /not been changed/); assert.throws(() => s.rewrite('report', 'x'), Plain); assert.equal(s.versions('question').length, 1);
  s.rewrite('question', ' A better question? '); assert.equal(readFileSync(join(s.folder, 'steps/Question.md'), 'utf8'), 'A better question?\n');
  assert.equal(s.state('report'), 'out-of-date'); assert.equal(s.read('question', 1), old); assert.deepEqual(s.outside(), {}); assert.equal(Store.open(s.folder).current('question')!.n, 2);
  s.restore('question', 1); assert.equal(s.read('question'), old);
  writeFileSync(join(s.folder, 'steps/Question.md'), 'Mine, from outside.'); assert.throws(() => s.rewrite('question', 'Again?'), /outside Trellis/);
});

test('a changed input makes later work out of date, and restoring keeps every version', () => {
  const s = make(); s.approve('report', drafted(s, 'one'));
  writeFileSync(join(s.folder, 'steps/Question.md'), 'A different question?');
  assert.deepEqual(s.outside(), { question: 'edited' });
  assert.throws(() => s.begin('report'), /outside Trellis/);
  assert.equal(s.state('report'), 'accepted', 'nothing changes until the person decides');
  s.useMine('question');
  assert.equal(s.state('report'), 'out-of-date');
  s.approve('report', drafted(s, 'two'));
  assert.equal(s.state('report'), 'accepted');
  s.restore('report', 1);
  assert.equal(readFileSync(join(s.folder, 'steps/Report.md'), 'utf8'), 'one');
  assert.equal(s.state('report'), 'out-of-date', 'version 1 answered the old question');
  assert.deepEqual(s.versions('report').map((v) => v.n), [1, 2, 3]);
  assert.equal(s.read('report', 2), 'two');
});

test('keeping our version saves the edited one first', () => {
  const s = make(); s.approve('report', drafted(s, 'ours'));
  writeFileSync(join(s.folder, 'steps/Report.md'), 'theirs'); s.putBack('report');
  assert.equal(readFileSync(join(s.folder, 'steps/Report.md'), 'utf8'), 'ours');
  const dir = join(s.folder, '.trellis/versions/report'), kept = readdirSync(dir).find((f) => f.startsWith('set-aside'));
  assert.equal(readFileSync(join(dir, kept!), 'utf8'), 'theirs');
  rmSync(join(s.folder, 'steps/Report.md')); assert.deepEqual(s.outside(), { report: 'missing' }); s.putBack('report'); assert.deepEqual(s.outside(), {});
});

test('approval covers exactly the draft that was checked', () => {
  const s = make(), id = drafted(s, 'checked');
  assert.throws(() => s.approve('report', sha('something else')), /not the draft/);
  writeFileSync(join(s.attemptDir(s.project.attempts.report!), 'Report.md'), 'swapped');
  assert.throws(() => s.approve('report', id), /changed after it was checked/);
  assert.equal(s.versions('report').length, 0);
});

test('a failed check needs a reason, and the reason stays', () => {
  const s = make(), id = drafted(s, 'weak', [bad]);
  assert.throws(() => s.approve('report', id), /Say why/);
  assert.throws(() => s.approve('report', id, '  '), /Say why/);
  s.approve('report', id, 'Good enough for a first look');
  assert.equal(s.current('report')?.override, 'Good enough for a first look');
});

test('an edited result is not replaced by approving a new draft', () => {
  const s = make(); s.approve('report', drafted(s, 'one')); const id = drafted(s, 'two');
  writeFileSync(join(s.folder, 'steps/Report.md'), 'my edit');
  assert.throws(() => s.approve('report', id), /edited outside/);
  assert.equal(readFileSync(join(s.folder, 'steps/Report.md'), 'utf8'), 'my edit');
});

test('closing while an agent works leaves the step stopped', () => {
  const s = make(); s.begin('report'); assert.throws(() => s.begin('report'), /running/);
  const again = Store.open(s.folder);
  assert.equal(again.state('report'), 'stopped'); assert.match(again.project.attempts.report!.note, /closed/);
  again.begin('report');
});

test('a stopped rerun uses the approval only while the inputs, feedback and instructions match', () => {
  const s = make();
  s.change([{ do: 'add', id: 'review', set: step({ name: 'Review', needs: ['report'] }) },
    { do: 'add', id: 'final', set: step({ name: 'Final', needs: ['review'] }) }]);
  const ids = ['report', 'review', 'final'];
  for (const id of ids) s.approve(id, drafted(s, id, [], id));
  const versions = structuredClone(s.project.versions);
  const change = (set: Partial<ReturnType<typeof step>>) => s.change([{ do: 'change', id: 'report', set }]);
  change({ feedback: { review: 1 } });
  const a = s.begin('report');
  s.update(a, { state: 'stopped', note: 'You stopped this.' });
  const states = () => ids.map((id) => s.state(id));
  const stale = ['stopped', 'out-of-date', 'out-of-date'];
  assert.deepEqual(states(), stale);
  change({ feedback: {} });
  assert.deepEqual(states(), ['accepted', 'accepted', 'accepted']);
  assert.deepEqual(s.project.versions, versions);
  assert.equal(Store.open(s.folder).ready('final')?.n, 1);
  const goal = s.step('report').goal;
  change({ goal: 'Use a different method.' });
  assert.deepEqual(states(), stale);
  change({ goal });
  s.rewrite('question', 'A new question');
  assert.deepEqual(states(), stale);
  assert.equal(s.ready('final'), undefined);
});

test('stopping between saving and copying repairs itself', () => {
  const s = make(); s.approve('report', drafted(s, 'one')); s.approve('report', drafted(s, 'two'));
  writeFileSync(join(s.folder, 'steps/Report.md'), 'one'); // as if the last copy never happened
  assert.deepEqual(s.outside(), {}); assert.equal(readFileSync(join(s.folder, 'steps/Report.md'), 'utf8'), 'two');
});

test('a moved folder is reported, and never made again', () => {
  const s = make(), to = `${s.folder} moved`; renameSync(s.folder, to);
  assert.throws(() => s.begin('report'), Plain); assert.ok(!existsSync(s.folder));
  assert.throws(() => Store.open(s.folder), /moved/); assert.equal(Store.open(to).state('question'), 'accepted');
});

test('a damaged or hostile record is refused', () => {
  const s = make(), rec = join(s.folder, '.trellis/project.json'), good = readFileSync(rec, 'utf8');
  for (const hurt of ['{', '{}', good.replace('"Report.md"', '"../../evil.md"'), good.replace('"file": "Question.md"', '"file": ".zshrc"'), good.replace('"needs": []', '"needs": ["report"]'), good.replace('"id": "report"', '"id": "../x"')]) {
    assert.notEqual(hurt, good); writeFileSync(rec, hurt); assert.throws(() => Store.open(s.folder), /damaged/);
  }
  writeFileSync(rec, good); writeFileSync(join(s.folder, '.trellis/versions/question/1.md'), 'changed history'); assert.throws(() => Store.open(s.folder), /missing or was changed/);
});

test('only readable text can be added, and nothing is written when a file is refused', () => {
  const dir = fresh(), png = join(dir, 'a.zip'); writeFileSync(png, Buffer.from([0x89, 0x50, 0xff, 0xfe]));
  const folder = join(dir, 'P'); assert.throws(() => make(folder, [png]), /cannot be read/); assert.ok(!existsSync(folder));
  mkdirSync(join(dir, 'sub')); assert.throws(() => make(folder, [join(dir, 'sub')]), /not a file/);
});

test('the checker is never from the same company as the worker', () => {
  assert.throws(() => project(fresh(), [], { checker: claude }), /different company/); assert.throws(() => project(fresh(), [], { worker: codex }), /different company/);
});

/** Question -> Sources -> Method -> Report, and Report also opens Question. */
function chain() {
  const s = make(); s.change([
    { do: 'add', id: 'a', set: step({ name: 'Sources' }) }, { do: 'add', id: 'b', set: step({ name: 'Method', needs: ['a'] }) },
    { do: 'change', id: 'report', set: { needs: ['question', 'b'] } }]);
  return s;
}
const finish = (s: Store, ...ids: string[]) => { for (const id of ids) s.approve(id, drafted(s, `${id} ${Math.random()}`, [], id)); };

test('new steps join the plan in an order that works, whatever order they were given in', () => {
  const s = chain(); assert.deepEqual(s.project.steps.map((x) => x.id), ['question', 'sources', 'method', 'report']);
  assert.deepEqual(s.step('report').needs, ['question', 'method']); assert.equal(s.step('sources').file, 'Sources.md');
  assert.deepEqual(Store.open(s.folder).project.steps, s.project.steps);
});

test('a plan that cannot work changes nothing', () => {
  const s = chain(), before = JSON.stringify(s.project);
  for (const [changes, why] of [
    [[{ do: 'change', id: 'sources', set: { needs: ['report'] } }], /circle/],
    [[{ do: 'add', id: 'x', set: step({ name: 'method' }) }], /already an item called method/],
    [[{ do: 'add', id: 'x', set: step({ name: 'X', needs: ['nothing'] }) }], /not in the project/],
    [[{ do: 'add', id: 'x', set: step({ name: 'X', needs: [] }) }], /what X can open/],
    [[{ do: 'add', id: 'x', set: step({ name: 'X', auto: true, checks: [' '] }) }], /has to wait for your approval/],
    [[{ do: 'change', id: 'question', set: { goal: 'x' } }], /You provide Question/],
    [[{ do: 'add', id: 'x', set: step({ name: 'Fine' }) }, { do: 'remove', id: 'gone' }], /no step called gone/],
  ] as const) { assert.throws(() => s.change(changes as never), why); assert.equal(JSON.stringify(s.project), before); }
});

test('removing a step passes on what it used, and putting it back brings its versions', () => {
  const s = chain(); finish(s, 'sources', 'method', 'report'); s.change([{ do: 'remove', id: 'method' }]);
  assert.deepEqual(s.step('report').needs, ['question', 'sources']); assert.equal(s.state('report'), 'out-of-date'); assert.equal(s.state('sources'), 'accepted');
  assert.ok(existsSync(join(s.folder, 'steps/Method.md')), 'its file stays');
  s.change([{ do: 'add', id: 'm', set: step({ name: 'Method' }) }]); assert.deepEqual([s.project.steps.at(-1)!.id, s.project.steps.at(-1)!.file], ['method-2', 'Method-2.md'], 'a new step never takes over old versions');
  assert.throws(() => s.returnStep('method'), /already an item called Method/); s.change([{ do: 'remove', id: 'method-2' }]);
  const again = Store.open(s.folder); again.returnStep('method'); assert.equal(again.versions('method').length, 1); assert.equal(again.state('method'), 'accepted');
  const one = make(); assert.throws(() => one.change([{ do: 'remove', id: 'question' }]), /nothing left to open/);
});

test('only what is built on a change is out of date', () => {
  const s = chain(); finish(s, 'sources', 'method', 'report');
  s.change([{ do: 'change', id: 'sources', set: { name: 'Reading', minutes: 60, auto: true } }]); assert.equal(s.state('report'), 'accepted', 'a name, a limit or an approval rule redoes nothing');
  s.change([{ do: 'change', id: 'method', set: { goal: 'Something else.' } }]); assert.deepEqual(['sources', 'method', 'report'].map((x) => s.state(x)), ['accepted', 'out-of-date', 'out-of-date']);
});

test('a running step cannot be changed under the agent', () => {
  const s = chain(); s.begin('sources');
  assert.throws(() => s.change([{ do: 'change', id: 'sources', set: { goal: 'x' } }]), /Stop it before/); assert.throws(() => s.change([{ do: 'remove', id: 'sources' }]), /Stop it before/);
  s.change([{ do: 'change', id: 'report', set: { goal: 'x' } }]);
});

test('a proposal is real only after your click, and only for the plan it was made for', () => {
  const s = chain(), plan = (name: string) => s.tell({ who: 'coordinator', text: 'How about this?', plan: { state: 'open', changes: [{ do: 'add', id: 'x', set: step({ name }) }] } });
  const one = plan('One'); assert.equal(s.project.steps.length, 4); const two = plan('Two'); assert.throws(() => s.decide(one.id, true), /has changed since/);
  s.decide(two.id, true); assert.equal(s.project.steps.length, 5); assert.equal(two.plan!.state, 'approved'); assert.throws(() => s.decide(two.id, true), /has changed since/);
  const three = plan('Three'); s.change([{ do: 'remove', id: 'two' }]); assert.throws(() => s.decide(three.id, true), /has changed since/);
  const four = plan('Four'); s.decide(four.id, false); assert.equal(s.project.steps.length, 4); assert.equal(Store.open(s.folder).project.chat.at(-1)!.plan!.state, 'declined');
});

test('names of files have no spaces, and names of steps keep theirs', () => {
  const at = fresh(), s = make(undefined, ['My data.csv', 'My  data.csv', 'Call for ideas.pdf.md', 'tool.py'].map((f, i) => { mkdirSync(join(at, String(i))); writeFileSync(join(at, String(i), f), 'x'); return join(at, String(i), f); }));
  s.change([{ do: 'add', id: 'x', set: step({ name: 'Research plan' }) }]); assert.deepEqual(s.project.steps.slice(1).map((x) => [x.name, s.at(x).slice(s.folder.length + 1)]), [['My data', 'data/My-data.csv'], ['My data 2', 'data/My-data-2.csv'], ['Call for ideas.pdf', 'steps/Call-for-ideas.pdf.md'], ['tool', 'code/tool.py'], ['Report', 'steps/Report.md'], ['Research plan', 'steps/Research-plan.md']]);
});

test('a project from before there were folders stays as it is, until its files are put into folders', () => {
  const s = make(), at = s.folder, rec = join(at, '.trellis/project.json'); s.step('report').runs = true;
  (s as unknown as { add: (...a: unknown[]) => void }).add(s.step('report'), { data: Buffer.from('# R'), files: { 'results.json': Buffer.from('{}'), 'second program.py': Buffer.from('1'), 'change.png': Buffer.from('p') } }, { by: 'claude', model: 'M', from: { question: 1 }, results: [] }, 'x'); s.save();
  // as an earlier Trellis left it
  const p = JSON.parse(readFileSync(rec, 'utf8')); delete p.grouped; p.steps[1].file = 'My report.md'; writeFileSync(rec, JSON.stringify(p)); for (const d of ['steps', 'code', 'results']) rmSync(join(at, d), { recursive: true });
  writeFileSync(join(at, 'Question.md'), readFileSync(join(at, '.trellis/versions/question/1.md'))); writeFileSync(join(at, 'My report.md'), '# R'); mkdirSync(join(at, 'My report files')); for (const [f, x] of [['results.json', '{}'], ['second program.py', '1'], ['change.png', 'p']] as const) writeFileSync(join(at, 'My report files', f), x); writeFileSync(join(at, 'other.txt'), 'mine');
  const flat = readdirSync(at).sort(), old = Store.open(at); assert.deepEqual([old.outside(), old.others(), readdirSync(at).sort()], [{}, ['other.txt'], flat], 'opening moves nothing');
  mkdirSync(join(at, 'steps')); writeFileSync(join(at, 'steps/Question.md'), 'mine'); assert.throws(() => old.group(), /already a file steps\/Question\.md/); assert.deepEqual([old.outside(), old.project.grouped], [{}, undefined]); rmSync(join(at, 'steps'), { recursive: true });
  writeFileSync(join(at, 'My report.md'), 'edited'); assert.throws(() => old.group(), /edited outside/); writeFileSync(join(at, 'My report.md'), '# R');
  old.group(); for (const x of [old, Store.open(at)]) assert.deepEqual([x.outside(), x.others(), Object.keys(x.made('report', 1)).sort()], [{}, ['other.txt'], ['change.png', 'results.json', 'second-program.py']]);
  assert.deepEqual(readdirSync(at, { recursive: true }).map(String).filter((f) => !f.startsWith('.') && !/\/v\d+\//.test(f) && /\./.test(f)).sort(), ['code/My-report/second-program.py', 'other.txt', 'results/My-report/change.png', 'results/My-report/results.json', 'steps/My report.md', 'steps/Question.md']);
});

test('files can be added later, and a project from the first version still opens', () => {
  const s = make(), csv = join(fresh(), 'Report.csv'); writeFileSync(csv, 'a,b'); s.addFiles([csv, csv]);
  assert.deepEqual(s.project.steps.slice(2).map((x) => [x.id, x.name, x.file]), [['report-csv', 'Report.csv', 'Report.csv'], ['report-2', 'Report 2', 'Report-2.csv']]); assert.equal(s.state('report'), 'waiting');
  const rec = join(s.folder, '.trellis/project.json'), p = JSON.parse(readFileSync(rec, 'utf8')); delete p.chat; delete p.removed; delete p.coordinator; writeFileSync(rec, JSON.stringify(p)); assert.deepEqual(Store.open(s.folder).project.chat, []);
});

test('a new version is announced only when its file is in the folder', () => {
  const s = make(), id = drafted(s, 'It rose.'), seen: (string | undefined)[] = []; s.onChange = () => { seen.push(s.current('report') && s.outside().report); };
  s.approve('report', id); assert.deepEqual(new Set(seen), new Set([undefined])); assert.ok(seen.length);
});

test('where the steps stand is only the picture: it is kept, makes nothing out of date, and never keeps a project from opening', () => {
  const s = make(), at = { question: { x: 0.9, y: 0.1 }, report: { x: 0.1, y: 1 } }; s.approve('report', drafted(s, 'It rose.'), ''); s.arrange({ h: 300, at: { ...at, gone: { x: 0, y: 0 } } });
  assert.deepEqual(Store.open(s.folder).project.places, { h: 300, at }); assert.equal(s.state('report'), 'accepted'); assert.throws(() => s.arrange({ h: 300, at: { report: { x: 2, y: 0 } } }));
  const file = join(s.folder, '.trellis/project.json'), p = JSON.parse(readFileSync(file, 'utf8')); writeFileSync(file, JSON.stringify({ ...p, places: { question: { col: 0, lane: 0.5 } } })); assert.equal(Store.open(s.folder).project.places, undefined);
  assert.throws(() => s.arrange(null), /record changed on disk/);
  const reopened = Store.open(s.folder);
  reopened.arrange(null); assert.equal(reopened.project.places, undefined);
});

test('whatever is on the map can get another name, and nothing has to be done again', () => {
  const s = make(); s.approve('report', drafted(s, 'It rose.'), ''); s.change([{ do: 'change', id: 'question', set: { name: '  Our   question ' } }]);
  assert.deepEqual([s.step('question').name, s.step('question').file, s.state('report')], ['Our question', 'Question.md', 'accepted']); assert.throws(() => s.change([{ do: 'change', id: 'question', set: { name: ' ' } }]), /Give the step a name/); assert.throws(() => s.change([{ do: 'change', id: 'question', set: { name: 'report' } }]), /already an item called/);
});

test('preview positions belong to the open plan and follow a renamed step on approval', () => {
  const s = make(), original = { h: 300, at: { question: { x: 0.2, y: 0.3 } } };
  s.arrange(original);
  const propose = () => s.tell({ who: 'coordinator', text: 'Add an outline', plan: { state: 'open', changes: [{ do: 'add', id: 'x', set: step({ name: 'Outline' }) }] } });
  const first = propose(), point = { x: 0.7, y: 0.9 }, moved = { h: 400, at: { outline: point } };
  s.arrange(moved, first.id);
  assert.deepEqual(s.project.places, original);
  assert.equal(s.project.steps.length, 2);
  s.decide(first.id, false);
  assert.deepEqual(s.project.places, original);
  assert.equal(first.plan?.places, undefined);
  const second = propose();
  s.arrange(moved, second.id);
  const third = propose();
  assert.throws(() => s.arrange(moved, second.id), /changed/);
  assert.equal(second.plan?.places, undefined);
  s.arrange(moved, third.id);
  s.amend(third.id, [{ do: 'change', id: 'outline', set: { name: 'Structure' } }]);
  const reopened = Store.open(s.folder);
  assert.deepEqual(reopened.project.chat.at(-1)?.plan?.places?.at.structure, point);
  reopened.decide(third.id, true);
  assert.deepEqual(Store.open(s.folder).project.places, { h: 400, at: { structure: point } });
  const reset = reopened.tell({ who: 'coordinator', text: 'Rename', plan: { state: 'open', changes: [{ do: 'change', id: 'report', set: { name: 'Paper' } }] } });
  reopened.arrange(null, reset.id);
  assert.ok(reopened.project.places);
  reopened.decide(reset.id, true);
  assert.equal(reopened.project.places, undefined);
});

test('preview positions follow the final id when a removed step reserved the name', () => {
  const s = make();
  s.change([{ do: 'remove', id: 'report' }]);
  const plan = s.tell({ who: 'coordinator', text: 'New report', plan: { state: 'open', changes: [{ do: 'add', id: 'a', set: step() }] } });
  const point = { x: 0.35, y: 0.4 };
  s.arrange({ h: 200, at: { report: point } }, plan.id);
  s.decide(plan.id, true);
  assert.equal(s.project.steps.at(-1)?.id, 'report-2');
  assert.deepEqual(s.project.places?.at, { 'report-2': point });
});

test('feedback snapshots advance explicitly, survive reopening, and keep the first pass runnable', () => {
  let s = make();
  s.change([{ do: 'add', id: 'a', set: step({ name: 'Review', needs: ['report'] }) }]);
  const pin = (n: number) => s.change([{ do: 'change', id: 'report', set: { feedback: { review: n } } }]);
  const approve = (id: string, text: string) => s.approve(id, drafted(s, text, [], id));
  assert.throws(() => pin(1), /saved version/);
  assert.throws(() => s.change([{ do: 'change', id: 'report', set: { needs: ['question', 'review'] } }]), /circle/);
  pin(0);
  approve('report', 'First report');
  assert.deepEqual(s.current('report')!.from, { question: 1 });
  approve('review', 'Check attendance.');
  assert.equal(s.state('report'), 'accepted');
  pin(1);
  assert.equal(s.state('report'), 'out-of-date');
  assert.equal(s.state('review'), 'out-of-date');
  const draft = drafted(s, 'Second report');
  const a = s.project.attempts.report!;
  assert.match(s.told(a).goal!, /Review.md \(version 1\)/);
  assert.equal(readFileSync(join(s.attemptDir(a), 'Review.md'), 'utf8'), 'Check attendance.');
  s.approve('report', draft);
  approve('review', 'Check the time period.');
  s = Store.open(s.folder);
  assert.equal(s.state('report'), 'accepted');
  assert.equal(s.state('review'), 'accepted');
  assert.deepEqual(s.current('report')!.feedback, ['review']);
  assert.equal(s.current('report')!.from.review, 1);
  assert.deepEqual(s.inputs(s.step('report')), { question: 1, review: 1 });
  pin(2);
  approve('report', 'Third report');
  assert.equal(s.current('report')!.from.review, 2);
  assert.equal(s.versions('report')[1]!.from.review, 1);
  assert.equal(s.read('review', 1), 'Check attendance.');
  assert.equal(s.state('review'), 'out-of-date');
  s.change([{ do: 'remove', id: 'review' }]);
  assert.equal(s.step('report').feedback, undefined);
  assert.equal(Store.open(s.folder).current('report')!.from.review, 2);
});

test('feedback rejects self, duplicate, missing and invalid versions without changing the plan', () => {
  const s = make(), before = structuredClone(s.project.steps);
  for (const [id, n] of Object.entries({ report: 0, question: 1, unknown: 0 })) {
    const feedback = { [id]: n };
    assert.throws(() => s.change([{ do: 'change', id: 'report', set: { feedback } }]), /another source/);
  }
  assert.deepEqual(s.project.steps, before);
  s.change([{ do: 'add', id: 'a', set: step({ name: 'Review', needs: ['report'] }) }]);
  for (const review of [-1, 0.2, 2]) assert.throws(() => s.change([{ do: 'change', id: 'report', set: { feedback: { review } } }]), /saved version/);
  s.begin('report');
  assert.throws(() => s.change([{ do: 'change', id: 'report', set: { feedback: { review: 0 } } }]), /running/);
});

test('feedback drawn on a proposal follows new ids through rename and approval', () => {
  const s = make();
  const m = s.tell({ who: 'coordinator', text: 'Review it', plan: { state: 'open', changes: [
    { do: 'add', id: 'a', set: step({ name: 'Explore', needs: ['report'] }) },
    { do: 'add', id: 'b', set: step({ name: 'Review', needs: ['a'] }) },
  ] } });
  s.amend(m.id, [{ do: 'change', id: 'explore', set: { feedback: { review: 0 } } }]);
  s.amend(m.id, [{ do: 'change', id: 'review', set: { name: 'Assess' } }]);
  assert.equal(s.project.steps.length, 2);
  s.decide(m.id, true);
  assert.deepEqual(s.step('explore').feedback, { assess: 0 });
  assert.deepEqual(s.step('assess').needs, ['explore']);
});

test('a stale project cannot overwrite a newer decision or its version files', () => {
  const current = make(), stale = Store.open(current.folder);
  const old = drafted(stale, 'Old report.');
  const latest = Store.open(current.folder);
  latest.discard('report', 'Replace the report.');
  latest.approve('report', drafted(latest, 'Updated report.'));
  assert.throws(() => stale.approve('report', old), /record changed on disk/);
  assert.equal(Store.open(current.folder).read('report'), 'Updated report.');
});

test('approval revalidates an input even when an earlier evidence scan succeeded', () => {
  const s = make(), key = drafted(s, 'A new draft.');
  s.view();
  const path = s.versionPath(s.step('question'), 1), original = readFileSync(path);
  writeFileSync(path, 'Changed after the check.');
  assert.throws(() => s.approve('report', key), /changed after it was checked/);
  assert.equal(s.current('report'), undefined);
  writeFileSync(path, original);
  s.approve('report', key);
  assert.equal(s.read('report'), 'A new draft.');
});

test('a failed evidence scan is visible and retryable, and automatic approval waits', () => {
  const s = make();
  s.change([{ do: 'change', id: 'report', set: { auto: true } }]);
  drafted(s, 'Check 154 nodes.', [{ check: 'Clear', by: 'codex', pass: true, reason: 'Fine.' }]);
  const file = s.versionPath(s.step('question'), 1);
  const bytes = readFileSync(file);
  writeFileSync(file, 'Wrong source.');
  assert.equal(s.view().draftFlags?.report?.unavailable, true);
  assert.equal(s.acceptIfPassed('report'), false);
  writeFileSync(file, bytes);
  assert.equal(s.view().draftFlags?.report?.numbers, 1);
});

test('version folders isolate edits, reject stale comparisons and save older edits as a new version', () => {
  const s = make();
  s.approve('report', drafted(s, 'First.'));
  s.approve('report', drafted(s, 'Second.'));
  const root = join(s.folder, 'steps/Report'), one = join(root, 'v1/Report.md');
  assert.equal(s.versionFolder('report', 1), join(root, 'v1'));
  assert.deepEqual(s.others(), []);
  writeFileSync(one, 'Revised.');
  assert.deepEqual(s.view().folderEdits, { report: [1] });
  assert.deepEqual(s.outside(), {});
  const prior = s.folders.review(s, 'report', 1).review;
  assert.equal(prior.files[0]!.before, 'First.');
  assert.equal(prior.files[0]!.after, 'Revised.');
  writeFileSync(one, 'Final.');
  assert.throws(() => s.saveFolderEdits('report', 1, prior.token), /changed again/);
  assert.throws(() => s.restoreFolder('report', 1, prior.token), /changed again/);
  const reopened = Store.open(s.folder);
  assert.equal(readFileSync(one, 'utf8'), 'Final.');
  const r = reopened.folders.review(reopened, 'report', 1);
  reopened.saveFolderEdits('report', 1, r.review.token);
  assert.deepEqual([1, 2, 3].map((i) => reopened.read('report', i)), ['First.', 'Second.', 'Final.']);
  assert.equal(readFileSync(one, 'utf8'), 'First.');
  assert.equal(readFileSync(join(root, 'v3/Report.md'), 'utf8'), 'Final.');
  assert.equal(readFileSync(join(s.folder, 'steps/Report.md'), 'utf8'), 'Final.');
  assert.deepEqual(reopened.current('report')!.results, []);
  assert.equal(reopened.view().folderEdits, undefined);
  assert.equal(readFileSync(join(root, readdirSync(root).find((f) => f.startsWith('v1-edits-'))!, 'Report.md'), 'utf8'), 'Final.');
  rmSync(one);
  const missing = reopened.folders.review(reopened, 'report', 1).review;
  assert.ok(missing.reason && missing.files[0]!.missing);
  reopened.restoreFolder('report', 1, missing.token);
  assert.equal(readFileSync(one, 'utf8'), 'First.');
  assert.equal(reopened.current('report')!.n, 3);
});

test('unrelated version folders, including symlinks, cannot be overwritten or imported', () => {
  const s = make(), path = join(s.folder, 'steps/Report/v1');
  mkdirSync(path, { recursive: true });
  writeFileSync(join(path, 'Report.md'), 'Other.');
  s.approve('report', drafted(s, 'Checked.'));
  const own = s.versionFolder('report', 1);
  assert.notEqual(path, own);
  assert.equal(readFileSync(join(path, 'Report.md'), 'utf8'), 'Other.');
  const source = join(own, 'Report.md');
  rmSync(source);
  symlinkSync(join(path, 'Report.md'), source);
  assert.ok(s.folders.review(s, 'report', 1).review.reason);
  assert.equal(s.read('report'), 'Checked.');
});
