import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Agents } from '../src/agents/agent.ts';
import { budgetReport } from '../src/engine/budget.ts';
import { checkNumbers, entries } from '../src/engine/checks.ts';
import { evidence, flagCounts } from '../src/engine/evidence.ts';
import { exportStepZip } from '../src/engine/export.ts';
import { sectionRange, seePages } from '../src/engine/files.ts';
import { checkReferences } from '../src/engine/latex.ts';
import { sha, Store } from '../src/engine/project.ts';
import { referenceGaps } from '../src/engine/readiness.ts';
import { Runner } from '../src/engine/run.ts';
import { readChoice, writeChoice } from '../src/shared/choice.ts';
import { possibleReturns, revisionPoints } from '../src/shared/diff.ts';
import { approvalSummary, draftVerdict, PARTS_THERE, QUOTES } from '../src/shared/plan.ts';
import { accessSummary, compose, hasTitle, parse, sourceKind } from '../src/shared/sources.ts';
import type { Choice } from '../src/shared/types.ts';
import { collectFlags } from '../src/ui/review.ts';
import { claude, codex, make, step } from './make.ts';

const fresh = () => join(mkdtempSync(join(tmpdir(), 'trellis-mri-')), 'P');
const third: Choice = { ...claude, provider: 'gemini', model: 'another', name: 'Third' };
function ready(store: Store, id: string, text: string) {
  const a = store.begin(id);
  writeFileSync(join(store.attemptDir(a), store.step(id).file), text);
  store.update(a, { state: 'ready', sha: sha(text) });
  return sha(text);
}

test('flags identify their option before the decision and remain distinct after approval', () => {
  const s = make(fresh(), [], { format: 'pick' });
  const text = writeChoice({ question: 'Choose?', finding: '', options: ['North', 'South'].map((name) =>
    ({ name, what: 'It uses 450 nodes.', good: 'Benefit', risk: 'Risk' })), views: [] });
  const digest = ready(s, 'report', text);
  for (const version of ['draft', 1] as const) {
    if (version === 1) s.approve('report', digest, '', ['B']);
    const ev = evidence(s, 'report', version)!;
    assert.equal(ev.chosen, version === 1 ? 'B' : undefined);
    assert.equal(flagCounts(ev).total, 2);
    assert.deepEqual(collectFlags(ev).items.map((item) => ev.blocks[item.block]?.option), ['A', 'B']);
  }
});

test('context, imported cells, estimates and percentage arithmetic have independent provenance', () => {
  const notes = 'Acquisition accounts for 100%. Total130 Nodes';
  const s = make(fresh(), [], {}, notes);
  ready(s, 'report', 'Plan shares: 20% + 30% + 50% = 100%.\n\nCluster has 130 nodes. It has 130 racks.\n\nPlanning covers 100%.\n\nEstimated capacity is 130 nodes.\n\n100% − 70% = 30%.');
  const marks = evidence(s, 'report', 'draft')!.blocks.flatMap((b) => b.marks);
  assert.ok(marks.some((m) => m.kind === 'computed' && m.words === '100' && m.says.includes('20% + 30% + 50% = 100%')));
  assert.ok(marks.some((m) => m.kind === 'computed' && m.words === '100' && m.says.includes('100% - 70%')));
  assert.deepEqual(marks.filter((m) => m.words === '130').map((m) => m.kind), ['sourced', 'unverified', 'unverified']);
  assert.ok(marks.some((m) => m.words === '100' && m.kind === 'unverified'));
  assert.ok(!marks.some((m) => m.words === '100' && m.kind === 'sourced'));
  assert.equal(checkNumbers('130 nodes', [{ file: 'facts', text: notes }]).pass, true);
  assert.equal(checkNumbers('130 racks', [{ file: 'facts', text: notes }]).pass, false);
});

test('approval names program checks and the judgments still owed', () => {
  const s = make(fresh(), [], { checker: null, checks: ['Eligibility', 'Funding rules'] });
  const summary = approvalSummary(s.step('report'), [QUOTES, PARTS_THERE].map((check) => ({ check, by: 'program', pass: true, reason: 'ok' })));
  assert.match(summary, /quotations.*required sections.*Eligibility.*Funding rules/);
});

test('one verdict counts everything that is open once', () => {
  const s = make(fresh(), [], { checker: null, checks: [] }).step('report'), ok = { check: QUOTES, by: 'program' as const, pass: true, reason: 'ok' }, half = { ...ok, check: 'Numbers', seen: { compared: 1, of: 2 } }, flags = { sentences: 0, numbers: 2, quotes: 0, total: 2 };
  assert.deepEqual(draftVerdict(s, { results: [ok, ok] }), { open: 0, says: 'All 2 checks passed.' });
  assert.deepEqual(draftVerdict(s, { results: [ok, half] }), { open: 1, says: '1 thing to check before you approve.' });
  assert.equal(draftVerdict(s, { results: [ok, half] }, flags).open, 2, 'the flags already point at what could not be compared');
  assert.deepEqual(draftVerdict(s, { results: [{ ...ok, pass: false }], unsupported: ['A.'] }, undefined, ['No quote.']), { open: 3, says: '3 things to check before you approve.' });
  assert.equal(draftVerdict(s, { results: [ok] }, { ...flags, total: 0, unavailable: true }).open, 1);
});

test('source defaults, saved selection and citation inputs stay aligned', () => {
  const s = make(fresh(), [], { format: 'src' });
  const text = '# Sources\n\n## a\n- Title: https://unknown.example\n- Kind: page\n\n## b\n- Title: Scientific Data\n- Kind: page\n- Page: https://www.nature.com/sdata/\n> text\n\n## c\n- Title: Study\n- Free copies: https://example.org/paper';
  const list = parse(text).list;
  assert.deepEqual(list.map(hasTitle), [false, true, true]);
  assert.equal(sourceKind(list[1]!), 'Publisher page');
  assert.match(accessSummary(list[2]!, false), /No abstract · Copy link only/);
  s.approve('report', ready(s, 'report', text), '', ['b']);
  const reopened = Store.open(s.folder);
  const kept = entries([{ file: 'Sources.md', text: reopened.read('report'), list: true }]);
  assert.deepEqual(kept.map((e) => e.entry?.key), ['b']);
  s.approve('report', ready(s, 'report', text));
  assert.deepEqual(parse(s.read('report')).list.map((r) => r.key), ['b', 'c']);
});

test('a title-only match leaves citation gaps open and corporate authors are checked in the author field', () => {
  const page = parse('# Sources\n## site\n- Title: Cluster overview\n- Year: 2026\n- Kind: page\n- Authors: Texas Tech University').list[0]!;
  const tex = '\\begin{thebibliography}{9}\\bibitem{site}Texas Tech University. \\emph{Cluster overview}. 2026. \\url{https://repacss.org}\\end{thebibliography}';
  const text = compose([], [page]);
  assert.deepEqual(referenceGaps(tex, text), []);
  assert.match(referenceGaps(tex.replace('Texas Tech', 'Another'), text).join(), /corporate/);
  const check = (authors: string[]) => checkReferences(tex, entries([{ file: 'Sources.md', text: compose([], [{ ...page, authors }]), list: true }]));
  assert.equal(check(page.authors).references?.[0]?.scope, 'Title, first author and year');
  assert.equal(check([]).references?.[0]?.scope, 'Title and year');
  assert.equal(checkReferences(tex, entries([{ file: 'Sources.md', text: compose([], [{ ...page, year: '', authors: [] }]), list: true }])).references?.[0]?.scope, 'Title only');
  assert.match(referenceGaps(tex, compose([], [{ ...page, authors: [] }])).join(), /verify corporate author/);
});

test('scenario and cap amounts never verify prices, evidence points to the supplied quote and totals wait', () => {
  const header = '| Item | Phase | Amount | Source |\n|---|---|---|---|\n';
  const plan = 'Ceiling $1,000\n## Sensitivity\n' + header + '| Robot | A | $3,500 | Quote.md |\n| Subtotal | A | $3,500 | |\n';
  const quote = { id: 'q', file: 'Quote.md', version: 2, text: 'Vendor quotation 123\nRobot $1,200' };
  assert.equal(budgetReport(plan, [quote]).verified, 0);
  const lines = plan + '## Actual request\n' + header + '| Robot | A | $1,200 | Quote.md |\n| Cable | A | Pending | |\n| Subtotal | A | $1,205 | |\n| Total | | $1,300 | |';
  const partial = budgetReport(lines, [quote]);
  assert.equal(partial.verified, 1);
  assert.equal(partial.rows.find((row) => row.source)?.source?.version, 2);
  assert.doesNotMatch(partial.summary, /exceed|disagree/);
  assert.equal(budgetReport(lines, [{ ...quote, text: 'Vendor quote\nCamera $1,200' }]).verified, 0);
  assert.match(budgetReport(lines.replace('Pending', '$10'), [quote]).summary, /exceed.*disagree.*subtotal disagrees/);
});

test('a downstream writer sees only the chosen editorial constraint and the comparison detects a returning claim', () => {
  const s = make(fresh());
  const request = 'Remove the stale electricity statistic.\nName the sensor.\nAdd uncertainty bounds.';
  const constraint = revisionPoints(request)[0]!;
  assert.equal(revisionPoints(request).length, 3);
  assert.deepEqual(revisionPoints('Please change:\n1. Name the arm. Say its reach.\n2. Cut the summary; keep the aims.\n3. Add a figure.'), ['Name the arm. Say its reach.', 'Cut the summary; keep the aims.', 'Add a figure.']);
  s.approve('report', ready(s, 'report', 'Electricity rose by 50%.'));
  s.asks.set('report', request); s.forward.set('report', constraint);
  s.approve('report', ready(s, 'report', 'We will use a sensor.'));
  s.change([{ do: 'add', id: 'draft', set: step({ name: 'Draft', needs: ['report'] }) }]);
  const reopened = Store.open(s.folder), a = reopened.begin('draft'), prompt = reopened.told(a).goal!;
  assert.ok(prompt.includes(constraint));
  assert.doesNotMatch(prompt, /uncertainty/);
  assert.deepEqual(possibleReturns(a.carry!, 'Overview\nElectricity rose by 50% in 2018.'), ['Electricity rose by 50% in 2018.']);
});

const until = async (ok: () => boolean) => {
  for (let i = 0; i < 200; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 10)); }
  assert.fail('Timed out waiting for a saved response');
};
function team(waitForVote = false) {
  const calls: string[] = [];
  let wait = true;
  const agent = { ask: async ({ choice, signal, schema }: { choice: Choice; signal: AbortSignal; schema: object }) => {
    calls.push(choice.model);
    const shape = JSON.stringify(schema);
    if (wait && choice.model === codex.model && (!waitForVote || shape.includes('"choose"'))) return new Promise((_, reject) =>
      signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
    if (shape.includes('"checks"')) return { checks: [{ id: 'check-1', pass: true, reason: 'Reviewed independently.', missing: '', quote: '' }], unsupported: [] };
    if (shape.includes('"ideas"')) return { question: 'Choose?', finding: 'Open', ideas: [1, 2, 3].map((i) => ({ name: choice.model + ' ' + i, what: 'Goal', good: 'Benefit', risk: 'Risk' })) };
    if (shape.includes('"choose"')) return { choose: 'A', why: 'Clear' };
    if (shape.includes('"groups"')) return { groups: [] };
    return { summary: 'From ' + choice.name, recommend: 'Major changes.' };
  } };
  return { calls, resume: () => { wait = false; }, runner: new Runner({ claude: agent, codex: agent, gemini: agent } as unknown as Agents) };
}

test('two completed reviews survive stop and reopening, retry contacts only the unfinished reviewer once', async () => {
  const s = make(fresh(), [], { format: 'review', reviewers: [claude, codex, third], checks: [] });
  const { runner, calls, resume } = team();
  const work = runner.start(s, 'report');
  await until(() => s.project.attempts.report?.panel?.length === 2);
  runner.stop(s, 'report'); await work;
  const t = Store.open(s.folder), a = t.project.attempts.report!;
  assert.equal(a.state, 'stopped');
  assert.equal(t.view().reusable?.report?.length, 2);
  resume(); calls.length = 0;
  runner.go(t, ['report']); runner.go(t, ['report']); await until(() => !runner.busy);
  assert.deepEqual(calls, [codex.model]);
  assert.equal(t.project.attempts.report!.panel!.filter((r) => r.attempt === a.id).length, 2);
  assert.equal(t.project.tries?.report?.[0]?.panel?.length, 2);
  for (const c of [claude, codex, third]) assert.ok(t.draft('report').includes('From ' + c.name));
});

test('input changes invalidate incomplete panel results', async () => {
  const s = make(fresh(), [], { format: 'review', reviewers: [claude, codex], checks: [] });
  const { runner } = team(), work = runner.start(s, 'report');
  await until(() => s.project.attempts.report?.panel?.length === 1);
  runner.stop(s, 'report'); await work;
  s.rewrite('question', 'New question');
  assert.deepEqual(s.view().reusable?.report, []);
});

test('end a stalled vote with all nine ideas, two ballots and the required review', async () => {
  const s = make(fresh(), [], { format: 'ideas', third, checks: ['Check every option'] });
  const { runner, calls } = team(true), work = runner.start(s, 'report');
  await until(() => calls.length === 7);
  const a = s.project.attempts.report!;
  assert.throws(() => runner.finishVoting(s, 'report', 'previous'), /changed/);
  runner.finishVoting(s, 'report', a.id);
  await work;
  assert.equal(a.state, 'ready');
  assert.equal(a.votes?.length, 2);
  assert.equal(readChoice(s.draft('report'))?.options.length, 9);
  assert.ok(a.results.some((r) => r.check === 'Check every option' && r.by === 'codex' && r.pass));
  assert.match(a.results[0]!.reason, /ended the wait/);
  assert.throws(() => runner.finishVoting(s, 'report', a.id), /changed/);
});

test('six ideas survive a silent checker and explicit continuation votes with the two responders', async () => {
  const s = make(fresh(), [], { format: 'ideas', third, checks: [] });
  const { runner, calls } = team(), work = runner.start(s, 'report');
  await until(() => s.project.attempts.report?.replies?.filter((r) => r.ideas.length).length === 2);
  runner.stop(s, 'report'); await work;
  calls.length = 0;
  runner.enough(s, 'report'); await until(() => !runner.busy);
  assert.equal(s.project.attempts.report?.state, 'ready');
  assert.equal(s.project.attempts.report?.votes?.length, 2);
  assert.ok(!calls.includes(codex.model));
});

test('PDF boundaries account for running headers, shared pages and manual ranges', () => {
  assert.deepEqual(sectionRange(['Hold\nOne', 'Hold\nTwo', 'Hold\nReferences Cited\nEntry']), { body: 0, refs: 2 });
  assert.equal(sectionRange(['One', 'More narrative\nReferences Cited\nEntry']), null);
  assert.deepEqual(sectionRange(['One', 'New heading\nEntry'], 2), { body: 0, refs: 1 });
  assert.equal(sectionRange(['One', 'Two'], 3), null);
});

const zip = 'output/pdf/repacss-mri/Proposal-v1-files.zip';
test('REPACSS ZIP preserves the original, six editable sections, references and the separate submission PDFs', { skip: process.platform !== 'darwin' || !existsSync(zip) }, async () => {
  const read = async (b: Buffer) => (await seePages(b, 0, AbortSignal.timeout(15000))).texts;
  const original = execFileSync('unzip', ['-p', zip, 'Proposal.pdf']);
  const tex = execFileSync('unzip', ['-p', zip, 'Proposal.tex']).toString();
  const s = make(fresh(), [], { name: 'Proposal', format: 'tex' });
  const digest = ready(s, 'proposal', tex);
  s.keepPdf(s.project.attempts.proposal!, original);
  s.approve('proposal', digest);
  const dest = join(s.folder, 'test-export.zip');
  const result = exportStepZip(s, 'proposal', 1, dest);
  assert.deepEqual(result.unsupported, []);
  assert.deepEqual(result.missing, []);
  assert.equal(result.included.length, 14);
  const readTex = (name: string) => execFileSync('unzip', ['-p', dest, name]).toString();
  assert.equal(readTex('Proposal-original.tex'), tex);
  assert.match(readTex('EXPORT_MANIFEST.txt'), /Project-Description.pdf · pages 2–15 \(14 pages\)/);
  const main = readTex('Proposal.tex');
  assert.equal(result.included.filter((name) => /^Sections\/\d+-.+\.tex$/.test(name)).length, 6);
  assert.equal(main.replace(/\\input\{(Sections\/[^}]+)\}%\r?\n/g, (_, path) => readTex(path)), tex);
  assert.equal(readTex('Sections/References.tex').match(/\\bibitem/g)?.length, 6);
  const section = (name: string) => read(execFileSync('unzip', ['-p', dest, 'Sections/' + name + '.pdf']));
  const body = await section('Project-Description'), refs = await section('References-Cited'), hold = await section('Internal-Hold');
  assert.deepEqual([body.length, refs.length, hold.length], [14, 1, 1]);
  assert.doesNotMatch(body.join('\n'), /^References Cited$/m);
  assert.match(hold[0]!, /conditions for lifting the hold/i);
  assert.equal(refs[0], (await read(original))[15]);
  for (const name of ['National Science Foundation', 'Texas Tech University', 'Erden', 'Mansley', 'Russo', 'Lloyd']) assert.ok(refs[0]!.includes(name), name);
});

test('switching from three participants to the two who answered reuses six ideas and starts a new vote', async () => {
  const s = make(fresh(), [], { format: 'ideas', third, checks: [] });
  const { runner, calls } = team(), work = runner.start(s, 'report');
  await until(() => s.project.attempts.report?.replies?.filter((r) => r.ideas.length).length === 2);
  runner.stop(s, 'report'); await work;
  s.change([{ do: 'change', id: 'report', set: { checker: third, third: null } }]);
  assert.equal(s.project.attempts.report!.replies!.length, 3);
  assert.equal(s.view().reusable?.report?.length, 2);
  assert.throws(() => runner.enough(s, 'report'), /not enough ideas/);
  calls.length = 0;
  await runner.start(s, 'report');
  assert.equal(s.project.attempts.report!.replies!.length, 2);
  assert.equal(s.project.attempts.report!.votes!.length, 2);
  assert.deepEqual(s.project.attempts.report!.results[0]?.seen, { compared: 6, of: 6 });
  assert.equal(calls.length, 3, 'one grouping and two votes');
});

test('prices can be matched only to documents that the budget actually used', () => {
  const dir = fresh(), quote = join(tmpdir(), 'Quote-' + dir.split('/').at(-2) + '.md');
  writeFileSync(quote, 'Vendor quotation 456\nRobot $5,000');
  const s = make(dir, [quote], { name: 'Budget justification' });
  const input = s.project.steps.find((x) => x.kind === 'you' && x.id !== 'question')!;
  const table = '| Item | Amount | Source |\n| --- | --- | --- |\n| Robot | $5,000 | ' + input.file + ' |';
  const id = 'budget-justification';
  s.approve(id, ready(s, id, table));
  assert.equal(s.view().budgets?.[id]?.verified, 1);
  s.rewrite(input.id, 'Vendor quotation 457\nRobot $6,000');
  assert.equal(s.view().budgets?.[id]?.rows[0]?.source?.version, 1);
  ready(s, id, table);
  assert.equal(s.view().budgets?.[id]?.verified, 0);
});
