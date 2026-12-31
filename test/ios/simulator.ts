// Smoke test with the real Mac app, fake model providers and an isolated simulator bundle.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sha } from '../../src/engine/project.ts';
import { make, pdf, REPORT } from '../make.ts';
import { fakes } from '../fakes.ts';
import { launch } from '../window.ts';

const [app, ...devices] = process.argv.slice(2);
assert.ok(app && devices.length, 'Specify a simulator Trellis.app and at least one booted device ID');
const data = mkdtempSync(join(tmpdir(), 'trellis-simulator-'));
const paper = process.env.TRELLIS_TEST_PDF === '1';
const school = make(join(data, 'School'), [], paper ? { format: 'tex', checker: null } : {}), grant = make(join(data, 'Grant'), [], {}, 'Apply for a grant');
const attempt = school.begin('report');
const text = paper ? '\\documentclass{article}\n\\begin{document}\n\\section{Aim}\nCompare school schedules.\n\\section{Results}\nAttendance changed.\n\\end{document}' : REPORT;
writeFileSync(join(school.attemptDir(attempt), school.step('report').file), text);
if (paper) school.keepPdf(attempt, pdf(['Aim\nCompare school schedules.', 'Results\nAttendance changed.']));
school.update(attempt, { state: 'ready', sha: sha(text), results: [{ check: 'Evidence', by: 'program', pass: true, reason: 'Verified' }] });
const recent = [school, grant].map(({ project, folder }) => ({ id: project.id, folder, name: project.name }));
writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: school.folder, recent }));
const checks: string[] = [];
const w = await launch({ ...fakes({ turns: [] }).env, TRELLIS_DATA: data, TRELLIS_HOME: join(data, 'projects'), TRELLIS_NET: '127.0.0.1:' + (24000 + process.pid % 8000) });
try {
  await w.project();
  for (const [index, device] of devices.entries()) {
    const invitation = await w.run('return (await window.trellis.addDevice("ios")).link.invitation.url');
    execFileSync('xcrun', ['simctl', 'install', device, app]);
    if (paper) {
      const container = execFileSync('xcrun', ['simctl', 'get_app_container', device, 'org.trellis.sim.workspacetest', 'data'], { encoding: 'utf8' }).trim();
      const result = join(container, 'tmp', 'pdf-smoke.txt');
      rmSync(result, { force: true });
      checks.push(result);
    }
    execFileSync('xcrun', ['simctl', 'launch', '--terminate-running-process', device, 'org.trellis.sim.workspacetest'], {
      env: { ...process.env, SIMCTL_CHILD_TRELLIS_TEST_INVITATION: invitation, SIMCTL_CHILD_TRELLIS_TEST_PDF: paper ? '1' : '0' },
    });
    await w.until('(await window.trellis.devices()).list.filter(d => d.activeRoutes.length).length > ' + index, 30000);
    console.log('Connected', device);
  }
  if (paper) {
    for (let i = 0; i < 120 && !checks.every((file) => existsSync(file)); i++) await w.wait(250);
  } else await w.wait(6500);
  for (const device of devices) {
    const path = join(process.env.TRELLIS_SHOTS ?? tmpdir(), device + '.png');
    execFileSync('xcrun', ['simctl', 'io', device, 'screenshot', path]);
  }
  for (const file of checks) assert.equal(existsSync(file) ? readFileSync(file, 'utf8') : 'No PDF response', 'ok');
  assert.deepEqual(w.problems, []);
  if (process.env.TRELLIS_HOLD) await w.wait(Number(process.env.TRELLIS_HOLD));
} finally {
  await w.close();
  rmSync(data, { recursive: true, force: true });
}
