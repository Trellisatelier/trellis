// Smoke test with the real Mac app, fake model providers and an isolated simulator bundle.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sha } from '../../src/engine/project.ts';
import { make, REPORT } from '../make.ts';
import { fakes } from '../fakes.ts';
import { launch } from '../window.ts';

const [app, ...devices] = process.argv.slice(2);
assert.ok(app && devices.length, 'Specify a simulator Trellis.app and at least one booted device ID');
const data = mkdtempSync(join(tmpdir(), 'trellis-simulator-'));
const school = make(join(data, 'School')), grant = make(join(data, 'Grant'), [], {}, 'Apply for a grant');
const attempt = school.begin('report');
writeFileSync(join(school.attemptDir(attempt), 'Report.md'), REPORT);
school.update(attempt, { state: 'ready', sha: sha(REPORT), results: [{ check: 'Evidence', by: 'program', pass: true, reason: 'Verified' }] });
const recent = [school, grant].map(({ project, folder }) => ({ id: project.id, folder, name: project.name }));
writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: school.folder, recent }));
const w = await launch({ ...fakes({ turns: [] }).env, TRELLIS_DATA: data, TRELLIS_HOME: join(data, 'projects'), TRELLIS_NET: '127.0.0.1:' + (24000 + process.pid % 8000) });
try {
  await w.project();
  for (const [index, device] of devices.entries()) {
    const invitation = await w.run('return (await window.trellis.addDevice("ios")).link.invitation.url');
    execFileSync('xcrun', ['simctl', 'install', device, app]);
    execFileSync('xcrun', ['simctl', 'launch', '--terminate-running-process', device, 'org.trellis.sim.workspacetest'], {
      env: { ...process.env, SIMCTL_CHILD_TRELLIS_TEST_INVITATION: invitation },
    });
    await w.until('(await window.trellis.devices()).list.filter(d => d.activeRoutes.length).length > ' + index, 30000);
    console.log('Connected', device);
  }
  await w.wait(6500);
  for (const device of devices) {
    const path = join(process.env.TRELLIS_SHOTS ?? tmpdir(), device + '.png');
    execFileSync('xcrun', ['simctl', 'io', device, 'screenshot', path]);
  }
  assert.deepEqual(w.problems, []);
  if (process.env.TRELLIS_HOLD) await w.wait(Number(process.env.TRELLIS_HOLD));
} finally {
  await w.close();
  rmSync(data, { recursive: true, force: true });
}
