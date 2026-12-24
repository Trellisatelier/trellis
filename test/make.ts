// A project with one step called Report, for tests.
import { join } from 'node:path';
import { Store } from '../src/engine/project.ts';
import type { Choice, StepSettings } from '../src/shared/types.ts';

export const claude: Choice = { provider: 'claude', model: 'claude-test-1', name: 'Claude Test 1', effort: 'low' }, codex: Choice = { provider: 'codex', model: 'gpt-test-1', name: 'Codex Test 1', effort: 'low' };
export const step = (more: Partial<StepSettings> = {}): StepSettings => ({ name: 'Report', goal: 'Answer the question.', checks: ['No claim goes further than the data'], needs: ['question'], worker: claude, checker: codex, minutes: 5, tries: 2, auto: false, format: 'md', ...more });

export function make(folder: string, files: string[] = [], more: Partial<StepSettings> = {}, question = 'Did attendance change?') {
  const s = Store.create({ folder, name: question.slice(0, 109), question, files, coordinator: claude });
  s.change([{ do: 'add', id: 'report', set: step({ needs: s.project.steps.map((x) => x.id), ...more }) }]);
  return s;
}

/** A small real PDF, one entry for each page, with one line of text for each line. */
export function pdf(pages: string[]): Buffer {
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}]>>`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>'];
  pages.forEach((p, i) => { const s = `BT /F 14 Tf 60 720 Td 20 TL ${p.split('\n').map((l) => `(${l.replace(/[\\()]/g, '\\$&')}) '`).join(' ')} ET`; objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F 3 0 R>>>>/Contents ${5 + i * 2} 0 R>>`, `<</Length ${s.length}>>stream\n${s}\nendstream`); });
  let out = '%PDF-1.4\n'; const at = objects.map((o, i) => { const n = out.length; out += `${i + 1} 0 obj${o}endobj\n`; return n; }), x = out.length;
  return Buffer.from(`${out}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`, 'latin1');
}

/** A short paper that passes every check of a program, if Smith-2020.pdf says these words. */
export const PAPER = String.raw`\documentclass{article}
\usepackage{booktabs,hyperref}
\title{Later starts and attendance}\author{}\date{}
% file smith2020 = Smith-2020.pdf
\begin{document}\maketitle
\section{Result}
A study of ten schools found that ${'``'}Attendance rose by \emph{1.8 points}''~\cite{smith2020}.
\begin{thebibliography}{9}
\bibitem{smith2020} A. Smith. \emph{School start times}. 2020.
\end{thebibliography}
\end{document}
`;

/** Tests keep their own Python here, made once, so they change nothing outside this folder. */
export const PYTHON = join(import.meta.dirname, '../node_modules/.cache/trellis-python');
export const DATA = 'school,group,before,after\nAdams,moved,90.0,92.0\nBaker,moved,91.0,93.5\nClark,moved,89.5,91.0\nDrew,stayed,90.0,90.5\nEllis,stayed,92.0,92.0\nFord,stayed,91.0,91.7\n';
/** Two programs that calculate the same two numbers in different ways. The first also draws a figure. */
export const FIRST = `import pandas as pd, matplotlib.pyplot as plt
from trellis import rules, value, figure
# %% Read the data
# Every row is used. The change is after minus before, in percentage points.
rules('All rows of attendance.csv are used. A change is after minus before, in percentage points.')
d = pd.read_csv('attendance.csv'); d['change'] = d.after - d.before
# %% Compare the two groups
# The mean change of the schools that moved, minus the mean change of those that stayed.
m = d.groupby('group').change.mean()
value('moved_change', m['moved'], 'Mean change in rows with group = moved', metric='change', unit='points', condition='moved')
value('difference', m['moved'] - m['stayed'], 'moved_change minus the same mean for group = stayed', metric='difference', unit='points', condition='moved', baseline='stayed')
# %% Draw the result
# One bar for each group shows its mean change.
fig, ax = plt.subplots(figsize=(5, 3)); ax.bar(m.index, m.values, color=['#2f6f8f', '#b9853b']); ax.set_ylabel('Change in attendance (points)')
figure(fig, 'change', 'Mean change in attendance by group')
`;
export const SECOND = `import csv
from trellis import value
rows = list(csv.DictReader(open('attendance.csv')))
mean = lambda g: (lambda x: sum(x) / len(x))([float(r['after']) - float(r['before']) for r in rows if r['group'] == g])
value('moved_change', mean('moved'), 'mean change of moved'); value('difference', mean('moved') - mean('stayed'), 'difference')
`;
export const REPORT = `# Attendance\n\nAttendance rose by 2.0 points in the schools that moved, 1.6 points more than in the others.\n\n![](change.png)\n\nSix schools are too few to be sure.`;
