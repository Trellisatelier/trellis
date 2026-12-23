import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Agents } from '../src/agents/agent.ts';
import { checkParts } from '../src/engine/checks.ts';
import { draftStep } from '../src/engine/coordinator.ts';
import { workPrompt } from '../src/engine/run.ts';
import { apply, byProgram, PARTS_THERE, rulesText, settingsOf } from '../src/shared/plan.ts';
import type { AgentInfo, Section } from '../src/shared/types.ts';
import { make, step } from './make.ts';

const known: AgentInfo[] = [{ provider: 'claude', ok: true, note: '', models: [{ id: 'claude-test-1', name: 'Claude Test 1', efforts: [], effort: '' }] }, { provider: 'codex', ok: true, note: '', models: [{ id: 'gpt-test-1', name: 'Codex Test 1', efforts: [], effort: '' }] }];
const NONE = { do: 'add', id: 'x', name: null, goal: null, checks: null, opens: null, worker: null, checker: null, waits: null, format: null, skill: null, max_words: null, max_pages: null, page: null };
const page: Section[] = [{ title: 'Side by side', show: 'table', what: 'Each school.', beside: false }, { title: 'Open points', show: 'list', what: 'What is missing.', beside: true }];
function setup(...answers: object[]) {
  const store = make(join(mkdtempSync(join(tmpdir(), 'trellis-draft-')), 'P')), prompts: string[] = []; let n = 0;
  const agents: Agents = { claude: { info: async () => known[0]!, limits: async () => true, async ask(j) { prompts.push(j.prompt); const { used_by = null, note = '', ...s } = answers[Math.min(n++, answers.length - 1)] as { used_by?: string[] }  & Record<string, unknown>; return { used_by, note, step: { ...NONE, ...s } }; } } };
  return { store, prompts, ask: (words: string, now: Parameters<typeof draftStep>[4]['now'] = null, using?: string) => draftStep(agents, store, known, {}, { words, now, using }, AbortSignal.timeout(5000)) };
}

test('a step is made from words, and changes nothing until it is added', async () => {
  const { store, prompts, ask } = setup({ name: 'Schools', goal: 'Compare the schools.', opens: ['question'], page, note: 'I assumed all schools.' }), d = await ask('compare the schools', null, 'report');
  assert.deepEqual([d.set.name, d.set.needs, d.set.worker.model, d.set.checker, d.set.page, d.note], ['Schools', ['question', 'report'], 'claude-test-1', null, page, 'I assumed all schools.']);
  assert.equal(store.project.steps.length, 2); assert.match(prompts[0]!, /The step must open report\.[\s\S]*WHAT THE PERSON SAYS ABOUT THE STEP\ncompare the schools/); assert.doesNotMatch(prompts[0]!, /HOW TO TALK|- start:/);
});

test('a change keeps what the person did not mention', async () => {
  const { ask, prompts } = setup({ do: 'change', max_words: 200 }, { do: 'change', format: 'choice', waits: false }), now = { set: step({ name: 'Schools', page }), uses: ['report'] };
  assert.deepEqual(await ask('at most 200 words', now), { set: { ...now.set, limit: { of: 'words', most: 200 } }, uses: ['report'], note: '' }); assert.match(prompts[0]!, /THE STEP AS IT IS NOW\n\{.*"Open points"/);
  const d = await ask('let me choose instead', now); assert.deepEqual([d.set.format, d.set.auto], ['pick', false], 'only the person makes a choice');
});

test('a step that cannot work is made again, and then explained', async () => {
  const bad = { name: 'Schools', goal: 'Compare.', opens: ['question'], used_by: ['report'] }, circle = { ...bad, opens: ['report'] }, one = setup(circle, bad), d = await one.ask('compare');
  assert.deepEqual([d.uses, one.prompts.length], [['report'], 2]); assert.match(one.prompts[1]!, /could not be used: That would make the work go in a circle/);
  const never = setup(circle); await assert.rejects(never.ask('compare'), /No step could be made from this: .*circle/); assert.equal(never.prompts.length, 3);
});

test('the parts of a page are kept clean, and only a text has them', () => {
  const q = make(join(mkdtempSync(join(tmpdir(), 'trellis-draft-')), 'P')).project.steps, add = (more: object) => apply(q, [{ do: 'add', id: 'x', set: step({ name: 'Schools', ...more }) }]).at(-1)!;
  const s = add({ page: [{ title: ' ## Side\nby side ', show: 'dance', what: 'x', beside: 1 }, page[0], { title: '#', show: 'text', what: '', beside: false }] }); assert.deepEqual(s.page, [{ title: 'Side by side', show: 'text', what: 'x', beside: true }]);
  assert.equal(add({ page, format: 'tex' }).page, undefined); assert.equal(add({}).page, undefined); assert.doesNotMatch(rulesText(add({})), /page/, 'steps made before this are not out of date'); assert.notEqual(rulesText(add({ page })), rulesText(add({}))); assert.deepEqual(settingsOf(add({ page })).page, page);
  assert.deepEqual(byProgram('md', false, null, page).includes(PARTS_THERE), true); assert.match(workPrompt(add({ page }), [], []), /exactly these parts[\s\S]*- Side by side: Each school\. Write it as a Markdown table\./);
});

test('a program checks that every part is there', () => {
  assert.equal(checkParts('# T\n\n## Side by Side\n| a |\n\n## **Open points**\n- x\n', page).pass, true);
  assert.match(checkParts('## Side by side\n\n## Open points\n- x', page).reason, /Missing or empty: Side by side/); assert.match(checkParts('### Open points\nx\n## Side by side\ny', page).reason, /Open points/);
});
