import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Agent, Agents, Job } from '../src/agents/agent.ts';
import { messages } from '../src/agents/gemini.ts';
import { adding, run, traffic as moved, trafficOf } from '../src/agents/process.ts';
import { fetchWhole } from '../src/engine/link.ts';
import { prepareChoice } from '../src/engine/choices.ts';
import { Runner, watched } from '../src/engine/run.ts';
import { sha } from '../src/engine/project.ts';
import { commentsOf, RULED, ruled } from '../src/shared/rulings.ts';
import type { Doing, Step } from '../src/shared/types.ts';
import { quiet, traffic, troubles } from '../src/ui/status.ts';
import { codex, make, step } from './make.ts';
import { web } from './web.ts';

const project = (more = {}) => make(join(mkdtempSync(join(tmpdir(), 'trellis-early-')), 'P'), [], { checker: null, ...more });

test('a long text reaches Gemini in messages that its program does not cut, and none of it is lost', () => {
  assert.deepEqual(messages('Short.'), ['Short.']);
  const lines = Array.from({ length: 4000 }, (_, i) => `Line ${i} über die Schule – ${'x'.repeat(60)}`).join('\n'), all = messages(lines);
  assert.ok(all.length > 1 && all.every((m) => Buffer.byteLength(m) < 151_000)); assert.match(all[0]!, /Do not do the task yet/); assert.match(all.at(-1)!, /Now do the task/);
  const bare = (xs: string[]) => xs.map((m) => m.replace(/^Part \d+ of \d+\. .*\n/, '').replace(/\n\(This was .*\)$/, '')).join('');
  assert.equal(bare(all), lines);
  const solid = 'é€'.repeat(100_000); assert.equal(bare(messages(solid)), solid, 'a text without lines is not cut inside a letter');
});

test('the traffic of a program is that of everything it started, and unknown if the computer does not list it', () => {
  const net = ',bytes_in,bytes_out,\nlaunchd.1,5,5,\ncodex.71,4000,3000,\nnode.70,10,20,\nmy.app 2.99,1,1,', ps = '    1     1\n   70    70\n   71    70\n   99    99\n';
  assert.deepEqual(trafficOf(net, ps, 70), { sent: 3020, got: 4010 }); assert.equal(trafficOf(net, ps, 71), undefined);
});

test('a request that never reached its model is started once more, and one that is only slow is left alone', async () => {
  const go = async (moved: { sent: number; got: number }, hangs: number) => {
    const s = project(), a = s.begin('report'); let asked = 0, seen: Doing['moved'];
    const agent = { ask: (job: Job) => new Promise((done, fail) => {
      const mine = ++asked; job.signal.addEventListener('abort', () => fail(job.signal.reason)); job.traffic!(moved); seen = a.doing?.[0]?.moved;
      if (mine > hangs) setTimeout(() => done('here'), 20);
    }) } as unknown as Agent;
    const answer = await watched(s, a, agent, codex, 0).ask({ choice: codex, prompt: '', schema: {}, signal: AbortSignal.timeout(3000), note() {} }).catch((e: Error) => e.message);
    return { answer, asked, moved: seen, end: a.doing?.[0]?.end, said: s.project.events.map((e) => e.what).join('\n') };
  };
  const slow = await go({ sent: 21_000, got: 6_300 }, 0); assert.deepEqual([slow.answer, slow.asked, slow.moved?.sent, slow.end], ['here', 1, 21_000, 'done']);
  const twice = await go({ sent: 4000, got: 4000 }, 9); assert.equal(twice.asked, 2); assert.match(String(twice.answer), /could not reach its service twice/); assert.equal(twice.end, 'failed'); assert.match(twice.said, /its request was started again/);
});

test('the line under the work says what went back and forth and how long it has been quiet', () => {
  const at = (min: number) => new Date(Date.now() - min * 60_000 - 1000).toISOString(), d = { model: 'm', name: 'M', provider: 'codex', what: 'writing', at: at(9), lastEvent: at(8) } as Doing;
  assert.equal(quiet(d), 8); assert.equal(traffic([d]), '');
  const moving = { ...d, moved: { sent: 165_000, got: 2_460_000, at: at(1) } }; assert.equal(quiet(moving), 1); assert.equal(traffic([moving, { ...moving }]), '330 KB sent, 4.9 MB received.');
});

const REVIEW = '# Panel\n\n## Model A\n\n**Recommendation:** major changes\n\n### Must be fixed\n\n- **Aims:** They are vague. *To fix it:* Name targets.\n- **Team:** No lead.\n\n### Strengths\n\n- **Idea:** Good.\n\n## Model B\n\n### Should be fixed\n\n- **Title:** Too long.\n';
test('decisions on the comments of a panel stand beside them, and later steps are told to follow them', async () => {
  const all = commentsOf(REVIEW); assert.deepEqual(all.map((c) => [c.by, c.kind, c.where]), [['Model A', 'Must be fixed', 'Aims'], ['Model A', 'Must be fixed', 'Team'], ['Model B', 'Should be fixed', 'Title']]);
  assert.equal(ruled(REVIEW, []), REVIEW); assert.equal(ruled(REVIEW, ['0:do', '99:not', `${all[0]!.line}:toString`]), REVIEW, 'only a comment can be decided, and only in these ways');
  const s = project(); s.change([{ do: 'add', id: 'panel', set: step({ name: 'Panel', needs: ['question'], format: 'review', reviewers: [codex], checks: [] }) }, { do: 'add', id: 'paper', set: step({ name: 'Paper', needs: ['panel'], worker: codex, checker: null }) }]);
  const a = s.begin('panel'); writeFileSync(join(s.attemptDir(a), s.step('panel').file), REVIEW); s.update(a, { state: 'ready', sha: sha(REVIEW) });
  s.approve('panel', a.sha!, '', [`${all[0]!.line}:do`, `${all[2]!.line}:not`]);
  const saved = s.read('panel'); assert.ok(saved.includes(RULED)); assert.match(saved, /Name targets\. \*Decision:\* Make this change\./); assert.match(saved, /Too long\. \*Decision:\* Do not make/); assert.doesNotMatch(saved, /No lead\. \*Decision/);
  let prompt = ''; const agent = { async ask(j: Job) { prompt = j.prompt; return { document: 'Done.', remarks: '' }; } };
  await new Runner({ codex: agent } as unknown as Agents).start(s, 'paper'); assert.match(prompt, /Panel\.md holds decisions of the person/);
});

test('a document that the rules name is fetched whole, and a page without text is refused', async () => {
  const net = await web(), was = process.env.TRELLIS_WEB; process.env.TRELLIS_WEB = net.at;
  try {
    const page = await fetchWhole('https://old.example/x', AbortSignal.timeout(5000)); assert.match(page.name, /^Advice.*\.md$/); assert.match(page.data.toString(), /^Source: https:\/\/health\.example\/guide \(fetched/); assert.doesNotMatch(page.data.toString(), /SCRIPTED/);
    const file = await fetchWhole('https://free.example/guide.pdf', AbortSignal.timeout(5000)); assert.equal(file.name, 'guide.pdf'); assert.equal(file.data.subarray(0, 4).toString(), '%PDF');
    await assert.rejects(fetchWhole('https://blocked.example/z', AbortSignal.timeout(5000)), /did not give the page/);
  } finally { if (was === undefined) delete process.env.TRELLIS_WEB; else process.env.TRELLIS_WEB = was; net.close(); }
});

test('the computer is asked for the traffic in time, and a connection made anew does not lose what went before', { skip: process.platform !== 'darwin' }, async () => {
  const t0 = Date.now(); assert.equal(await moved(-1), undefined); assert.ok(Date.now() - t0 < 4000, 'it once took longer than it was given, so nothing was ever counted');
  let own: Awaited<ReturnType<typeof moved>>; const asked: Promise<void>[] = [];
  await run(process.execPath, ['-e', "const n=require('net'),s=n.createServer(c=>c.pipe(c)).listen(0,'127.0.0.1',()=>{const c=n.connect(s.address().port,'127.0.0.1');c.write('x'.repeat(50000));let g=0;c.on('data',d=>{g+=d.length;if(g===50000)console.log(process.pid)});setTimeout(()=>process.exit(),4000)})"], { onLine(line, stop) { asked.push(moved(Number(line)).then((x) => { own = x; stop(); })); } });
  await Promise.all(asked); assert.ok(own && own.sent >= 50_000 && own.got >= 50_000, JSON.stringify(own));
  const count = adding(); assert.deepEqual(count({ sent: 40, got: 100 }), { sent: 40, got: 100 }); assert.deepEqual(count({ sent: 9, got: 120 }), { sent: 49, got: 120 }); assert.deepEqual(count({ sent: 10, got: 121 }), { sent: 50, got: 121 });
});

test('you see why a model does not get through, until it does', async () => {
  const s = project(), a = s.begin('report'), seen: (string | undefined)[] = [], look = () => seen.push(troubles(a.doing!)[0]);
  const agent = { ask: async (job: Job) => { job.trouble!('Selected model is at capacity.'); job.trouble!('Selected model is at capacity.'); look(); job.note('Codex is responding'); look(); job.trouble!('Lost.'); job.trouble!(''); look(); return 'here'; } } as unknown as Agent;
  assert.equal(await watched(s, a, agent, codex).ask({ choice: codex, prompt: '', schema: {}, signal: AbortSignal.timeout(3000), note() {} }), 'here');
  assert.deepEqual(seen, [`${codex.name} could not get through and tries again. The reason it gives: Selected model is at capacity.`, undefined, undefined]);
  assert.equal(s.project.events.filter((e) => /at capacity/.test(e.what)).length, 1, 'it is written down once');
});

test('the last model to say what it would choose is not waited for long, once the others have', async () => {
  const idea = (who: string, n: number) => ({ name: `${who} ${n}`, what: 'x', good: 'y', risk: 'z' }), signal = new AbortController().signal;
  const voter = (who: string, slow = false) => ({ ask: (j: Job & { schema: object }) => { const k = JSON.stringify(j.schema); return k.includes('"groups"') ? Promise.resolve({ groups: [], short: [] }) : !k.includes('"choose"') ? Promise.resolve({ question: 'Which?', finding: 'f', ideas: [1, 2, 3].map((n) => idea(who, n)) }) : slow ? new Promise((_, no) => { j.signal.throwIfAborted(); j.signal.addEventListener('abort', () => no(j.signal.reason)); }) : Promise.resolve({ choose: 'A', why: 'w' }); } }) as unknown as Agent;
  const claude = { ...codex, provider: 'claude' as const, model: 'c', name: 'Claude' }, go = (slow: boolean, finish?: AbortSignal) => prepareChoice({ ...(finish ? { finish } : {}), worker: voter('one'), checker: voter('two', slow), step: { id: 'ideas', file: 'Ideas.md', kind: 'agent', ...step({ name: 'Ideas', format: 'ideas', worker: claude, checker: codex }), ideas: true, picks: true } as Step, inputs: [], prompt: '', signal, note() {}, patience: finish ? 30_000 : 30 });
  const finish = new AbortController(), ready = go(true, finish.signal);
  setImmediate(() => finish.abort());
  const partial = await ready;
  assert.ok('votes' in partial);
  assert.deepEqual(partial.votes.map((v) => v.name), ['Claude']);
  assert.match(partial.result!.reason, /ended the wait/);
  assert.match(partial.text, /two 3/);
  assert.equal(signal.aborted, false);
  const late = await go(true); assert.ok('votes' in late, JSON.stringify(late)); assert.deepEqual(late.votes.map((v) => v.name), ['Claude']); assert.match(late.result!.reason, new RegExp(`${codex.name} did not say which idea it would choose in time\\.`));
  const both = await go(false); assert.ok('votes' in both); assert.equal(both.votes.length, 2); assert.doesNotMatch(both.result!.reason, /did not say/);
});
