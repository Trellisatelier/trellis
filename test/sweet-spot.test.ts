import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Agents } from '../src/agents/agent.ts';
import { checkMeant, checkNumbers, checkPrivate, isMostlyNonEnglish, stripNonClaims } from '../src/engine/checks.ts';
import { evidence, flagCounts } from '../src/engine/evidence.ts';
import { provided } from '../src/engine/files.ts';
import { columnHintForError, profileBlock, profileData } from '../src/engine/profile.ts';
import { sha, type Store } from '../src/engine/project.ts';
import { Runner, workPrompt } from '../src/engine/run.ts';
import { actionableFlagCount, collectFlags } from '../src/shared/flags.ts';
import { flagBreakdown } from '../src/shared/plan.ts';
import { make, PYTHON } from './make.ts';

process.env.TRELLIS_PYTHON ??= PYTHON;

const fresh = (files: string[] = [], more: Parameters<typeof make>[2] = {}, q = 'Analyze the study.') =>
  make(join(mkdtempSync(join(tmpdir(), 'trellis-sweet-')), 'P'), files, more, q);

function approve(s: Store, id: string, text: string, unsupported?: string[]) {
  const a = s.begin(id);
  writeFileSync(join(s.attemptDir(a), s.step(id).file), text);
  s.update(a, { state: 'ready', sha: sha(text), ...(unsupported ? { unsupported } : {}) });
  s.approve(id, sha(text));
}

test('data profiler extracts schema, missingness, anomalies, numeric summaries and tail rows from CSV/TSV/JSON/JSONL', () => {
  const rows = [
    '\uFEFFid, group ,score,status,notes',
    '1,A,10.5,ok,first',
    '2,A,NA,ok,second',
    '3,B,20.0,fail,"quoted, value"',
    '4,B,bad,ok,fourth',
    ...Array.from({ length: 20 }, (_, i) => `${i + 5},A,${12 + i},ok,row-${i + 5}`),
  ];
  const csvProf = profileData('study.csv', Buffer.from(rows.join('\n'), 'utf8'))!;
  assert.equal(csvProf.rows, 24);
  assert.deepEqual(csvProf.columns, ['id', ' group ', 'score', 'status', 'notes']);
  assert.match(csvProf.summary, /UTF-8 BOM present/);
  assert.match(csvProf.summary, /whitespace/);
  assert.match(csvProf.summary, /" group " \(whitespace in header!\)/);
  assert.match(csvProf.summary, /score: mixed\(number:22, text:1\); missing=1\/24/);
  assert.match(csvProf.summary, /non-numeric example="bad"/);
  assert.match(csvProf.summary, /Last rows:/);

  const tsvProf = profileData('metrics.tsv', Buffer.from('site\tlatency_ms\nA\t12.5\nB\t14.0\n'))!;
  assert.equal(tsvProf.rows, 2);
  assert.match(tsvProf.summary, /TSV.*2 data rows/);
  assert.match(tsvProf.summary, /latency_ms: number; min=12\.5/);

  const jsonlProf = profileData('events.jsonl', Buffer.from('{"a":1,"b":"x"}\nnot-json\n{"a":2,"b":"y"}\n'))!;
  assert.equal(jsonlProf.rows, 2);
  assert.match(jsonlProf.summary, /1 lines could not be parsed as JSON/);

  const jsonProf = profileData('bundle.json', Buffer.from(JSON.stringify({ meta: 'v1', items: [{ k: 'a', v: 10 }, { k: 'b', v: 20 }] })))!;
  assert.match(jsonProf.summary, /Primary array "items" profile:/);
  assert.ok(jsonProf.columns.includes('v'));

  const { columnsByFile } = profileBlock([{ name: 'study.csv', data: Buffer.from(rows.join('\n')) }]);
  assert.match(columnHintForError("KeyError: 'group'", columnsByFile), /" group "/);
  assert.equal(columnHintForError('ZeroDivisionError: division by zero', columnsByFile), '');
});

test('large JSON and JSONL files are accepted with schema profile + excerpt instead of hitting MAX_FILE', () => {
  const dir = mkdtempSync(join(tmpdir(), 'trellis-bigjson-'));
  const jsonlPath = join(dir, 'records.jsonl');
  const lines = Array.from({ length: 8000 }, (_, i) => JSON.stringify({ id: i, site: i % 2 ? 'A' : 'B', value: 10 + (i % 5), note: 'x'.repeat(25) })).join('\n') + '\n';
  writeFileSync(jsonlPath, lines);
  assert.ok(lines.length > 350_000);
  const p = provided(jsonlPath);
  assert.equal(p.data.length, Buffer.byteLength(lines));
  assert.match(p.text!, /File: records\.jsonl \(JSONL, 8,000 records/);
  assert.match(p.text!, /Exact field names: "id", "site", "value", "note"/);
});

test('Code and Research plan steps automatically receive deterministic DATA PROFILES', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'trellis-prof-step-'));
  const csv = join(dir, 'trial.csv');
  writeFileSync(csv, 'subject,arm,delta_ms\ns1,control,-1.5\ns2,treatment,-3.2\n');
  const s = make(join(dir, 'P'), [csv], { name: 'Code', format: 'code', goal: 'Analyze trial.csv.' });
  let seenPrompt = '';
  const stub = {
    info: async () => { throw new Error('unused'); },
    limits: async () => true,
    ask: async (j: { prompt: string; schema: object }) => {
      if (JSON.stringify(j.schema).includes('"packages"')) {
        seenPrompt = j.prompt;
        return { runs: 'in_trellis', packages: '', says: 'Reads trial.csv.', hands_over: ['mean_delta'], conflicts: [], program: 'import pandas as pd\nfrom trellis import value\n# %% Mean\n# Computes mean delta.\nd = pd.read_csv("trial.csv")\nvalue("mean_delta", float(d["delta_ms"].mean()), "Mean delta")\n' };
      }
      return { checks: [...j.prompt.matchAll(/^(check-\d+): /gm)].map(([, id]) => ({ id, pass: true, reason: 'ok', quote: '' })), unsupported: [] };
    },
  };
  const runner = new Runner({ claude: stub, codex: stub } as unknown as Agents);
  const stepId = s.project.steps.at(-1)!.id;
  await runner.start(s, stepId);
  assert.match(seenPrompt, /DATA PROFILES/);
  assert.match(seenPrompt, /Exact column names: "subject", "arm", "delta_ms"/);
});

test('evidence separates assumptions from actionable flags and renders clean breakdown', () => {
  const s = fresh();
  approve(
    s,
    'report',
    'Estimated effort is 140 hours.\n\nEstimated budget is $25,000.\n\n30 × 9 = 240 hours.\n\nUnbacked claim here.',
    ['Unbacked claim here.'],
  );
  const ev = evidence(s, 'report', 1)!;
  const { items, counts } = collectFlags(ev);
  assert.equal(counts.conflicts, 1);
  assert.equal(counts.assumptions, 2);
  assert.equal(counts.sentences, 1);
  assert.equal(counts.numbers, 3);
  assert.equal(counts.total, 4);
  assert.equal(actionableFlagCount(counts), 2);
  assert.equal(items[0]!.priority, 'conflict');
  assert.equal(items[1]!.priority, 'unsupported');
  assert.equal(items[2]!.priority, 'assumption');
  assert.equal(flagBreakdown(counts), '1 sentence, 1 number, 2 assumptions');
  assert.deepEqual(counts, flagCounts(ev));
});

test('non-claim stripping removes ISO dates, fiscal/standard codes, and dotted plan labels without hiding real claims', () => {
  const text = 'On 2026-12-30 under NSF 27-500 (FY2027, Q1 2027) following ISO 9001 and RFC 9110, Aim 1.2 and Task 2.3 target Milestone 3.1.';
  const cleaned = stripNonClaims(text);
  assert.equal(checkNumbers(text, [{ file: 'Brief.md', text: 'Plan outline.' }]).pass, true, cleaned);

  // Real unsupported claims in the same sentence must still fail.
  assert.equal(checkNumbers('On 2026-12-30 under NSF 27-500, Aim 1.2 measured 42.7% error.', [{ file: 'Brief.md', text: 'Plan outline.' }]).pass, false);
});

test('currency shorthands ($1.4M, $240K) and exact duration conversions match while mismatches still fail', () => {
  const src = [{ file: 'Call.txt', text: 'Requests over $1.4 million need a plan. Equipment costs $240,000. Latency dropped by −2,500 ms over 2 hours.' }];
  assert.ok(checkNumbers('Requests over $1.4M need a plan.', src).pass);
  assert.ok(checkNumbers('Equipment costs $240K.', src).pass);
  assert.ok(checkNumbers('Latency dropped by -2.5 seconds over 120 minutes.', src).pass);
  // Mismatched magnitude or context must still fail.
  assert.equal(checkNumbers('Latency dropped by -2.5 ms.', src).pass, false);
  assert.equal(checkNumbers('Travel costs $240K.', src).pass, false);
});

test('workPrompt keeps static inputs ahead of retry feedback for cache-friendly prefixes', () => {
  const s = make(join(mkdtempSync(join(tmpdir(), 'trellis-order-')), 'P')).step('report');
  const inputs = [{ file: 'Notes.md', text: 'STATIC_INPUT_BODY' }];
  const failed = [{ check: 'Quotes', by: 'program' as const, pass: false, reason: 'Fix quote' }];
  const p = workPrompt(s, inputs, failed, { before: 'PREVIOUS_DRAFT_BODY' });
  const inputAt = p.indexOf('STATIC_INPUT_BODY');
  const retryAt = p.indexOf('Your previous version is below');
  const prevAt = p.indexOf('PREVIOUS_DRAFT_BODY');
  assert.ok(inputAt > 0 && retryAt > inputAt && prevAt > retryAt);
});

test('non-English documents disclose reduced heuristic coverage in checkMeant and checkPrivate', () => {
  const zh = '本实验对比了不同调度策略在多个数据中心机架上的能耗变化与延迟表现，结果表明改进方案在负载波动期间依然保持稳定。平均变化为 2.0。';
  assert.equal(isMostlyNonEnglish(zh), true);
  assert.equal(isMostlyNonEnglish('This study compares scheduling policies across cluster racks and reports a 2.0 point gain.'), false);
  const meant = checkMeant(zh, [{ name: 'gain', value: 2.0, meaning: 'Mean gain', condition: 'moved', outcome: 'met the target' }]);
  assert.match(meant.reason, /English outcome wording rules have limited coverage/);
  const priv = checkPrivate(zh, ['The reviewer asked for clarification.'], '', []);
  assert.match(priv.reason, /English review-phrase rules have limited coverage/);
});

test('MAX_TOGETHER error reports the largest input files by name and size', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'trellis-max-'));
  const big1 = join(dir, 'BigOne.md'), big2 = join(dir, 'BigTwo.md'), big3 = join(dir, 'BigThree.md');
  writeFileSync(big1, 'a'.repeat(250_000));
  writeFileSync(big2, 'b'.repeat(250_000));
  writeFileSync(big3, 'c'.repeat(200_000));
  const s = make(join(dir, 'P'), [big1, big2, big3], { needs: ['question'] });
  const needs = s.project.steps.filter((x) => x.id !== 'report').map((x) => x.id);
  assert.throws(() => s.change([{ do: 'change', id: 'report', set: { needs } }]), /700,023 \/ 600,000/);
  // A project saved before preflight was introduced must still fail safely at run time.
  s.step('report').needs = needs;
  const stub = { info: async () => { throw new Error('unused'); }, limits: async () => true, ask: async () => ({ document: 'ok', remarks: '' }) };
  const runner = new Runner({ claude: stub, codex: stub } as unknown as Agents);
  await runner.start(s, 'report');
  assert.equal(s.project.attempts.report!.state, 'failed');
  assert.match(s.project.attempts.report!.note, /Largest inputs: BigOne\.md \(250 KB\), BigTwo\.md \(250 KB\), BigThree\.md \(200 KB\)/);
});
