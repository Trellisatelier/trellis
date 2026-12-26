// Exercise the real Mac UI, device server and project store together, without a model provider.
import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import type { IncomingMessage } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { sha } from '../src/engine/project.ts';
import { make } from './make.ts';
import { fakes } from './fakes.ts';
import { launch } from './window.ts';

test('native companion pairs from Settings and approves only the open project’s reviewed draft', { timeout: 45_000 }, async () => {
  const data = mkdtempSync(join(tmpdir(), 'trellis-companion-'));
  const at = '127.0.0.1:' + (20000 + process.pid % 9000);
  const school = make(join(data, 'School')), grant = make(join(data, 'Grant'), [], {}, 'Apply for a grant');
  const text = 'Attendance rose.\n', attempt = school.begin('report');
  writeFileSync(join(school.attemptDir(attempt), 'Report.md'), text);
  school.update(attempt, { state: 'ready', sha: sha(text), results: [] });
  const recent = [school, grant].map(({ project, folder }) => ({ id: project.id, folder, name: project.name }));
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: grant.folder, recent }));
  const w = await launch({ ...fakes({ turns: [] }).env, TRELLIS_DATA: data, TRELLIS_NET: at });
  let stream: IncomingMessage | undefined;
  try {
    await w.project();
    await w.click('Settings');
    await w.click('Devices');
    await w.until("document.querySelector('[data-setting-id=devices-add] button')");
    await w.click('Add a device');
    await w.until("document.querySelector('.pair-top button:enabled')");
    await w.click('iOS app (preview)');
    await w.until("document.querySelector('.pair img.companion-qr')?.naturalWidth > 0");
    assert.ok(await w.run("return document.querySelector('.companion-qr').clientWidth >= 240"), 'the QR must stay large enough to scan');
    const link = await w.run('return (await window.trellis.devices()).link.invitation.url');
    const fields = new URLSearchParams(new URL(link).hash.slice(1));
    const ca = readFileSync(join(data, 'devices', 'certificate.pem'));
    assert.equal(fields.get('pin'), new X509Certificate(ca).fingerprint256.replaceAll(':', '').toLowerCase());
    assert.deepEqual(fields.getAll('at'), ['https://' + at]);

    const headers: Record<string, string> = { 'content-type': 'application/json', 'x-trellis-page': 'ipad-test' };
    const post = async (path: string, body: unknown, expected = 200) => {
      const req = https.request('https://' + at + '/v1/' + path, { ca, headers, method: 'POST', agent: false });
      const reply = once(req, 'response');
      req.end(JSON.stringify(body));
      const [res] = await reply as [IncomingMessage];
      let result = '';
      for await (const chunk of res) result += chunk;
      assert.equal(res.statusCode, expected, path);
      return JSON.parse(result);
    };
    const paired = await post('pair', { code: fields.get('code'), name: 'Review iPad', kind: 'tablet' }, 201);
    headers.authorization = 'Bearer ' + paired.token;
    const events = https.get('https://' + at + '/v1/events', { headers, ca, agent: false });
    [stream] = await once(events, 'response') as [IncomingMessage];
    assert.equal(stream.statusCode, 200);
    const [hello] = await once(stream, 'data');
    assert.match(String(hello), /event: hello/);
    stream.resume();
    await w.until("document.querySelector('.devs')?.innerText.includes('Review iPad')");
    assert.equal((await post('projects', {})).value.length, 2);
    const { value: view } = await post('open', { folder: school.folder });
    const step = { project: view.project.id, id: 'report' };
    assert.equal(step.project, school.project.id);
    assert.equal(view.states.report, 'needs-you');
    const draft = await post('text', { ...step, which: 'draft' });
    assert.equal(draft.value, text);
    const approve = { ...step, sha: sha(draft.value), reason: '' };
    await post('open', { folder: grant.folder });
    await post('approve', approve, 409);
    await post('open', { folder: school.folder });
    assert.ok((await post('approve', { ...approve, sha: sha('different') })).error);
    assert.deepEqual(await post('approve', approve), {});
    assert.equal((await post('text', { ...step, which: '1' })).value, text);
    assert.equal(readFileSync(join(school.folder, 'steps/Report.md'), 'utf8'), text);
    await w.click('Remove Review iPad');
    await w.click('Remove Review iPad');
    await w.until("!document.querySelector('.devs')");
    assert.deepEqual(w.problems, []);
  } finally {
    stream?.destroy();
    await w.close();
    rmSync(data, { recursive: true, force: true });
  }
});
