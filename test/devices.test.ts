import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { Devices, waysFrom } from '../src/main/devices.ts';
import { Plain } from '../src/shared/types.ts';

const PORT = 41000 + (process.pid % 9000), AT = `127.0.0.1:${PORT}`; process.env.TRELLIS_NET = AT;
const dir = mkdtempSync(join(tmpdir(), 'trellis-devices-')), ui = join(dir, 'ui'); mkdirSync(join(ui, 'assets'), { recursive: true }); writeFileSync(join(ui, 'index.html'), '<p>page'); writeFileSync(join(dir, 'secret.txt'), 'secret');
const calls: unknown[] = [], closed: string[] = []; let tells: ((c: string, v: unknown) => void)[] = [];
const make = () => new Devices({ tailscale: join(import.meta.dirname, 'tailscale.cjs'), folder: join(dir, 'devices'), ui, changed: () => {}, open: (tell) => { tells.push(tell); return { call: async (name, args) => { calls.push([name, ...args]); return { value: new Uint8Array([1, 2]) }; }, take: (name) => { if (name.endsWith('.exe')) throw new Plain('Not this kind.'); return `/here/${name}`; }, again: () => tell('changed', 'again'), close: () => closed.push('x') }; } });
let d = make(); after(() => d.close());

type Answer = { status: number; text: string; cookie: string; headers: Record<string, unknown> };
const ask = (path: string, o: { method?: string; body?: string; headers?: Record<string, string> } = {}) => new Promise<Answer>((ok, no) => { const q = https.request(`https://${AT}${path}`, { method: o.method ?? 'GET', rejectUnauthorized: false, agent: false, headers: { ...(o.method === 'POST' ? { origin: `https://${AT}` } : {}), ...o.headers } }, (r) => { let text = ''; r.on('data', (x) => { text += x; }); r.on('end', () => ok({ status: r.statusCode!, text, cookie: String(r.headers['set-cookie'] ?? ''), headers: r.headers })); }); q.on('error', no); q.end(o.body); });
const join_ = (code: string, name = 'Phone') => ask('/join', { method: 'POST', body: JSON.stringify({ code, name }) }), cookieOf = (a: Answer) => a.cookie.split(';')[0]!;
/** Listens as a page does. */
const listen = (cookie: string, page: string) => new Promise<{ heard: string[]; over: Promise<void>; stop: () => void }>((ok, no) => { const heard: string[] = [], q = https.request(`https://${AT}/events?page=${page}`, { rejectUnauthorized: false, agent: false, headers: { cookie } }, (r) => { r.on('error', () => {}); r.on('data', (x) => heard.push(String(x))); ok({ heard, over: new Promise((done) => r.on('close', () => done())), stop: () => q.destroy() }); }); q.on('error', no); q.end(); });
const until = async (f: () => boolean) => { for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(f()); };

test('only private addresses are used', () => {
  const a = (address: string, internal = false) => [{ address, internal, family: 'IPv4', netmask: '', mac: '', cidr: null }] as never;
  assert.deepEqual(waysFrom({ lo0: a('127.0.0.1', true), en0: a('192.168.1.5'), en1: a('8.8.8.8'), en2: a('100.70.1.1'), utun3: a('100.101.2.3'), utun4: a('10.8.0.2'), en5: a('172.32.0.1'), en6: a('172.20.0.1') }).map((w) => w.address), ['192.168.1.5', '172.20.0.1']);
});

test('a device is added once with a code, asks for things, and is cut off when removed', async () => {
  await assert.rejects(ask('/'), 'nothing listens before a device is added');
  let v = await d.add(); const code = v.link!.code; assert.match(code, /^[A-Z2-9]{8}$/); assert.equal(v.link!.ways[0]!.url, `https://${AT}/#${code}`); if (process.platform === 'darwin') assert.match(v.link!.ways[0]!.qr, /^data:image\/png;base64,.{100}/);
  assert.equal(d.view().link!.come, 'no'); const bare = (host: string) => new Promise<string>((ok, no) => { http.get(`http://${AT}/x`, { agent: false, headers: { host } }, (r) => { r.resume(); ok(`${r.statusCode} ${r.headers.location ?? ''}`); }).on('error', no); }); assert.equal(await bare(AT), `307 https://${AT}/`); assert.equal(await bare('evil.example'), '421 '); assert.equal(d.view().link!.come, 'reached');
  assert.equal((await ask('/')).text, '<p>page'); assert.equal(d.view().link!.come, 'page'); assert.equal((await ask('/')).headers['x-frame-options'], 'DENY');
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
  one.stop(); await one.over; const back = await listen(cookie, 'page-one-1'); await until(() => back.heard.join('').includes('again')); assert.ok(back.heard.join('').includes('"fresh":false')); assert.equal(tells.length, 2);
  // after Trellis starts again the device is still known
  d.close(); await back.over; d = make(); await until(() => existsSync(join(dir, 'devices', 'list.json'))); for (let i = 0; i < 100; i++) { if (await ask('/me').then(() => true, () => false)) break; await new Promise((r) => setTimeout(r, 20)); }
  assert.equal((await ask('/me', { headers: { cookie } })).text, '{"name":"My phone"}');
  const last = await listen(cookie, 'page-one-1'); d.remove(d.view().list[0]!.id); await last.over; assert.ok(closed.length >= 3); await until(() => d.view().list.length === 0); await new Promise((r) => setTimeout(r, 50)); await assert.rejects(ask('/me'), 'nothing listens any more');
});

test('ten wrong codes end the link', async () => {
  const { link } = await d.add(); for (let i = 0; i < 10; i++) assert.equal((await join_('AAAAAAAA').catch(() => ({ status: 403 }))).status, 403); assert.equal(d.view().link, null); await assert.rejects(join_(link!.code));
});

test('over Tailscale a device reaches Trellis through its own Tailscale device, once the person has signed in', async () => {
  const at = join(dir, 'devices', 'tailscale', 'state'), state = () => d.view().tailscale, tail = (host: string) => new Promise<number>((ok, no) => { http.get({ port: Number(readFileSync(join(at, 'port'), 'utf8')), path: '/', agent: false, headers: { host } }, (r) => { r.resume(); ok(r.statusCode!); }).on('error', no); });
  assert.equal(state().state, 'off'); d.tailscale.turn(true); await until(() => state().state === 'sign-in'); assert.equal(state().page, true); assert.equal(d.tailscale.page, 'https://login.tailscale.com/a/stand-in');
  // a link that is open already gets the new way
  assert.deepEqual((await d.add()).link!.ways.map((w) => w.how), ['network']); writeFileSync(join(at, 'signed'), ''); await until(() => d.view().link!.ways.length === 2); const { code, ways } = d.view().link!; assert.equal(ways[1]!.url, `http://100.99.1.2/#${code}`); assert.equal(state().account, 'me@example.org');
  assert.equal(await tail('100.99.1.2'), 200); assert.equal(await tail(state().name), 200); assert.equal(await tail('evil.example'), 421);
  // without a device or a link nothing answers there either, and it comes back by itself after Trellis starts again
  d.stop(); await new Promise((r) => setTimeout(r, 50)); await assert.rejects(tail('100.99.1.2')); d.close(); d = make(); await until(() => state().state === 'on');
  d.tailscale.signOut(); await until(() => state().state === 'sign-in'); d.tailscale.turn(false); assert.equal(state().state, 'off'); d.close(); d = make(); assert.equal(state().state, 'off');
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
  assert.equal(d.view().list[0]!.paused, false);
  d.edit(id, { paused: true });
  await until(() => !d.view().routes.some((r) => r.listening));
  await assert.rejects(ask('/me', { headers: { cookie } }));
  d.edit(id, { paused: false });
  await until(() => d.view().routes.some((r) => r.listening));
  assert.equal((await ask('/me', { headers: { cookie } })).status, 200);
  d.remove(id);
});
