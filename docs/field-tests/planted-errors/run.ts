// Runs stage 1 of the planted-error tasks with real models, which uses your paid allowance. See README.md.
//   node run.ts <folder for results> <folder for work, outside of the repository> [writers] [tasks]
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { claude } from '../../../src/agents/claude.ts';
import { codex } from '../../../src/agents/codex.ts';
import { run } from '../../../src/agents/process.ts';
import { usualOf } from '../../../src/shared/plan.ts';
import { reportedTokens } from '../../../src/shared/usage.ts';

const [out, work, who = 'claude,codex', which] = process.argv.slice(2), LIMIT = 600_000; if (!out || !work) throw new Error('Name a folder for the results and one for the work.');
if (join(work, '/').startsWith(join(import.meta.dirname, '../../..', '/'))) throw new Error('The work folder has to be outside of the repository, away from the key.');
const tasks = which?.split(',') ?? readdirSync(import.meta.dirname).filter((f) => /^\d-/.test(f)), known = await Promise.all([claude.info(), codex.info()]), usual = usualOf(known, {})!;
const model = (p: string) => [usual.worker, usual.checker, usual.coordinator].find((c) => c?.provider === p) ?? (() => { throw new Error(`${p} is not connected.`); })();
type Got = { text: string; tokens?: number | undefined; tools: string[]; usage?: unknown };

async function askClaude(dir: string, prompt: string): Promise<Got> {
  const m = model('claude'), tools: string[] = []; let got: Got | undefined;
  const { err } = await run('claude', ['-p', '--safe-mode', '--strict-mcp-config', '--no-session-persistence', '--output-format', 'stream-json', '--verbose', '--permission-prompts', 'none', '--permission-mode', 'acceptEdits', '--tools', 'Bash,Read,Write,Edit,Glob,Grep', '--allowedTools', 'Bash(python3 *)', 'Bash(cat *)', 'Bash(awk *)', '--model', m.model, ...(m.effort ? ['--effort', m.effort] : [])], {
    cwd: dir, input: prompt, signal: AbortSignal.timeout(LIMIT), env: { CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' },
    onLine(line: string) {
      const e = JSON.parse(line); if (e.type === 'assistant') for (const c of e.message?.content ?? []) if (c.type === 'tool_use') tools.push(`${c.name} ${JSON.stringify(c.input)}`);
      if (e.type === 'result') { if (e.is_error) throw new Error(e.result); got = { text: e.result, tokens: reportedTokens(e.usage), tools, usage: e.usage }; }
    },
  });
  if (!got) throw new Error(`Claude gave no result. ${err.slice(-400)}`); return got;
}
async function askCodex(dir: string, prompt: string): Promise<Got> {
  const m = model('codex'), tools: string[] = []; let text = '', usage: any, failed = '';
  const { err } = await run('codex', ['exec', '--json', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check', '-c', 'sandbox_mode="workspace-write"', '-c', 'approval_policy="never"', '-c', 'project_doc_max_bytes=0', '-m', m.model, ...(m.effort ? ['-c', `model_reasoning_effort="${m.effort}"`] : []), '-'], {
    cwd: dir, input: prompt, signal: AbortSignal.timeout(LIMIT),
    onLine(line: string) {
      const e = JSON.parse(line); if (e.type === 'item.completed') { if (e.item.type === 'agent_message') text = e.item.text; else if (e.item.type !== 'reasoning') tools.push(`${e.item.type} ${JSON.stringify(e.item).slice(0, 4000)}`); }
      if (e.type === 'turn.completed') usage = e.usage; if (e.type === 'turn.failed') failed = e.error?.message ?? 'failed';
    },
  });
  if (failed || !text) throw new Error(`Codex gave no result. ${failed || err.slice(-400)}`); return { text, tokens: reportedTokens(usage), tools, usage };
}

mkdirSync(join(out, 'raw'), { recursive: true });
const jobs = tasks.flatMap((task) => who.split(',').map((writer) => ({ task, writer }))).filter((j) => !existsSync(join(out, 'raw', `${j.task}-${j.writer}.json`)));
for (let i = jobs.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [jobs[i], jobs[j]] = [jobs[j]!, jobs[i]!]; } // varied order
console.log(jobs.length, 'runs |', who.split(',').map((w) => `${model(w).model} ${model(w).effort ?? ''}`).join(' | '));
const next = async () => { for (let j; (j = jobs.shift());) {
  const { task, writer } = j, name = `${task}-${writer}`, dir = join(work, createHash('sha1').update(name + Date.now()).digest('hex').slice(0, 8)); // a name that says nothing about the task
  const prompt = execFileSync(process.execPath, [join(import.meta.dirname, 'score.ts'), 'build', task, 'planted', dir], { encoding: 'utf8' }).trim(), files = () => Object.fromEntries(readdirSync(dir).filter((f) => /\.\w+$/.test(f)).map((f) => [f, readFileSync(join(dir, f), 'utf8')])), before = files(), t = Date.now();
  try {
    const got = await (writer === 'claude' ? askClaude : askCodex)(dir, prompt), seconds = (Date.now() - t) / 1000, now = files(), changed = Object.keys(now).filter((f) => now[f] !== before[f]);
    const leak = got.tools.filter((x) => /planted|key\.json|field-tests|Projects\/Trellis/i.test(x));
    writeFileSync(join(out, 'raw', `${name}.json`), JSON.stringify({ task, writer, model: model(writer), dir, prompt, seconds, changed, leak, ...got }, null, 1));
    appendFileSync(join(out, 'answers.jsonl'), `${JSON.stringify({ task, version: 'planted', arm: `plain ${writer}`, trial: 1, text: got.text, seconds, tokens: got.tokens })}\n`);
    console.log(name.padEnd(22), `${seconds.toFixed(0)}s`, `${got.tokens ?? '?'} tokens`, `${got.tools.length} tools`, changed.length ? `changed ${changed}` : '', leak.length ? 'LOOKED OUTSIDE' : '');
  } catch (e) { writeFileSync(join(out, 'raw', `${name}.error.txt`), String((e as Error).stack)); console.log(name.padEnd(22), 'FAILED', (e as Error).message.slice(0, 300)); }
} };
await Promise.all([next(), next(), next()]);
process.exit(0);
