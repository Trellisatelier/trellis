import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import http from 'node:http';
import net from 'node:net';
import { gunzipSync } from 'node:zlib';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { make as makeProject } from './make.ts';
import { Devices, waysFrom } from '../src/main/devices.ts';
import { Plain } from '../src/shared/types.ts';

const PORT = 41000 + (process.pid % 9000), AT = `127.0.0.1:${PORT}`; process.env.TRELLIS_NET = AT;
const dir = mkdtempSync(join(tmpdir(), 'trellis-devices-')), ui = join(dir, 'ui'); mkdirSync(join(ui, 'assets'), { recursive: true }); writeFileSync(join(ui, 'index.html'), '<p>page'); writeFileSync(join(dir, 'secret.txt'), 'secret');
writeFileSync(join(ui, 'assets', 'app.js'), 'app()');
const calls: unknown[] = [], closed: string[] = []; let tells: ((c: string, v: unknown) => void)[] = [];
const project = makeProject(join(dir, 'Example')).view();
project.project.chat.push({ id: 'one', who: 'you', at: new Date().toISOString(), text: 'Selected project only' });
const cards = [{ folder: project.folder, name: project.project.name, note: '', view: project }];
const make = () => new Devices({
  tailscale: join(import.meta.dirname, 'tailscale.cjs'), folder: join(dir, 'devices'), ui, changed() {},
  open: (tell) => {
    tells.push(tell);
    return {
      project: 'project-A',
      async call(name, args) {
        calls.push([name, ...args]);
        return { value: name === 'all' ? cards : name === 'openAt' ? project : new Uint8Array([1, 2]) };
      },
      take(name) { if (name.endsWith('.exe')) throw new Plain('Not this kind.'); return '/here/' + name; },
      again: () => tell('changed', project),
      close: () => closed.push('x'),
    };
  },
});
let d = make(); after(() => d.close());

type Answer = { status: number; text: string; cookie: string; headers: Record<string, unknown> };
const ask = (path: string, o: { native?: boolean; method?: string; body?: string; headers?: Record<string, string> } = {}) => new Promise<Answer>((ok, no) => { const q = https.request(`https://${AT}${path}`, { method: o.method ?? 'GET', rejectUnauthorized: false, agent: false, headers: { ...(o.method === 'POST' && !o.native ? { origin: `https://${AT}` } : {}), ...o.headers } }, (r) => { let text = ''; r.on('data', (x) => { text += x; }); r.on('end', () => ok({ status: r.statusCode!, text, cookie: String(r.headers['set-cookie'] ?? ''), headers: r.headers })); }); q.on('error', no); q.end(o.body); });
const join_ = (code: string, name = 'Phone') => ask('/join', { method: 'POST', body: JSON.stringify({ code, name }) }), cookieOf = (a: Answer) => a.cookie.split(';')[0]!;
/** Listens as a page does. */
const listen = (cookie: string, page: string, native: boolean | 'shared' = false) => new Promise<{ heard: string[]; over: Promise<void>; stop: () => void }>((ok, no) => { const heard: string[] = [], q = https.request(`https://${AT}${native === 'shared' ? '/v1/web' : native ? '/v1' : ''}/events?page=${page}`, { rejectUnauthorized: false, agent: false, headers: native ? { authorization: `Bearer ${cookie}` } : { cookie } }, (r) => { r.on('error', () => {}); r.on('data', (x) => heard.push(String(x))); ok({ heard, over: new Promise((done) => r.on('close', () => done())), stop: () => q.destroy() }); }); q.on('error', no); q.end(); });
const until = async (f: () => boolean) => { for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(f()); };

test('only private addresses are used', () => {
  const a = (address: string, internal = false) => [{ address, internal, family: 'IPv4', netmask: '', mac: '', cidr: null }] as never;
  assert.deepEqual(waysFrom({ lo0: a('127.0.0.1', true), en0: a('192.168.1.5'), en1: a('8.8.8.8'), en2: a('100.70.1.1'), utun3: a('100.101.2.3'), utun4: a('10.8.0.2'), en5: a('172.32.0.1'), en6: a('172.20.0.1') }).map((w) => w.address), ['192.168.1.5', '172.20.0.1']);
});

test('a device is added once with a code, asks for things, and is cut off when removed', async () => {
  await assert.rejects(ask('/'), 'nothing listens before a device is added');
  let v = await d.add(); const code = v.link!.code; assert.match(code, /^[A-Z2-9]{8}$/); assert.equal(v.link!.ways[0]!.url, `https://${AT}/#${code}`); if (process.platform === 'darwin') assert.match(v.link!.ways[0]!.qr, /^data:image\/png;base64,.{100}/);
  const opened = () => d.view().link!.ways[0]!.opened;
  assert.equal(opened(), false);
  const socket = net.connect(PORT, '127.0.0.1');
  socket.end(); await once(socket, 'close');
  assert.equal(opened(), false, 'opening a socket without sending anything is not a device');
  const bare = (host: string) => new Promise<string>((ok, no) => { http.get(`http://${AT}/x`, { agent: false, headers: { host } }, (r) => { r.resume(); ok(`${r.statusCode} ${r.headers.location ?? ''}`); }).on('error', no); });
  assert.equal(await bare(AT), `307 https://${AT}/`); assert.equal(await bare('evil.example'), '421 ');
  assert.equal((await ask('/')).text, '<p>page'); assert.equal((await ask('/')).headers['x-frame-options'], 'DENY');
  assert.equal((await ask('/joining', { method: 'POST', headers: { origin: 'https://evil.example' } })).status, 403);
  assert.equal(opened(), false, 'redirects, link previews and foreign origins do not count');
  assert.equal((await ask('/joining', { method: 'POST' })).status, 204);
  assert.equal(opened(), true);
  assert.deepEqual(d.view().list, [], 'the page is open but no device has paired');
  for (const p of ['/../secret.txt', '/..%2fsecret.txt', '/devices/list.json']) assert.equal((await ask(p)).status, 404, p);
  assert.equal((await ask('/me')).status, 401); assert.equal((await ask('/api/look', { method: 'POST', body: '[]' })).status, 401); assert.equal((await ask('/join', { method: 'POST', body: 'x' })).status, 400);
  assert.equal((await join_('WRONGONE')).status, 403);
  const joined = await join_(` ${code.slice(0, 4).toLowerCase()} ${code.slice(4)}`, 'My\n phone'), cookie = cookieOf(joined); assert.equal(joined.status, 201); assert.match(joined.cookie, /HttpOnly; SameSite=Strict; .*Secure/);
  assert.equal((await join_(code)).status, 403, 'the code works once'); v = d.view(); assert.equal(v.link, null); assert.equal(v.list[0]!.name, 'My phone');
  const saved = readFileSync(join(dir, 'devices', 'list.json'), 'utf8'); assert.ok(!saved.includes(cookie.split('.')[1]!), 'only a hash is kept'); for (const f of ['list.json', 'key.pem']) assert.equal(statSync(join(dir, 'devices', f)).mode & 0o077, 0, f);

  const post = (path: string, page: string, body = '[]', headers = {}) => ask(path, { method: 'POST', body, headers: { cookie, 'x-trellis-page': page, ...headers } });
  assert.equal((await post('/api/look', 'page-one-1')).status, 409, 'a page listens first');
  const one = await listen(cookie, 'page-one-1'), two = await listen(cookie, 'page-two-2'); await until(() => one.heard.join('').includes('"fresh":true')); assert.ok(d.view().list[0]!.online);
  assert.equal((await post('/api/look', 'page-one-1', '["a"]')).text, '{"value":{"$bytes":"AQI="}}'); assert.deepEqual(calls.at(-1), ['look', 'a']);
  tells[0]!('changed', { a: 1 }); await until(() => one.heard.join('').includes('event: changed\ndata: {"a":1}')); assert.ok(!two.heard.join('').includes('changed'), 'each page has its own project');
  assert.equal((await post('/file', 'page-one-1', 'x', { 'x-name': 'My%20data.csv' })).text, '{"value":"/here/My data.csv"}'); assert.match((await post('/file', 'page-one-1', 'x', { 'x-name': 'a.exe' })).text, /Not this kind/);
  // other web pages cannot use the device's sign-in, and another name for this computer is refused
  assert.equal((await post('/api/look', 'page-one-1', '[]', { origin: 'https://evil.example' })).status, 403); assert.equal((await post('/api/look', 'page-one-1', '[]', { host: 'evil.example' })).status, 421); assert.equal((await ask('/api/look', { method: 'POST', body: '[]', headers: { cookie: `${cookie}x`, 'x-trellis-page': 'page-one-1' } })).status, 401);
  // a page that lost its connection comes back to the same place
  one.stop(); await one.over; const back = await listen(cookie, 'page-one-1'); await until(() => back.heard.join('').includes('Selected project only')); assert.ok(back.heard.join('').includes('"fresh":false')); assert.equal(tells.length, 2);
  // after Trellis starts again the device is still known
  d.close(); await back.over; d = make(); await until(() => existsSync(join(dir, 'devices', 'list.json'))); for (let i = 0; i < 100; i++) { if (await ask('/me').then(() => true, () => false)) break; await new Promise((r) => setTimeout(r, 20)); }
  assert.equal((await ask('/me', { headers: { cookie } })).text, '{"name":"My phone"}');
  const last = await listen(cookie, 'page-one-1'); d.remove(d.view().list[0]!.id); await last.over; assert.ok(closed.length >= 3); await until(() => d.view().list.length === 0); await new Promise((r) => setTimeout(r, 50)); await assert.rejects(ask('/me'), 'nothing listens any more');
});

test('a browser can download compressed assets or request the originals', async () => {
  await d.add();
  const path = '/assets/app.js';
  const compressed = await new Promise<Buffer>((ok, no) => {
    https.get(`https://${AT}${path}`, { rejectUnauthorized: false, agent: false, headers: { 'accept-encoding': 'br, gzip' } }, (r) => {
      assert.equal(r.headers['content-encoding'], 'gzip');
      assert.equal(r.headers.vary, 'Accept-Encoding');
      const data: Buffer[] = [];
      r.on('data', (chunk) => data.push(chunk)).on('end', () => ok(Buffer.concat(data)));
    }).on('error', no);
  });
  assert.equal(gunzipSync(compressed).toString(), 'app()');
  assert.equal((await ask(path, { headers: { 'accept-encoding': 'gzip;q=0' } })).text, 'app()');
  d.stop();
});

test('ten wrong codes end the link', async () => {
  const { link } = await d.add(); for (let i = 0; i < 10; i++) assert.equal((await join_('AAAAAAAA').catch(() => ({ status: 403 }))).status, 403); assert.equal(d.view().link, null); await assert.rejects(join_(link!.code));
});

test('over Tailscale a device reaches Trellis through its own Tailscale device, once the person has signed in', async () => {
  const at = join(dir, 'devices', 'tailscale', 'state'), state = () => d.view().tailscale, tail = (host: string) => new Promise<number>((ok, no) => { http.get({ port: Number(readFileSync(join(at, 'port'), 'utf8')), path: '/', agent: false, headers: { host } }, (r) => { r.resume(); ok(r.statusCode!); }).on('error', no); });
  assert.equal(state().state, 'off'); d.tailscale.turn(true); await until(() => state().state === 'sign-in'); assert.equal(state().page, true); assert.equal(d.tailscale.page, 'https://login.tailscale.com/a/stand-in');
  // a link that is open already gets the new way
  assert.deepEqual((await d.add()).link!.ways.map((w) => w.how), ['network']); writeFileSync(join(at, 'signed'), ''); await until(() => d.view().link!.ways.length === 2); const { code, ways } = d.view().link!; assert.equal(ways[1]!.url, `http://100.99.1.2/#${code}`); assert.equal(state().account, 'me@example.org');
  assert.equal((await ask('/joining', { method: 'POST' })).status, 204);
  assert.equal(await tail('100.99.1.2'), 200);
  assert.deepEqual(d.view().link!.ways.map((w) => w.opened), [true, false], 'each route has its own progress');
  assert.equal(await tail(state().name), 200); assert.equal(await tail('evil.example'), 421);
  // without a device or a link nothing answers there either, and it comes back by itself after Trellis starts again
  d.stop(); await new Promise((r) => setTimeout(r, 50)); await assert.rejects(tail('100.99.1.2')); d.close(); d = make(); await until(() => state().state === 'on');
  d.tailscale.signOut(); await until(() => state().state === 'sign-in'); d.tailscale.turn(false); assert.equal(state().state, 'off'); d.close(); d = make(); assert.equal(state().state, 'off');
});

test('iOS has a separate one-use invitation, authenticated project commands, reconnect and immediate access controls', async () => {
  const browser = (await d.add()).link!;
  const link = (await d.add('ios')).link!, url = new URL(link.invitation!.url), fields = new URLSearchParams(url.hash.slice(1));
  assert.equal(url.protocol, 'trellis:'); assert.equal(url.hostname, 'join');
  assert.equal(fields.get('v'), '1'); assert.equal(fields.get('until'), String(link.until));
  assert.deepEqual(fields.getAll('at'), [`https://${AT}`]);
  assert.equal(fields.get('pin'), new X509Certificate(readFileSync(join(dir, 'devices', 'certificate.pem'))).fingerprint256.replaceAll(':', '').toLowerCase());
  assert.equal(fields.get('code'), link.code); assert.equal(link.ways.length, 0);
  assert.equal((await join_(browser.code)).status, 403);
  assert.equal((await join_(link.code)).status, 403);
  assert.equal((await ask('/v1/info')).text, '{"version":1}');
  const post = (path: string, data: unknown, headers = {}) => ask('/v1/' + path, { native: true, method: 'POST', body: JSON.stringify(data), headers: { 'content-type': 'application/json', ...headers } });
  const request = { name: 'Personal iPad', code: link.code, kind: 'tablet' };
  assert.equal((await post('pair', request, { origin: `https://${AT}` })).status, 403);
  assert.equal((await post('pair', request, { cookie: 'a=1' })).status, 403);
  assert.equal((await post('pair', { code: browser.code })).status, 403);
  const joined = await post('pair', request); assert.equal(joined.status, 201); assert.equal(joined.cookie, '');
  const { id, token } = JSON.parse(joined.text); assert.ok(token.startsWith(id + '.'));
  assert.equal((await post('pair', request)).status, 403);
  assert.ok(!readFileSync(join(dir, 'devices', 'list.json'), 'utf8').includes(token.split('.')[1]));
  const page = 'ios-page-1', headers = { authorization: `Bearer ${token}`, 'x-trellis-page': page };
  const me = () => ask('/v1/me', { headers });
  assert.equal((await ask('/me', { headers: { cookie: `trellis=${token}` } })).status, 401);
  assert.equal((await ask('/v1/me', { headers: { authorization: headers.authorization + 'x' } })).status, 401);
  assert.equal((await post('projects', {}, headers)).status, 409);
  const session = await listen(token, page, true);
  await until(() => session.heard.join('').includes('"fresh":true'));
  const info = d.view().list.find((x) => x.id === id)!;
  assert.equal(info.kind, 'tablet'); assert.equal(info.client, 'ios'); assert.deepEqual(info.activeRoutes, ['network']);
  const count = calls.length;
  assert.ok(JSON.parse((await me()).text).features.includes('workspace'));
  assert.ok(JSON.parse((await me()).text).features.includes('web-ui-v1'));
  assert.equal((await post('web/api/start', [], headers)).status, 409, 'the compact stream does not authorize a shared page');
  assert.equal((await post('web/api/start', [], { ...headers, cookie: 'a=1' })).status, 403);
  assert.equal((await post('web/api/start', [], { ...headers, origin: 'https://' + AT })).status, 403);
  assert.equal((await ask('/v1/web/events', { headers: { 'x-trellis-page': page } })).status, 401);
  assert.equal((await post('file', {}, headers)).status, 415);
  const binary = { 'content-type': 'application/octet-stream', 'x-name': 'sample.txt' };
  assert.equal((await ask('/v1/file', { native: true, method: 'POST', headers: binary, body: 'x' })).status, 401);
  assert.equal((await ask('/v1/file', { native: true, method: 'POST', headers: { ...headers, ...binary }, body: 'x' })).status, 200);
  assert.equal((await post('create', { text: 'Study', how: 'unknown', files: [] }, headers)).status, 400);
  assert.equal((await post('give', { project: 'project-A', id: 'one', text: 'x', files: ['sample.txt'] }, headers)).status, 400);
  for (const path of ['history', 'approval', 'extend', 'files', 'hush', 'give', 'decide', 'amend', 'retry', 'discard', 'revise', 'evidence', 'pages']) {
    assert.equal((await post(path, { id: 'one', sha: 'abc', text: 'x', which: 'draft' }, headers)).status, 400);
  }
  for (const path of ['editDevice', 'devices', 'api/removeDevice', 'approve', 'run', 'stop', 'message']) assert.equal((await post(path, {}, headers)).status, 400);
  assert.equal((await post('message', { text: 'Missing project' }, headers)).status, 400);
  assert.equal((await post('stop', { project: 'project-B', id: null }, headers)).status, 409);
  assert.equal((await post('text', { project: 'project-A', id: 'one', which: 'folder' }, headers)).status, 400);
  assert.equal(calls.length, count);
  for (const [path, data, expected] of [
    ['text', { id: 'one', which: 'draft' }, ['read', 'one', 'draft']],
    ['text', { id: 'one', which: '2' }, ['read', 'one', 2]],
    ['projects', {}, ['all']], ['open', { folder: 'Example' }, ['openAt', 'Example']],
    ['message', { text: 'Review' }, ['say', 'Review', null]], ['run', { ids: ['one'] }, ['go', ['one']]],
    ['approve', { id: 'one', sha: 'draft', reason: '' }, ['approve', 'one', 'draft', '', null]],
    ['stop', { id: null }, ['stop', null]],
  ] as const) {
    assert.equal((await post(path, { ...data, project: 'project-A' }, headers)).status, 200);
    assert.deepEqual(calls.at(-1), expected);
  }
  const summary = JSON.parse((await post('projects', {}, headers)).text).value[0].view;
  assert.deepEqual(summary.project.chat, []);
  assert.deepEqual(summary.states, project.states);
  assert.equal(summary.project.events, undefined);
  assert.equal(summary.approval, undefined);
  assert.equal(summary.project.decisions, undefined);
  assert.equal(summary.project.attempts.one, undefined);
  const detail = JSON.parse((await post('open', { folder: 'Example' }, headers)).text).value;
  assert.equal(detail.project.chat[0].text, 'Selected project only');
  assert.equal(detail.project.coordinator, undefined);
  assert.equal(detail.project.events, undefined);
  assert.equal(detail.project.decisions, undefined);
  assert.equal(detail.approval.ai, false);
  const tell = tells.at(-1)!;
  tell('talk', { text: 'Overview conversation' });
  tell('all', cards);
  tell('changed', project);
  tell('changed', null);
  await until(() => session.heard.join('').includes('event: changed\ndata: null'));
  const stream = session.heard.join('');
  assert.ok(!stream.includes('Overview conversation'));
  assert.ok(stream.includes(JSON.stringify(summary)));
  assert.ok(stream.includes(JSON.stringify(detail)));
  session.stop(); await session.over;
  const back = await listen(token, page, true);
  await until(() => back.heard.join('').includes('"fresh":false'));
  const keep = await d.add(); // leave a second listener user while testing paused responses
  assert.equal((await post('pair', { code: keep.link!.code })).status, 403);
  const web = await join_(keep.link!.code);
  assert.equal(web.status, 201);
  assert.equal((await ask('/v1/me', { headers: { authorization: 'Bearer ' + cookieOf(web).slice(8) } })).status, 401);
  d.edit(id, { name: ' Travel\n tablet ' }); assert.equal(JSON.parse((await me()).text).name, 'Travel tablet');
  assert.throws(() => d.edit(id, { name: ' ' }), Plain);
  const shared = await listen(token, page, 'shared');
  await until(() => shared.heard.join('').includes('"fresh":true'));
  tells.at(-1)!('talk', { text: 'Overview conversation' });
  await until(() => shared.heard.join('').includes('Overview conversation'));
  assert.equal((await ask('/v1/web/file', { native: true, method: 'POST', headers: { ...headers, ...binary }, body: 'x' })).status, 200);
  d.edit(id, { paused: true }); await Promise.all([back.over, shared.over]);
  assert.ok(shared.heard.join('').includes('paused'));
  assert.equal((await post('web/api/start', [], headers)).status, 403);
  assert.ok(back.heard.join('').includes('paused')); assert.equal((await me()).status, 403);
  d.close(); d = make(); await until(() => d.view().routes.some((r) => r.listening));
  assert.equal((await me()).status, 403); d.edit(id, { paused: false });
  assert.equal(JSON.parse((await me()).text).name, 'Travel tablet');
  assert.equal((await post('projects', {}, headers)).status, 409);
  assert.equal((await post('web/api/start', [], headers)).status, 409);
  const resumed = await listen(token, page, 'shared');
  await until(() => resumed.heard.join('').includes('"fresh":true'));
  d.remove(id); await resumed.over;
  assert.ok(resumed.heard.join('').includes('removed'));
  assert.equal((await post('web/api/start', [], headers)).status, 401);
  assert.equal((await me()).status, 401);
  d.remove(d.view().list[0]!.id);
});

test('native routes react to Tailscale appearing and disappearing, and require TLS on the tunnel', async () => {
  const at = join(dir, 'devices', 'tailscale', 'state');
  d.tailscale.turn(true); await until(() => d.view().tailscale.state === 'sign-in');
  await d.add('ios');
  const routes = () => new URLSearchParams(new URL(d.view().link!.invitation!.url).hash.slice(1)).getAll('at');
  writeFileSync(join(at, 'signed'), ''); await until(() => routes().length === 2);
  assert.deepEqual(routes(), [`https://${AT}`, 'https://100.99.1.2:80']);
  const info = (secure: boolean) => new Promise<number>((resolve, reject) => {
    const options = { hostname: '127.0.0.1', port: Number(readFileSync(join(at, 'port'), 'utf8')), path: '/v1/info', headers: { host: '100.99.1.2:80' }, agent: false as const, rejectUnauthorized: false };
    (secure ? https : http).get(options, (r) => { r.resume(); resolve(r.statusCode!); }).on('error', reject);
  });
  assert.equal(await info(false), 403); assert.equal(await info(true), 200);
  d.tailscale.turn(false); await until(() => routes().length === 1); d.stop();
});

test('existing browser records without client metadata remain usable and can be paused', async () => {
  const web = await join_((await d.add()).link!.code, 'Old browser'), cookie = cookieOf(web);
  d.close();
  const file = join(dir, 'devices', 'list.json');
  const [{ id, name, hash, added, seen }] = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, JSON.stringify([{ id, name, hash, added, seen }]));
  d = make();
  await until(() => d.view().routes.some((r) => r.listening));
  assert.equal((await ask('/me', { headers: { cookie } })).status, 200);
  assert.equal(d.view().list[0]!.client, 'browser');
  d.edit(id, { paused: true });
  await until(() => !d.view().routes.some((r) => r.listening));
  await assert.rejects(ask('/me', { headers: { cookie } }));
  d.edit(id, { paused: false });
  await until(() => d.view().routes.some((r) => r.listening));
  assert.equal((await ask('/me', { headers: { cookie } })).status, 200);
  d.remove(id);
});
