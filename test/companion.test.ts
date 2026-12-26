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
  const w = await launch({ ...fakes({ turns: [{ ms: 5_000, write: { 'Report.md': 'Grant draft.' } }] }).env, TRELLIS_DATA: data, TRELLIS_HOME: join(data, 'projects'), TRELLIS_NET: at });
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

    // A shared renderer and the original companion can use the same page ID independently.
    await post('web/api/start', [], 409);
    const shared = https.get('https://' + at + '/v1/web/events', { headers, ca, agent: false });
    const [web] = await once(shared, 'response') as [IncomingMessage];
    assert.equal(web.statusCode, 200);
    let messages = '';
    web.on('data', (chunk) => { messages += chunk; });
    try {
      const start = (await post('web/api/start', [])).value;
      assert.equal(start.view.folder, grant.folder);
      assert.ok(start.agents.length);
      assert.equal((await post('web/api/all', [])).value.length, 2);
      assert.equal((await post('web/api/openAt', [school.folder])).value.project.id, school.project.id);
      assert.equal((await post('web/api/read', ['report', 'draft'])).value, text);
      for (const method of ['devices', 'addDevice', 'pickFolder', 'connect', 'constructor']) {
        assert.match((await post('web/api/' + method, [])).error, /only be done at the computer/);
      }
      await post('web/api/all', {}, 400);
      await post('web/file', {}, 415);
      assert.match(messages, /event: ready/);
    } finally { web.destroy(); }

    assert.equal((await post('projects', {})).value.length, 2);
    const { value: view } = await post('open', { folder: school.folder });
    const step = { project: view.project.id, id: 'report' };
    assert.equal(step.project, school.project.id);
    assert.equal(view.states.report, 'needs-you');
    const draft = await post('text', { ...step, which: 'draft' });
    assert.equal(draft.value, text);
    const approve = { ...step, sha: sha(draft.value), reason: '' };
    for (const path of ['revise', 'retry', 'discard']) await post(path, { ...step, text: 'Explain', sha: 'obsolete' }, 409);
    assert.ok((await post('evidence', { ...approve, which: 'draft' })).value.blocks.length);
    const grantView = (await post('open', { folder: grant.folder })).value;
    await post('approve', approve, 409);
    await post('history', { project: step.project }, 409);
    await post('approval', { project: step.project, ai: true, sha: view.approval.sha }, 409);

    // The same step ID exists in both projects. A time extension targets a specific try and deadline.
    const grantID = grantView.project.id;
    assert.deepEqual(await post('run', { project: grantID, ids: ['report'] }), {});
    const active = (await post('open', { folder: grant.folder })).value;
    const { id: attemptID, until } = active.project.attempts.report;
    assert.ok(active.inProgress && until > Date.now());
    const extension = { project: grantID, id: 'report', attempt: attemptID, until };
    await post('extend', { ...extension, attempt: 'old' }, 409);
    assert.deepEqual(await post('extend', extension), {});
    await post('extend', extension, 409);
    const later = (await post('open', { folder: grant.folder })).value;
    assert.equal(later.project.attempts.report.until, until + 30 * 60_000);
    assert.deepEqual(await post('stop', { project: grantID, id: 'report' }), {});
    const logged = (await post('history', { project: grantID })).value;
    assert.ok(logged.events.some((e: { what: string }) => e.what.includes('30 more minutes')));
    assert.equal(logged.steps, undefined);
    await post('open', { folder: school.folder });
    assert.ok((await post('approve', { ...approve, sha: sha('different') })).error);
    assert.deepEqual(await post('approve', approve), {});
    assert.equal((await post('text', { ...step, which: '1' })).value, text);
    assert.equal(readFileSync(join(school.folder, 'steps/Report.md'), 'utf8'), text);
    // Enabling delegation can start new work. An older confirmation must never enable it again.
    const schoolID = school.project.id;
    const openSchool = async () => (await post('open', { folder: school.folder })).value;
    const enable = { project: schoolID, ai: true, sha: (await openSchool()).approval.sha };
    await post('approval', { ...enable, ai: 'yes' }, 400);
    await post('approval', { ...enable, sha: view.approval.sha }, 409);
    assert.deepEqual(await post('approval', enable), {});
    await post('approval', enable, 409);
    await post('stop', { project: schoolID, id: null });
    const stopped = await openSchool();
    assert.equal(stopped.flying, false);
    assert.equal(stopped.approval.ai, true);
    assert.ok(stopped.approval.models.length);
    assert.deepEqual(await post('approval', { project: schoolID, ai: false, sha: stopped.approval.sha }), {});
    await post('approval', enable, 409);
    assert.equal((await openSchool()).approval.ai, false);
    // Upload via the same authenticated seat, then start from a template using only the Mac defaults.
    const req = https.request('https://' + at + '/v1/file', { ca, method: 'POST', agent: false,
      headers: { ...headers, 'x-name': encodeURIComponent('Study notes.md'), 'content-type': 'application/octet-stream' } });
    const reply = once(req, 'response');
    req.end('Two groups of schools.');
    const [res] = await reply as [IncomingMessage];
    assert.equal(res.statusCode, 200);
    let uploaded = '';
    for await (const chunk of res) uploaded += chunk;
    const file = JSON.parse(uploaded).value;
    assert.ok(file?.endsWith('Study notes.md'));
    const start = { text: 'Compare attendance', how: 'paper', files: [file] };
    assert.ok((await post('create', { ...start, files: [school.folder] })).error);
    const created = await post('create', start);
    assert.ok(created.value, created.error);
    const project = created.value.project.id;
    assert.notEqual(project, school.project.id);
    assert.equal(created.value.project.coordinator, undefined);
    assert.equal(created.value.project.steps.length, 2);
    const proposal = created.value.project.chat.at(-1);
    const plan = { project, id: proposal.id, sha: proposal.plan.sha };
    const item = proposal.plan.steps.find((s: { change: string; kind: string }) => s.change === 'New' && s.kind === 'agent');
    assert.ok(item.goal && item.needs.length);
    await post('files', { project: school.project.id, files: [file] }, 409);
    await post('decide', { ...plan, answer: 'yes' }, 400);
    assert.deepEqual(await post('amend', { ...plan, step: item.id, text: 'Use the two groups as a comparison.' }), {});
    await post('decide', { ...plan, answer: 'approve' }, 409);
    const updated = (await post('open', { folder: created.value.folder })).value.project.chat.at(-1).plan;
    assert.notEqual(updated.sha, plan.sha);
    assert.deepEqual(await post('decide', { ...plan, sha: updated.sha, answer: 'approve' }), {});
    const approved = (await post('open', { folder: created.value.folder })).value;
    assert.equal(approved.hasPlan, false);
    assert.ok(approved.project.steps.some((s: { goal: string }) => s.goal === 'Use the two groups as a comparison.'));
    const input = approved.project.steps.find((s: { id: string }) => approved.states[s.id] === 'your-turn');
    assert.ok(input.starts);
    assert.deepEqual(await post('give', { project, id: input.id, text: 'Use this Mac.' }), {});
    assert.equal((await post('text', { project, id: input.id, which: '1' })).value, 'Use this Mac.\n');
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
