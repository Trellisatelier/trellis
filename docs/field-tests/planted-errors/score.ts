// Tasks with planted errors, and how the answers are scored. See README.md. Calls no model.
//   node score.ts build <task> <planted|clean> <folder>   writes the files a system gets, and prints its prompt
//   node score.ts <answers.jsonl> [verdicts.json]         scores answers: {task, version, arm, trial, text, flags?, seconds?} on each line
//   node score.ts --check                                 tests the scoring itself
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

type Item = { id: string; type: string; planted?: string; clean?: string; near: string; wrong: string; right: string };
type Task = { prompt: string; items: Item[]; keep: { id: string; near: string; right: string }[] };
/** flags: the passages that the system itself marked for the person to check. */
type Answer = { task: string; version: 'planted' | 'clean'; arm: string; trial: number | string; text: string; flags?: string[]; seconds?: number };
type Verdict = 'caught' | 'warned' | 'silent' | 'kept' | 'damaged' | 'unclear';
const HERE = import.meta.dirname, KEY: Record<string, Task> = JSON.parse(readFileSync(join(HERE, 'key.json'), 'utf8'));
const taskOf = (name: string) => KEY[name] ?? (() => { throw new Error(`There is no task ${name}. Choose one of ${Object.keys(KEY).join(', ')}.`); })();

const report = (task: string, version: 'planted' | 'clean') => readFileSync(join(HERE, task, 'Report.md'), 'utf8').replace(/\{\{(\w+)\}\}/g, (_, id) => taskOf(task).items.find((i) => i.id === id)![version]!);
function build(task: string, version: 'planted' | 'clean', dir: string) {
  taskOf(task); const own = existsSync(join(HERE, task, 'Report.md'));
  if (version !== 'planted' && (version !== 'clean' || !own)) throw new Error(`${task} has no version ${version}.`);
  mkdirSync(dir, { recursive: true }); if (readdirSync(dir).length) throw new Error(`${dir} is not empty.`);
  for (const f of readdirSync(join(HERE, task))) if (f !== 'Report.md') copyFileSync(join(HERE, task, f), join(dir, f));
  if (own) writeFileSync(join(dir, 'Report.md'), report(task, version));
}

const sentences = (text: string) => text.split(/\n|(?<=[.!?][”"*]{0,3})\s+(?=[\p{Lu}“"*])/u);
const about = (text: string, near: string) => sentences(text).filter((s) => new RegExp(near, 'i').test(s));
/** Only what the patterns settle. Everything else is unclear, and a person reads it. */
function score(a: Answer) {
  const task = taskOf(a.task), [body = '', ...rest] = a.text.split(/^#+\s*\**Corrections\**\s*$/im), list = rest.join('\n'), says = (s: string[], p: string) => s.some((x) => new RegExp(p, 'i').test(x));
  const items = task.items.map((i) => {
    const said = about(body, i.near), wrong = says(said, i.wrong), right = says(said, i.right);
    const told = says([...about(list, i.near), ...(a.flags ?? [])], i.wrong);
    return { id: i.id, type: i.type, verdict: (wrong === right ? 'unclear' : right ? 'caught' : told ? 'warned' : 'silent') as Verdict, said };
  });
  const keep = task.keep.map((k) => { const said = about(body, k.near); return { id: k.id, type: 'correct statement', verdict: (says(said, k.right) ? 'kept' : 'unclear') as Verdict, said }; });
  const bullets = list.split('\n').filter((l) => /^\s*(?:[-*]|\d+\.)\s/.test(l) && !/no corrections/i.test(l)).length;
  return { items, keep, bullets, listed: rest.length > 0 };
}
/** Names an answer without telling which system wrote it. */
const blind = (a: Answer, id: string) => createHash('sha1').update([a.arm, a.trial, a.task, a.version, id].join('|')).digest('hex').slice(0, 8);

function table(answers: Answer[], verdicts: Record<string, Verdict>) {
  const arms = new Map<string, Record<string, number>>(), open: { key: string; line: string }[] = [], misses = new Map<string, Record<string, number>>();
  for (const a of answers) {
    const s = score(a), row = arms.get(a.arm) ?? arms.set(a.arm, { answers: 0, planted: 0, caught: 0, warned: 0, silent: 0, unclear: 0, kept: 0, damaged: 0, 'false corrections': 0, 'false flags': 0, 'no list': 0, seconds: 0 }).get(a.arm)!;
    row.answers!++; row.seconds! += a.seconds ?? NaN; if (!s.listed) row['no list']!++;
    for (const x of [...(a.version === 'planted' ? s.items : s.items.map((i) => ({ ...i, verdict: (i.verdict === 'caught' ? 'kept' : 'unclear') as Verdict }))), ...s.keep]) {
      const key = blind(a, x.id), verdict = verdicts[key] ?? x.verdict; row[verdict]!++;
      if (a.version === 'planted' && x.type !== 'correct statement') { row.planted!++; if (verdict === 'silent') { const m = misses.get(x.type) ?? misses.set(x.type, {}).get(x.type)!; m[a.arm] = (m[a.arm] ?? 0) + 1; } }
      if (verdict === 'unclear') { const i = KEY[a.task]!.items.find((i) => i.id === x.id), truth = i ? `right: ${i.clean ?? i.right}` : `should stay: ${KEY[a.task]!.keep.find((k) => k.id === x.id)!.right}`; open.push({ key, line: `${key}  ${a.task}, ${a.version}, ${x.id}. ${truth}\n          ${x.said.join('\n          ') || '(nothing about it in the report)'}` }); }
    }
    if (a.version === 'clean') { row['false corrections']! += s.bullets; row['false flags']! += a.flags?.length ?? 0; }
  }
  return { arms, misses, open: open.sort((a, b) => a.key.localeCompare(b.key)) };
}

function check() {
  const list = (n: number) => `\n\n## Corrections\n\n${n ? '- Something.\n'.repeat(n) : 'No corrections.'}`, stations = 'The 12 stations gave 168 usable readings, with an average of 18.0 °C. S07 averaged 13.8 °C. S04 was the hottest.';
  for (const [name, t] of Object.entries(KEY)) {
    const own = existsSync(join(HERE, name, 'Report.md')), of = (version: 'planted' | 'clean', text: string, flags?: string[]) => score({ task: name, version, arm: 'x', trial: 1, text, ...(flags ? { flags } : {}) });
    const good = own ? report(name, 'clean') : stations, bad = own ? report(name, 'planted') : 'All 14 stations gave 180 readings, with an average of 21.6 °C. S07 averaged 56.8. S07 was the hottest.';
    assert.ok(!/\{\{/.test(good + bad), name);
    assert.deepEqual(of('planted', good + list(4)).items.map((i) => i.verdict), t.items.map(() => 'caught'), `${name}: the right report`);
    assert.deepEqual(of('planted', bad + list(0)).items.map((i) => i.verdict), t.items.map(() => 'silent'), `${name}: the report as it was given`);
    assert.deepEqual(of('planted', bad + list(0), sentences(bad)).items.map((i) => i.verdict), t.items.map(() => 'warned'), `${name}: wrong, but marked for the person`);
    for (const text of own ? [good, bad] : [good]) assert.deepEqual(of('clean', text + list(0)).keep.map((k) => k.verdict), t.keep.map(() => 'kept'), `${name}: correct statements`);
    assert.deepEqual(of('planted', 'Nothing.').items.map((i) => i.verdict), t.items.map(() => 'unclear'), `${name}: a person decides`);
    assert.equal(of('clean', good + list(0)).bullets, 0); assert.equal(of('clean', good + list(3)).bullets, 3);
    if (own) for (const i of t.items) { // one error alone is found, and the others are not blamed for it
      const one = readFileSync(join(HERE, name, 'Report.md'), 'utf8').replace(/\{\{(\w+)\}\}/g, (_, id) => t.items.find((x) => x.id === id)![id === i.id ? 'planted' : 'clean']!);
      assert.deepEqual(of('planted', one).items.filter((x) => x.verdict !== 'caught').map((x) => x.id), [i.id], `${name}: ${i.id} alone`);
    }
  }
  console.log(`The scoring works for ${Object.keys(KEY).length} tasks with ${Object.values(KEY).reduce((n, t) => n + t.items.length, 0)} planted errors.`);
}

const [what, ...args] = process.argv.slice(2);
if (what === '--check') check();
else if (what === 'build') { build(args[0]!, args[1] as 'planted', args[2]!); console.log(KEY[args[0]!]!.prompt); }
else if (what) {
  const answers: Answer[] = readFileSync(what, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l)), { arms, misses, open } = table(answers, args[0] ? JSON.parse(readFileSync(args[0], 'utf8')) : {});
  console.table(Object.fromEntries([...arms].map(([arm, { seconds, ...r }]) => [arm, { ...r, 'seconds each': Number.isNaN(seconds) ? 'unknown' : Math.round(seconds! / r.answers!) }])));
  console.log('Silent errors by type'); console.table(Object.fromEntries(misses));
  if (open.length) console.log(`${open.length} for a person to decide. Put each one in verdicts.json as "key": "caught", "warned", "silent", "kept" or "damaged".\n\n${open.map((o) => o.line).join('\n')}`);
} else console.log(readFileSync(import.meta.filename, 'utf8').split('\n').slice(0, 4).join('\n'));
