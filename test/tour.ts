// Capture documentation from the built app. Use a private project and stand-in agents, as in app.test.ts.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store, sha } from '../src/engine/project.ts';
import { Runner } from '../src/engine/run.ts';
import { writeChoice } from '../src/shared/choice.ts';
import type { StepSettings } from '../src/shared/types.ts';
import { claude, codex, DATA, PYTHON, SECOND, step } from './make.ts';
import { fakes } from './fakes.ts';
import { launch } from './window.ts';

const dest = process.argv[2];
assert(dest, 'Supply a directory for the screenshots.');
mkdirSync(dest, { recursive: true });
const data = mkdtempSync(join(tmpdir(), 'trellis-tour-'));
const csv = join(data, 'attendance.csv');
writeFileSync(csv, DATA);
const writer = { ...claude, name: 'Claude' }, analyst = { ...codex, name: 'Codex' };
const store = Store.create({
  folder: join(data, 'Attendance'), name: 'School start times and attendance',
  question: 'How did attendance change at schools that moved to a later start?',
  files: [csv], coordinator: writer,
});
const add = (name: string, needs: string[], goal: string, format: StepSettings['format'], worker = writer) => {
  const id = name.toLowerCase().replaceAll(' ', '-');
  store.change([{ do: 'add', id, set: step({ name, needs, goal, format, worker, checker: worker === writer ? analyst : writer }) }]);
  return id;
};
const plan = add('Study plan', ['question', 'attendance'], 'Define the comparison and its limits.', 'md', analyst);
const analysis = add('Analysis', [plan, 'attendance'], 'Compare mean attendance changes across groups.', 'run');
const results = add('Findings', ['question', analysis], 'Explain what the data show.', 'md', analyst);
const pick = add('Next step', [plan, results], 'Compare possible next steps.', 'pick');
const brief = add('Brief', [results, pick], 'Summarize the findings and the next step.', 'md', analyst);
add('Slides', [analysis, brief], 'Present the findings to the school board.', 'slides');

function draft(id: string, text: string) {
  const a = store.begin(id), checker = store.step(id).checker!;
  writeFileSync(join(store.attemptDir(a), store.step(id).file), text);
  store.log(a.worker.provider, `${store.step(id).name} is ready`);
  store.update(a, { state: 'ready', sha: sha(text), unsupported: [], results: [{
    check: store.step(id).checks![0]!, by: checker.provider, model: checker.name,
    pass: true, reason: 'The comparison stays within the schools in the file.',
  }] });
}
function approve(id: string, why: string) {
  const a = store.project.attempts[id]!, s = store.step(id), { name, provider } = s.checker!;
  store.approve(id, a.sha!, '', undefined, { name, provider, why });
  (store.project.decisions ??= []).push({ at: new Date().toISOString(), on: a.id, step: id, name: s.name, do: 'approved', n: 1, by: name, provider, why });
}
draft(plan, 'Compare the mean change in attendance for the schools that moved and those that kept their schedule. Report the difference in percentage points.');
approve(plan, 'The plan gives every school equal weight and compares the same periods for both groups. This keeps the comparison consistent.');

// Run both fixture programs through the normal analysis pipeline.
process.env.TRELLIS_PYTHON ??= PYTHON;
const first = `import pandas as pd
import matplotlib.pyplot as plt
from trellis import rules, value, figure

rules('Each school has equal weight. Changes are in points.')
data = pd.read_csv('attendance.csv')
data['change'] = data.after - data.before
means = data.groupby('group').change.mean()

value('moved_change', means.moved, 'Mean gain at later starts',
      condition='moved', unit='points')
value('difference', means.moved - means.stayed,
      'Gap between groups', metric='difference',
      condition='moved', baseline='stayed', unit='points')

fig, ax = plt.subplots(figsize=(5, 2), layout='constrained')
ax.barh(['Same start', 'Later start'], [means.stayed, means.moved],
        color=['#734b97', '#297f79'], height=0.58)
ax.set_xlabel('Mean change in attendance (percentage points)')
figure(fig, 'change', 'Attendance rose more at later starts')
`;
const report = `# Attendance

Schools that moved to a later start gained 2.0 points.

The gap between schools that moved and those that stayed was 1.6 points.

![](change.png)

The sample is too small to establish a cause.`;
const agent = (program: string) => ({
  info: async () => { throw new Error('Unexpected model lookup'); }, limits: async () => true,
  ask: async ({ schema, prompt }: { schema: object; prompt: string }) => {
    const fields = JSON.stringify(schema);
    if (fields.includes('"program"')) return { runs: 'in_trellis', packages: '', says: 'Compare the two groups.', program };
    if (fields.includes('"report"')) return { report };
    return { checks: [...prompt.matchAll(/^(check-\d+): /gm)].map(([, id]) => ({ id, pass: true, reason: 'The comparison is descriptive.', quote: '' })) };
  },
});
await new Runner({ claude: agent(first), codex: agent(SECOND) }).start(store, analysis);
const run = store.project.attempts[analysis]!;
assert.equal(run.state, 'ready', run.note);
assert(run.results.every(r => r.pass), JSON.stringify(run.results));
approve(analysis, 'Both programs agree on the mean change and the difference between groups. Both used every row in the attendance file.');
draft(results, `# Attendance rose in both groups

Attendance rose by **2.0 percentage points** at schools that moved to a later start.

The increase was **1.6 percentage points** larger than at schools that kept their schedule.

## Limits of the comparison

The sample is small. Other changes at these schools could explain the difference.`);
approve(results, 'The figures match the analysis. The text explains that changes at individual schools could also account for the difference.');
draft(pick, writeChoice({
  question: 'What should the school board do next?',
  finding: 'Attendance rose more at schools with a later start. The sample is too small to tell why.',
  options: [
    { name: 'Share a brief', what: 'Report the comparison now.', good: 'The board gets a timely update.', risk: 'Readers may infer a cause.' },
    { name: 'Add schools', what: 'Repeat the study with more schools.', good: 'A broader sample tests the pattern.', risk: 'New records take time to collect.' },
    { name: 'Track changes', what: 'Check bus routes and calendars.', good: 'It explores other explanations.', risk: 'Some records may be missing.' },
  ],
  views: [
    { who: writer.name, pick: 'B', why: 'The sample is small.' },
    { who: analyst.name, pick: 'C', why: 'New bus routes might also affect attendance.' },
  ],
}));
writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: store.folder }));
const w = await launch({ ...fakes({ turns: [] }, { turns: [] }).env, TRELLIS_DATA: data, TRELLIS_HOME: data });
try {
  const shot = async (name: string, ready: string) => {
    await w.until(ready);
    await w.run('await document.fonts.ready; await Promise.all([...document.images].map(img => img.decode()))');
    await w.wait(500);
    await w.settle();
    await w.wait(150);
    assert.doesNotMatch(await w.text(), /@example|\/Users\//);
    await w.shot(join(dest, name + '.png'));
    console.log(name);
  };
  await w.resize(1536, 960, 2);
  await w.project();
  await shot('project', "document.querySelector('.weave-legend')");
  await w.click('List');
  await shot('list', "document.querySelector('.step-list')");
  await w.click('Weave');
  await w.until("document.querySelector('.weave-legend')");
  for (const [name, label, selector] of [
    ['experiment', 'Open Analysis', '.nums tbody tr'],
    ['results', 'Open Findings', '.ev'],
    ['choice', 'Open Next step', '.ways'],
    ['decisions', 'Change approval mode', '.pilot tbody tr'],
  ] as const) {
    await w.click(label);
    await shot(name, `document.querySelector('${selector}')`);
    await w.click('Close');
    await w.until("document.querySelector('.goalrow')");
  }
  assert.deepEqual(w.problems, []);
} finally {
  await w.close();
}
