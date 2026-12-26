// Uses a little of the real Claude and Codex allowance: the parts of the paper plan that are planned, programmed, explained and shown, with no data file at all.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { claude } from '../../src/agents/claude.ts';
import { codex } from '../../src/agents/codex.ts';
import { Store } from '../../src/engine/project.ts';
import { Runner } from '../../src/engine/run.ts';
import { propose } from '../../src/engine/template.ts';
import { PYTHON } from '../make.ts';

process.env.TRELLIS_PYTHON ??= PYTHON;

test('the paper plan without data: a simulation that says it is one, results, and one page for each slide', { skip: !process.env.TRELLIS_LIVE, timeout: 900_000 }, async () => {
  const known = await Promise.all([claude.info(), codex.info()]), small = known.map((i, k) => ({ ...i, models: i.models.filter((m) => (k ? /Luna/ : /Haiku 5/).test(m.name)).map((m) => ({ ...m, effort: 'low' })) })), folder = join(mkdtempSync(join(tmpdir(), 'trellis-live-')), 'P');
  const s = Store.create({ folder, name: 'Birthdays', question: 'In how large a group is it more likely than not that two people share a birthday? Answer it with a simulation.', files: [], coordinator: { provider: 'claude', model: small[0]!.models[0]!.id, name: 'Haiku', effort: 'low' } });
  propose(s, 'paper', small); const m = s.project.chat[0]!; s.amend(m.id, ['hardware', 'literature', 'background', 'brainstorm', 'reproduction-guide', 'next-move', 'paper', 'paper-review', 'final-paper', 'reviewer-response'].map((id) => ({ do: 'remove', id }))); s.decide(m.id, true); const r = new Runner({ claude, codex });
  for (const id of ['research-plan', 'code', 'experiment', 'results', 'slides']) {
    await r.start(s, id); const a = s.project.attempts[id]!; console.log(`\n=== ${id}: ${a.state}, try ${a.tryNo}. ${a.note}\n${a.sha ? s.draft(id) : ''}\n${a.results.map((x) => `${x.pass ? 'yes' : 'NO'} ${x.check}: ${x.reason}`).join('\n')}`); assert.equal(a.state, 'ready', a.note);
    if (id === 'research-plan') assert.ok(s.draft(id).split('\n').filter((l) => /^#+ /.test(l)).length >= 5, 'a heading for each part'); if (id === 'experiment') { assert.match(s.draft(id), /simulat/i); assert.ok(s.made(id, 'draft')['second results.json']); }
    if (id === 'slides') { const pages = Number(/It has (\d+) page/.exec(a.results[0]!.reason)?.[1]); const frames = s.draft(id).split('\\begin{frame}').length - 1; assert.ok(pages === frames || (pages === frames + 1 && /\\end\{frame\}\s*\\begin\{thebibliography\}/.test(s.draft(id))), `${pages} pages, ${frames} frames`); }
    s.approve(id, a.sha!, 'Good enough for this test');
  }
  if (process.env.TRELLIS_KEEP) cpSync(folder, process.env.TRELLIS_KEEP, { recursive: true });
});
