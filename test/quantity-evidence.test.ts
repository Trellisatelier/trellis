import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkMeant, checkNumbers, checkQuotes, written } from '../src/engine/checks.ts';
import { evidence, flagCounts } from '../src/engine/evidence.ts';
import { readableTex } from '../src/engine/latex.ts';
import { sha, type Store } from '../src/engine/project.ts';
import { calculations, normalizeNumbers, numbersIn } from '../src/engine/quantities.ts';
import { collectFlags, findWordSpan } from '../src/ui/review.ts';
import { make, step } from './make.ts';

const fresh = (notes = 'Write a plan.') => make(join(mkdtempSync(join(tmpdir(), 'trellis-amount-')), 'P'), [], {}, notes);
function approve(s: Store, id: string, text: string) {
  const a = s.begin(id);
  writeFileSync(join(s.attemptDir(a), s.step(id).file), text);
  s.update(a, { state: 'ready', sha: sha(text) });
  s.approve(id, sha(text));
}

test('identifiers need matching identifiers in the inputs, including the statute title', () => {
  const notes = 'Supported under Award No. 2404438. See 25 U.S.C. §§ 5130-5131.';
  const s = fresh(notes);
  const text = 'NSF Award No. 2404438 applies under 25 U.S.C. §§ 5130–5131.';
  approve(s, 'report', text);
  assert.deepEqual(evidence(s, 'report', 1)!.blocks[0]!.marks.map((m) => [m.words, m.kind]),
    [['2404438', 'sourced'], ['5130', 'sourced'], ['5131', 'sourced']]);
  const ok = (body: string) => checkNumbers(body, [{ file: 'Input.txt', text: notes }]).pass;
  assert.ok(ok(text));
  assert.ok(!ok('Award No. 2404439.'));
  assert.ok(!ok('The award covers 2404438 nodes.'));
  assert.ok(!ok('26 U.S.C. §§ 5130-5131.'));
  assert.ok(!ok('Grant No. 2404438.'));
});

test('TeX preserves dollar signs and distinguishes an amount from a scaled threshold', () => {
  const sources = [{ file: 'Call.txt', text: 'Requests over $1.4 million need an access plan. Proposals may request between $100,000 to $4 million.' }];
  const tex = 'Requests above \\$1.4 million. Math $x$.';
  for (const render of [written, readableTex]) assert.match(render(tex), /\$1\.4 million\. Math\s+x\s*\./);
  assert.ok(checkNumbers(tex, sources, true).pass);
  assert.ok(checkNumbers('Requests above $1,400,000.', sources).pass);
  assert.ok(checkNumbers('The $100,000 minimum applies.', sources).pass);
  assert.ok(!checkNumbers('Requests above $1.4.', sources).pass);
  assert.ok(!checkNumbers('The robot costs $1,400,000.', sources).pass);
});

test('displayed calculations respect units in products, precedence, rounding, and percent scale', () => {
  for (const line of [
    '**Test:** 24 points × 10 returns = 240 returns',
    '24 points × 3 repeats × 2 events × 2 arms = 288 replays',
    '24 × 2 × 2 × 2 = 192 replays', '40 replays × 2 hours × 1.15 = 92.0 hours',
    '3 ÷ 36 = 8.3%', '38.6 ÷ 85.4 = 45.2\\%', '10% × 36 = 3.6',
    '$240,000 ÷ $978,600 = 24.5%', '20.4 × $10,000 × 1.45 + $60,000 = $355,800',
    'Pages of the parts – 0.25 + 3.25 + 2.00 = 5.50', 'It is – 2 + 3 = 1',    '2 + 3 × 100 = **302**', '662.4 ÷ 6.25 = about 106 hours',
  ]) assert.equal(calculations(normalizeNumbers(line)).size, 1, line);
  for (const line of [
    '3 ÷ 36 = 8.4%', '3 ÷ 36 = 0.083%', '24 × 2 × 2 × 2 = 190', '24 points × 10 returns = 241',
    'Pages of the parts – 0.25 + 3.25 = 3.75', 'The change is -2 + 3 = 5',    '3 + 4 × 100 = 700', '24 × 10 = 240 + 35', 'x × 24 × 10 = 240',
    '10% × 36 = 360', '24 days later 10 = 240', '1 ÷ 0 = 120',
  ]) assert.equal(calculations(normalizeNumbers(line)).size, 0, line);
});

test('repeat an upstream calculation only for the matching quantity and version', () => {
  const s = fresh();
  s.change([{ do: 'add', id: 'plan', set: step({ name: 'Plan', needs: ['question'] }) },
    { do: 'change', id: 'report', set: { needs: ['plan'] } }]);
  approve(s, 'plan', 'Allow 240 returns.\n\n24 points × 10 returns = 240 returns.');
  approve(s, 'report', 'Plan for 240 returns. We observed 240 returns. We need 240 racks.');
  approve(s, 'plan', 'New target of 200 returns.');
  const ev = evidence(s, 'report', 1)!;
  const marks = ev.blocks[0]!.marks;
  assert.equal(marks[0]!.kind, 'computed');
  assert.match(marks[0]!.says, /24 points × 10 returns = 240/);
  assert.equal(marks[0]!.chain[0]!.says, 'Plan, version 1');
  assert.deepEqual(marks.slice(1).map((m) => m.kind), ['unverified', 'unverified']);
  assert.equal(flagCounts(ev).numbers, 2, 'observed returns and required racks are distinct claims');
  assert.deepEqual(flagCounts(ev), collectFlags(ev).counts);
});

test('review separates allocations and assumptions from computed results and keeps the operands open', () => {
  const s = fresh();
  approve(s, 'report', '|Section|Owner|Share|\n|---|---|---|\n|First|PI|20%|\n|Second|Lead|80%|\n\n20 + 80 = 100%.\n\nAssumed cost: $240,000 ÷ $978,600 = 24.5%.');
  const ev = evidence(s, 'report', 1)!;
  const marks = ev.blocks.flatMap((b) => b.marks);
  assert.deepEqual(marks.filter((m) => m.kind === 'unverified').map((m) => m.reviewAs),
    ['Allocation', 'Allocation', 'Assumption', 'Assumption']);
  assert.deepEqual(marks.filter((m) => m.kind === 'computed').map((m) => m.words), ['100', '24.5']);
  assert.equal(flagCounts(ev).numbers, 4);
});

test('underline only the unsupported occurrences, including when a longer number comes first', () => {
  const s = fresh('Cluster has 130 nodes.');
  const text = '130,000 jobs. Cluster has 130 nodes. It has 130 racks and 130 racks.';
  approve(s, 'report', text);
  const mark = evidence(s, 'report', 1)!.blocks[0]!.marks.find((m) => m.words === '130' && m.kind === 'unverified')!;
  assert.deepEqual(mark.occurrences, [1, 2]);
  assert.deepEqual(mark.occurrences!.map((i) => findWordSpan(text, mark.words, i)?.[0]),
    [text.indexOf('130 racks'), text.lastIndexOf('130 racks')]);
  assert.equal(findWordSpan('p95', '95'), null);
});

test('a wrong equation stays flagged even if the input contains its stated result', () => {
  const notes = '240 returns in the plan.', text = '24 points × 9 returns = 240 returns.';
  const s = fresh(notes);
  approve(s, 'report', text);
  const mark = evidence(s, 'report', 1)!.blocks[0]!.marks[0]!;
  assert.equal(mark.kind, 'unverified');
  assert.match(mark.says, /Check the arithmetic/);
  assert.equal(checkNumbers(text, [{ file: 'Plan.md', text: notes }]).pass, false);
});

test('an illustrative table caption applies until the next table or section and never verifies a price', () => {
  const s = fresh();
  approve(s, 'report', '**Table 1. Nonbinding example**\n\n| Item | Price |\n|---|---|\n| Labor | $10,000 |\n\n## Actual request\n\nParts cost $60,000.');
  const marks = evidence(s, 'report', 1)!.blocks.flatMap((b) => b.marks);
  assert.deepEqual(marks.map((m) => [m.kind, m.reviewAs]), [['unverified', 'Assumption'], ['unverified', undefined]]);
});

test('a number cannot move between entities, signs, or units', () => {
  const source = [{ file: 'Site.md', text: 'Site A has 130 nodes. Latency change was −2.5 ms.' }];
  for (const sentence of ['Site B has 130 nodes.', 'Latency change was +2.5 milliseconds.', 'Latency change was −2.5 seconds.']) {
    assert.equal(checkNumbers(sentence, source).pass, false, sentence);
  }
  assert.ok(checkNumbers('Latency change was -2.5 milliseconds.', source).pass);
  const s = fresh(source[0]!.text);
  approve(s, 'report', 'Site B has 130 nodes.');
  assert.equal(evidence(s, 'report', 1)!.blocks[0]!.marks[0]!.kind, 'unverified');
});

test('review prioritizes arithmetic conflicts even when an earlier estimate has the same digits', () => {
  const s = fresh();
  approve(s, 'report', 'Estimated 150 hours.\n\nEstimated 240 hours.\n\n30 × 9 = 240 hours.');
  const ev = evidence(s, 'report', 1)!;
  const { items, counts } = collectFlags(ev);
  assert.equal(items[0]!.priority, 'conflict');
  assert.equal(items[0]!.block, 2);
  assert.equal(items[0]!.occurrences, 2);
  assert.equal(items.at(-1)!.priority, 'assumption');
  assert.deepEqual(counts, flagCounts(ev));
});

test('a bad calculation in an input cannot verify a later claim', () => {
  const text = '30 × 9 = 240 hours.', claim = 'Allow 240 hours.';
  const s = fresh(text);
  approve(s, 'report', claim);
  const ev = evidence(s, 'report', 1)!;
  assert.equal(flagCounts(ev).conflicts, 1);
  assert.equal(ev.blocks[0]!.marks[0]!.chain[0]!.step, 'question');
  assert.equal(checkNumbers(claim, [{ file: 'Input.txt', text }]).pass, false);
  assert.ok(checkNumbers(claim, [{ file: 'Input.txt', text }, { file: 'Budget.txt', text: '24 × 10 = 240 hours.' }]).pass);
});

test('arithmetic supports signed results, explicit duration conversions and positive controls', () => {
  for (const [valid, invalid] of [
    ['−3 + 1 = −2', '−3 + 1 = 4'],
    ['100 ms + 1 second = 1.1 seconds', '100 ms + 1 second = 101 ms'],
    ['2 hours × 3 = 360 minutes', '2 hours × 3 = 6 days'],
    ['10 - 15 = -5', '10 - 15 = +5'],
  ] as const) {
    const wrong = new Map<number, string>();
    assert.equal(calculations(normalizeNumbers(valid), wrong).size, 1, valid);
    assert.equal(wrong.size, 0);
    assert.equal(calculations(normalizeNumbers(invalid), wrong).size, 0, invalid);
    assert.equal(wrong.size, 1, invalid);
  }
  assert.equal(calculations('2 hours + 3 days = 5 dollars').size, 0);
});

// The next tests come from the comparison in docs/field-tests/agent-comparison.md, where correct drafts were flagged.
const table = (name: string, text: string) => {
  const dir = mkdtempSync(join(tmpdir(), 'trellis-table-')), file = join(dir, name); writeFileSync(file, text);
  return make(join(dir, 'P'), [file], {}, 'What changed?');
};
const kinds = (s: Store, text: string) => { approve(s, 'report', text); const n = s.versions('report').length; return evidence(s, 'report', n)!.blocks.flatMap((b) => b.marks).map((m) => [m.words, m.kind]); };

test('a number in a data table is traced by its row, its column and its unit', () => {
  for (const [name, sep] of [['latency.csv', ','], ['latency.tsv', '\t'], ['spaced.csv', ', ']] as const) {
    const s = table(name, [['site', 'before_ms', 'after_ms'], ['A', '12.00', '9.49'], ['B', '12.00', '14.51']].map((r) => r.join(sep)).join('\n'));
    assert.deepEqual(kinds(s, 'At Site A, latency went from 12.00 ms before to 9.49 ms after.'), [['12.00', 'sourced'], ['9.49', 'sourced']], name);
    assert.deepEqual(kinds(s, '| Site | Before (ms) | After (ms) |\n|---|---|---|\n| A | 12.00 | 9.49 |\n| B | 12.00 | 14.51 |').map((m) => m[1]), Array(3).fill('sourced'), `${name}, as a table`);
  }
});

test('the numbers of a calculation that is shown are traced to the data table', () => {
  const s = table('latency.csv', 'site,before_ms,after_ms\nA,12.00,9.49\nB,12.00,14.51\n'), of = (text: string) => kinds(s, text).filter(([w]) => ['9.49', '12.00', '14.51'].includes(w!)).map((m) => m[1]);
  assert.deepEqual(of('At Site A, latency decreased by 2.5 ms (9.49 − 12.00 = −2.51 ms, rounded to −2.5 ms).'), ['sourced', 'sourced']);
  assert.deepEqual(of('| Site | After − before (ms) |\n|---|---|\n| B | 14.51 − 12.00 = +2.51 |'), ['sourced', 'sourced']);
  assert.deepEqual(of('At Site A, latency decreased by 2.5 ms (14.51 − 12.00 = +2.51 ms).'), ['unverified', 'sourced'], 'of another row');
});

test('a number in a data table does not support another row, unit or sign, or a sentence that names no row', () => {
  const s = table('latency.csv', 'site,after_ms,change_ms\nA,9.49,-2.51\nB,14.51,2.51\n');
  for (const wrong of ['Latency at Site A was 14.51 ms.', 'Latency at Site A was 9.49 seconds.', 'The change at Site A was +2.51 ms.', 'The latency was 9.49 ms.', '| Site | After (ms) |\n|---|---|\n| B | 9.49 |', '| Site | After (s) |\n|---|---|\n| A | 9.49 |'])
    assert.deepEqual(kinds(s, wrong).map((m) => m[1]), ['unverified'], wrong);
  assert.deepEqual(kinds(s, 'The change at Site A was −2.51 ms.').map((m) => m[1]), ['sourced']);
});

test('a number belongs to the row and the time that the sentence gives it, and a denial supports nothing', () => {
  const lat = table('latency.csv', 'site,before_ms,after_ms\nA,12.00,9.49\nB,12.00,14.51\n'), sales = table('sales.csv', 'region,sales_2022,sales_2023,sales_2024\nEast,500,630,490\nNorth East,150,170,185\nWest,710,700,760\n');
  const staff = table('staff.csv', 'site,group,value\nNorth,families,820\nNorth,staff,112\nSouth,families,900\nSouth,staff,120\n'), of = (s: Store, text: string, ...n: string[]) => kinds(s, text).filter(([w]) => n.includes(w!)).map((m) => m[1]);
  for (const [s, text, ...n] of [
    [lat, 'After the update, Site A took 9.49 ms.', '9.49'], [lat, 'At Site A latency fell to 9.49 ms.', '9.49'], [lat, 'Site A went from 12.00 ms to 9.49 ms.', '12.00', '9.49'], [lat, 'The value of Site A after the update is 9.49 ms (previously 12.00 ms).', '9.49', '12.00'],
    [sales, 'East sales fell from 630 in 2023 to 490 in 2024.', '630', '490'], [sales, 'West and East sold 760 and 490 in 2024, respectively.', '760', '490'], [sales, 'In 2024, sales were 760 in West and 490 in East.', '760', '490'], [sales, 'Compared with 2023, East sales were lower, at 490.', '490'],
    [staff, 'North had 820 families and 112 staff.', '820', '112'],
  ] as [Store, string, ...string[]][]) assert.deepEqual(of(s, text, ...n), n.map(() => 'sourced'), text);
  for (const [s, text, ...n] of [
    [lat, 'Before the update, Site A took 9.49 ms.', '9.49'], [lat, 'Site A went from 9.49 ms to 12.00 ms.', '9.49', '12.00'], [lat, 'Site A had 9.49 ms before and 12.00 ms after.', '9.49', '12.00'], [lat, 'At Site A latency did not decrease by 2.51 ms.', '2.51'],
    [sales, 'East sales were 630 in 2024.', '630'], [sales, 'North East sales were 490 in 2024.', '490'], [sales, 'In 2024, West sales were 490 and East sales were 760.', '490', '760'],
    [staff, 'North had 112 families.', '112'],
  ] as [Store, string, ...string[]][]) assert.ok(of(s, text, ...n).every((k) => k !== 'sourced' && k !== 'computed'), `${text} ${of(s, text, ...n)}`);
});

test('a data table can hold quoted cells, thousands, percentages, money and names', () => {
  const s = table('towns.csv', 'town,families,share_pct,cost_usd\n"Ash, North","1,240",77.5,"3,400"\nBirch,980,64.2,2100\n');
  assert.deepEqual(kinds(s, 'In Ash, North, 1,240 families took part, a share of 77.5%, at a cost of $3,400.'), [['1,240', 'sourced'], ['77.5', 'sourced'], ['3,400', 'sourced']]);
  assert.deepEqual(kinds(s, 'In Birch, 1,240 families took part.').map((m) => m[1]), ['unverified']);
});

const LATENCY = 'site,before_ms,after_ms\nA,12.00,9.49\nB,12.00,14.51\n', last = (s: Store, text: string) => kinds(s, text).at(-1)![1];
test('a change that a draft states, rounded or not, is calculated again from the row it names', () => {
  const s = table('latency.csv', LATENCY);
  for (const right of [
    'At Site A, latency decreased by 2.5 ms.', 'At Site B, latency increased by 2.51 milliseconds.', 'The change at Site A was −2.5 ms.', 'Latency was 2.5 ms lower at Site A.', 'The change at Site A was 2.5 ms in size.',
    'Latency fell by 2.5 ms at Site A and rose by 2.5 ms at Site B, but the cause is unknown.', 'At Site A, latency went from 12.00 ms before to 9.49 ms after, a change of −2.5 ms.',
    'An increase of 2.5 ms does match Site B.', 'At Site A, latency decreased by 2.51 ms, rounded to 2.5 ms.', '| Site | Rounded (ms) |\n|---|---|\n| A | −2.5 |', '| Site | Change (ms) |\n|---|---|\n| B | 2.5 |',
  ]) { const k = kinds(s, right); assert.deepEqual(k.filter((m) => m[1] === 'unverified'), [], right); assert.equal(k.at(-1)![1], 'computed', right); }
  approve(s, 'report', 'At Site A, latency decreased by 2.5 ms.');
  const mark = evidence(s, 'report', s.versions('report').length)!.blocks[0]!.marks[0]!; assert.equal(mark.says, 'Arithmetic checked in latency.csv · 9.49 − 12.00 = −2.51'); assert.equal(mark.chain.length, 1);
});

test('a change with a wrong direction, size, unit or row is not supported by the data table', () => {
  const s = table('latency.csv', LATENCY);
  for (const wrong of [
    'At Site A, latency increased by 2.5 ms.', 'At Site B, latency decreased by 2.5 ms.', 'At Site A, latency decreased by 2.5 seconds.', 'At Site A, latency decreased by 2.4 ms.', 'At Site A, latency decreased by 2.5%.', 'At Site A, latency decreased 2.5 times.', 'At Site A, latency decreased 2.5×.',
    'The change at Site A was +2.5 ms.', 'The change at Site A was 2.5 ms.', 'Latency was 2.5 ms higher at Site A.', 'Latency decreased by 2.5 ms.', 'At Site C, latency decreased by 2.5 ms, unlike at Site A.', 'At Site A, latency decreased by 2.51 ms and at Site C it decreased by 2.5 ms.',
    'At Site B, latency increased by 14.51 ms.', 'At Site A, latency decreased to 2.5 ms.', 'At Site A, latency fell and was 2.5 ms.', 'At Site A, latency was 2.5 ms.', '| Site | Change (ms) |\n|---|---|\n| B | −2.5 |', '| Site | Change (s) |\n|---|---|\n| A | −2.5 |',
  ]) assert.equal(last(s, wrong), 'unverified', wrong);
  assert.deepEqual(kinds(table('uneven.csv', 'site,before_ms,after_ms\nA,12.00,10.49\nB,12.00,14.51\n'), 'Latency fell by 2.5 ms at Site A and rose by 1.5 ms at Site B.').map((m) => m[1]), ['unverified', 'unverified'], 'the changes of two rows, swapped');
});

test('a change is calculated only between columns that measure the same, and in a row that is clear', () => {
  const s = table('towns.csv', 'town,group,families_2023,families_2024,share_before_pct,share_after_pct,wait_before_min,wait_after_min,visit_before_min,visit_after_min\nAshford,old,"1,240",980,64.2,70.7,30.5,20.1,10.5,12.0\nBirch,old,500,760,50.0,50.5,31.0,20.0,10.0,14.5\nBirch,new,400,900,50.0,52.5,33.0,20.0,10.0,15.5\n');
  for (const right of ['In Ashford, the number of families fell by 260.', 'In Ashford, the share rose by 6.5 percentage points.', 'In Ashford, the wait fell by 10.4 minutes.', 'In Birch, the new group had an increase in families of 500.']) assert.equal(last(s, right), 'computed', right);
  for (const wrong of ['In Ashford, the share rose by 6.5%.', 'In Ashford, time fell by 10.4 minutes.', 'In Ashford, the visit fell by 10.4 minutes.', 'In Birch, families rose by 500.']) assert.equal(last(s, wrong), 'unverified', wrong);
});

const latency = [{ name: 'change_a', value: -2.51, meaning: 'Change at Site A.', unit: 'ms', condition: 'Site A' }, { name: 'change_b', value: 2.51, meaning: 'Change at Site B.', unit: 'ms', condition: 'Site B' }];
const inputs = [{ file: 'Question.md', text: 'Check this summary. “At Site A, latency increased by 2.5 seconds.”' }, { file: 'Analysis.md', text: 'Report. Latency increased by 2.5 seconds.', values: latency }];
const both = (text: string) => { const quotes = checkQuotes(text, inputs); return quotes.pass && checkNumbers(text, inputs).pass && checkMeant(text, latency, false, inputs).pass; };

test('a wrong claim can be quoted from an input in order to correct it', () => {
  const right = 'At Site A, latency decreased by 2.5 ms. At Site B, latency increased by 2.5 ms.';
  assert.ok(both(`${right}\n\nThe proposed summary reads: "At Site A, latency increased by 2.5 seconds." [Question.md] The direction and the unit are wrong.`));
});

test('quotation marks do not excuse a wrong claim of the author', () => {
  const quote = '"At Site A, latency increased by 2.5 seconds." [Question.md]';
  for (const wrong of [
    'At Site A, latency increased by 2.5 seconds.', // not quoted
    `${quote} At Site A, latency increased by 2.5 seconds.`, // also said outside of the quote
    '"At Site A, latency increased by 2.5 seconds."', // no file named
    '"At Site A, latency rose by 2.5 seconds." [Question.md]', // not the words of the file
    '"Latency increased by 2.5 seconds." [Analysis.md]', // a report cannot support itself against its own results
  ]) assert.equal(both(wrong), false, wrong);
});

test('a number that does not agree is shown with its own sentence, not with an earlier one that has the same digits', () => {
  const r = checkNumbers('At Site A, latency decreased by 2.5 ms.\n\nAt Site A, latency increased by 2.5 seconds.', inputs);
  assert.equal(r.pass, false); assert.equal(r.quote, 'At Site A, latency increased by 2.5 seconds.');
});

test('a range in millions supports the same amounts written out, and still not another amount or thing', () => {
  const call = [{ file: 'Call.md', text: 'An award is $1.4 million to $4 million.' }];
  for (const line of ['The request may be up to $4,000,000.', 'An award between $1,400,000 and $4,000,000 can be asked for.']) assert.ok(checkNumbers(line, call).pass, line);
  for (const line of ['The request may be up to $5,000,000.', 'The tractor costs $4,000,000.']) assert.ok(!checkNumbers(line, call).pass, line);
});

test('the lengths that an outline allots itself need no source, and a limit that it claims does', () => {
  const s = fresh('The narrative has at most 15 pages.'); s.change([{ do: 'add', id: 'outline', set: step({ name: 'Outline', needs: ['question'] }) }]);
  const flagged = (text: string) => { approve(s, 'outline', text); return evidence(s, 'outline', s.current('outline')!.n)!.blocks.flatMap((b) => b.marks).filter((m) => m.kind === 'unverified').map((m) => m.words); };
  assert.deepEqual(flagged('| Section | Pages | Owner |\n|---|---:|---|\n| Need | 3.25 | PI |\n| Plan | **2.75** | Allocate 0.50 page for risks, 0.25 for tests |\n\nThe allocation uses the whole allowance (3.25 + 2.75 = 6.00 pages), meeting the page cap.'), []);
  assert.deepEqual(flagged('The call allows 7.25 pages for the plan.\n\n| Section | Page limit |\n|---|---|\n| Need | 8.25 |\n\nThe current draft has 9.25 pages.\n\nWe allocate $1,250.50 for paper with 12 pages.'), ['7.25', '8.25', '9.25', '1,250.50']);
});

test('how many trials a rate needs is worked out again, and a wrong count is reported', () => {
  const marks = (line: string) => { const bad = new Map<number, string>(), ok = calculations(normalizeNumbers(line), bad), at = (m: Map<number, string>) => numbersIn(line, true).filter((n) => m.has(n.at)).map((n) => n.text); return [at(ok), at(bad)]; };
  assert.deepEqual(marks('Showing at least 99% needs ln(0.05) ÷ ln(0.99) ≈ 299 trials. For 98% it is about 149.'), [['99', '0.05', '0.99', '299', '149'], []]);
  assert.deepEqual(marks('p=0.98 & \\ln(0.05)/\\ln(0.98)\\rceil=149'), [['0.98', '0.05', '0.98', '149'], []]);
  assert.deepEqual(marks('ln(0.05) ÷ ln(0.99) = 199 trials, and for 98% about 200.'), [[], ['199']]);
});

test('a target is followed as a target, a measured value is not, and an example is an example', () => {
  const s = fresh('Requests over $1.4 million need a plan. NSF estimates 60 awards and $50,000,000 in all.'); s.change([{ do: 'add', id: 'later', set: step({ name: 'Later', needs: ['question', 'report'] }) }]);
  const of = (id: string, text: string) => { approve(s, id, text); return evidence(s, id, s.current(id)!.n)!.blocks.flatMap((b) => b.marks).map((m) => `${m.words} ${m.kind}${m.reviewAs ? ` ${m.reviewAs}` : ''}`); };
  assert.deepEqual(of('report', 'The design target is an error of at most 0.25 millimeter and 0.10 second for 99% of measured intervals.\n\nNSF estimates $50,000,000 in program funding.\n\nThe share is Line D ÷ total × 100%.\n\nTest whether L > $1,400,000.\n\nFor example, on a $1,300,000 request, $1,300,000 × 0.70 = $910,000 is the least.'),
    ['0.25 unverified Assumption', '0.10 unverified Assumption', '99 unverified Assumption', '50,000,000 sourced', '1,400,000 sourced', '1,300,000 unverified Assumption', '0.70 unverified Assumption', '910,000 computed']);
  assert.deepEqual(of('later', 'The choice of 0.25 mm is not explained.\n\nThe arm measured an error of 0.25 mm.\n\nThe measured rate was 97%, below the target of 99%.'), ['0.25 unverified Assumption', '0.25 unverified', '97 unverified', '99 unverified Assumption']);
});
