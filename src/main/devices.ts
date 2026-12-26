// A browser or native companion connects to this Mac. Each page has its own project seat.
// The rules come from Infinitary: nothing listens until a device is added, a link works once and for ten minutes, a device
// proves itself with a secret of its own, and removing it cuts it off at once.
// On the local network the connection is encrypted with a certificate made here. Over Tailscale it is encrypted by Tailscale,
// and reaches this program through a private socket.
import { execFile } from 'node:child_process';
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual, X509Certificate } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { extname, join, relative } from 'node:path';
import { promisify } from 'node:util';
import { gzipSync } from 'node:zlib';
import { Plain, type Choice, type Project, type DeviceClient, type DeviceKind, type DeviceLink, type DeviceRoute, type DevicesView } from '../shared/types.ts';
import { command, companionHistory, companionValue, invitation, version } from './companion.ts';
import { Tailscale } from './tailscale.ts';

const exec = promisify(execFile), PORT = 47630, MINUTES = 10, LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml' };
type Saved = { id: string; name: string; hash: string; added: string; seen: string; client?: DeviceClient; kind?: DeviceKind; paused?: boolean; lastRoute?: DeviceRoute };
type Way = { how: DeviceRoute; address: string; port: number };
/** One open page on another device. It has its own open project. */
export type Client = { readonly project?: string; readonly current?: Project; readonly coordinator?: Choice; call(name: string, args: unknown[]): Promise<{ value?: unknown; error?: string }>; /** Takes a file from the device and returns where it is. */ take(name: string, data: Buffer): string; /** Tells the page everything as it is now. */ again(): void; close(): void };
type Page = { client: Client; device: string; route: DeviceRoute; out?: ServerResponse | undefined; gone?: NodeJS.Timeout };
type Options = { folder: string; /** Trellis's own Tailscale program. */ tailscale: string; /** The built window. */ ui: string; open: (tell: (channel: string, value: unknown) => void) => Client; changed: () => void };

const hashOf = (s: string) => createHash('sha256').update(s).digest('hex');
const deviceName = (name: unknown) => typeof name === 'string' ? name.replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 40) : '';
const pack = (x: unknown) => JSON.stringify(x, (_k, v) => (v instanceof Uint8Array ? { $bytes: Buffer.from(v).toString('base64') } : v?.type === 'Buffer' && Array.isArray(v.data) ? { $bytes: Buffer.from(v.data).toString('base64') } : v)) ?? 'null';

/** Where other devices can reach this computer: the private addresses of its networks. */
export function waysFrom(all: ReturnType<typeof networkInterfaces>, port = PORT): Way[] {
  return Object.entries(all).flatMap(([name, list]) => (list ?? []).flatMap((a): Way[] => {
    if (a.family !== 'IPv4' || a.internal) return [];
    return !/^(utun|ipsec|ppp|bridge|vmnet)/.test(name) && /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(a.address) ? [{ how: 'network', address: a.address, port }] : [];
  }));
}

/** A picture of the link for the camera, drawn by macOS. */
async function qr(text: string): Promise<string> {
  const js = `ObjC.import('CoreImage');ObjC.import('AppKit');function run(){const data=$.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;const f=$.CIFilter.filterWithName('CIQRCodeGenerator');f.setValueForKey(data,'inputMessage');f.setValueForKey('M','inputCorrectionLevel');return ObjC.unwrap($.NSBitmapImageRep.alloc.initWithCIImage(f.outputImage).representationUsingTypeProperties(4,$()).base64EncodedStringWithOptions(0))}`;
  // Keep the single-use credential out of process listings.
  const draw = exec('/usr/bin/osascript', ['-l', 'JavaScript', '-e', js], { timeout: 10_000 });
  draw.child.stdin?.on('error', () => {}).end(text);
  return draw.then((r) => `data:image/png;base64,${r.stdout.trim()}`, () => ''); // the link and the code still work without it
}

const idOf = (w: Way) => (w.how === 'tailscale' ? w.how : w.address);

export class Devices {
  readonly tailscale: Tailscale; private readonly room = mkdtempSync(join(tmpdir(), 'trellis-net-')); // only this user account can open what is in it
  private readonly o: Options; private list: Saved[] = []; private readonly pages = new Map<string, Page>(); private readonly open = new Map<string, () => void>();
  private link?: DeviceLink & { wrong: number; timer: NodeJS.Timeout };
  private closed = false;
  private identity?: { key: Buffer; cert: Buffer; pin: string };
  private problem = ''; private name = ''; private watch: NodeJS.Timeout | undefined; private files: Map<string, string> | undefined;
  private readonly compressed = new Map<string, Buffer>();
  private busy: Promise<void> = Promise.resolve();

  constructor(o: Options) {
    this.o = o; const file = join(o.folder, 'list.json'); if (existsSync(file)) try { this.list = JSON.parse(readFileSync(file, 'utf8')); } catch { this.list = []; } // a damaged list lets nobody in
    this.tailscale = new Tailscale({ program: o.tailscale, folder: join(o.folder, 'tailscale'), socket: join(this.room, 's'), changed: () => { void this.settle(); this.o.changed(); } });
    if (this.list.length) void this.settle();
  }

  view(): DevicesView {
    const list = this.list.map(({ hash: _, ...d }) => {
      const activeRoutes = [...new Set([...this.pages.values()].filter((p) => p.device === d.id && p.out).map((p) => p.route))];
      return { ...d, client: d.client ?? 'browser', kind: d.kind ?? 'computer', paused: !!d.paused, online: activeRoutes.length > 0, activeRoutes };
    });
    const routes = this.ways().map((w) => ({ how: w.how, address: w.address, listening: this.open.has(idOf(w)) }));
    const l = this.link;
    return { list, routes, link: l ? { client: l.client, code: l.code, until: l.until, ways: l.ways, invitation: l.invitation } : null, tailscale: this.tailscale.view(), problem: this.problem };
  }

  /** An invitation can be redeemed only by the selected client. Switching replaces it. */
  async add(client: DeviceClient = 'browser'): Promise<DevicesView> {
    if (this.link) clearTimeout(this.link.timer);
    const code = client === 'ios' ? randomBytes(32).toString('base64url') : Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
    const ttl = MINUTES * 60_000;
    this.link = { client, code, until: Date.now() + ttl, wrong: 0, ways: [], timer: setTimeout(() => this.stop(), ttl).unref() };
    await this.settle();
    if (this.link?.code === code && !this.open.size) { const why = this.problem || 'This computer is not on a network now. Connect it to one and try again.'; this.stop(); throw new Plain(why); }
    return this.view();
  }

  // Called on the serialized listener queue, including when a route disappears.
  private async offer(ways: Way[]) {
    const link = this.link;
    if (!link) return;
    if (link.client === 'ios') {
      const url = ways.length && this.identity ? invitation(this.routes(ways), this.identity.pin, link.code, link.until) : '';
      if (url !== link.invitation?.url) link.invitation = url ? { url, qr: await qr(url) } : undefined;
      return;
    }
    // A .local name may resolve to IPv6 or require multicast DNS. Share the exact
    // IPv4 listener in the QR and clipboard, keeping the name for returning browsers.
    link.ways = await Promise.all([...Map.groupBy(ways, (w) => w.how)].map(async ([how, group]) => {
      const origins = group.map((w) => how === 'network' ? `https://${w.address}:${w.port}` : `http://${w.address}`);
      if (how === 'network' && this.name) origins.push(`https://${this.name}:${group[0]!.port}`);
      const url = `${origins[0]}/#${link.code}`, old = link.ways.find((w) => w.url === url);
      return { how, url, alternatives: [...new Set(origins)].slice(1), qr: old?.qr ?? await qr(url), opened: old?.opened ?? false };
    }));
  }
  private routes(ways = this.ways().filter((w) => this.open.has(idOf(w)))) {
    return [...new Set(ways.flatMap((w) => (w.how === 'network' && this.name ? [this.name, w.address] : [w.address]).map((host) => `https://${host}:${w.port}`)))];
  }
  stop() { if (!this.link) return; clearTimeout(this.link.timer); this.link = undefined; void this.settle(); this.o.changed(); }

  edit(id: string, change: { name: string } | { paused: boolean }) {
    const device = this.list.find((x) => x.id === id);
    if (!device) throw new Plain('This device was removed.');
    if ('name' in change) {
      const name = deviceName(change.name);
      if (!name) throw new Plain('Enter a name for this device.');
      device.name = name;
    } else {
      if (change.paused && [...this.pages.values()].some((p) => p.device === id && p.out)) device.seen = new Date().toISOString();
      device.paused = change.paused;
      if (device.paused) this.disconnect(id, 'paused');
      void this.settle();
    }
    this.save(); this.o.changed();
  }
  private disconnect(id: string, reason: 'paused' | 'removed') {
    for (const [k, p] of this.pages) if (p.device === id) {
      p.out?.write(`event: access\ndata: ${JSON.stringify({ reason })}\n\n`);
      this.drop(k, p);
    }
  }
  remove(id: string) {
    this.list = this.list.filter((d) => d.id !== id);
    this.save();
    this.disconnect(id, 'removed');
    void this.settle(); this.o.changed();
  }
  close() { this.closed = true; clearTimeout(this.link?.timer); this.link = undefined; clearInterval(this.watch); for (const [k, p] of this.pages) this.drop(k, p); for (const shut of this.open.values()) shut(); this.open.clear(); this.tailscale.close(); rmSync(this.room, { recursive: true, force: true }); }
  get inUse() { return [...this.pages.values()].some((p) => p.out); }

  private ways(): Way[] { const test = /^([\d.]+):(\d+)$/.exec(process.env.TRELLIS_NET ?? ''); const far = this.tailscale.address; return [...(test ? [{ how: 'network' as const, address: test[1]!, port: Number(test[2]) }] : waysFrom(networkInterfaces())), ...(far ? [{ how: 'tailscale' as const, address: far, port: 80 }] : [])]; }
  /** Listens where this computer is now, and only while there is someone to listen for. */
  private settle(): Promise<void> { return (this.busy = this.busy.then(() => this.settleNow()).catch((e) => { console.error(e); this.problem = 'Trellis could not get ready for other devices. Try again.'; })); }
  private async settleNow() {
    if (this.closed) return;
    const on = this.list.some((d) => !d.paused) || !!this.link, want = on ? this.ways() : [];
    if (on) this.watch ??= setInterval(() => { const now = this.ways().map(idOf); if (now.length !== this.open.size || now.some((a) => !this.open.has(a))) void this.settle(); }, 15_000).unref(); else { clearInterval(this.watch); this.watch = undefined; }
    for (const [a, shut] of this.open) if (!want.some((w) => idOf(w) === a)) { this.open.delete(a); shut(); }
    if (want.length && !this.name) {
      const local = process.env.TRELLIS_NET ? '' : await exec('/usr/sbin/scutil', ['--get', 'LocalHostName'], { timeout: 1500 })
        .then(({ stdout }) => stdout.trim().toLowerCase(), () => '');
      this.name = local ? `${local}.local` : '';
    }
    this.problem = '';
    for (const w of want) if (!this.open.has(idOf(w))) {
      const hear = (q: IncomingMessage, r: ServerResponse) => void this.handle(q, r, w).catch((e) => { if (!(e instanceof Plain)) console.error(e); if (!r.headersSent) r.writeHead(e instanceof Plain ? 413 : 500).end(); });

      // The Tailscale helper forwards raw TCP. Native clients use pinned TLS there too,
      // while existing browsers keep using HTTP inside the private tunnel.
      this.identity ??= await this.certificate(want);
      if (this.closed) return;
      const { key, cert } = this.identity;
      const safe = https.createServer({ key, cert, minVersion: 'TLSv1.2' }, hear);
      const bare = w.how === 'tailscale' ? http.createServer(hear) : http.createServer((q, r) => {
        const h = this.hosts(w).find((x) => x === q.headers.host?.toLowerCase());
        r.writeHead(h ? 307 : 421, h ? { location: `https://${h}/` } : {}).end();
      });
      const pending = new Set<net.Socket>();
      const s = net.createServer((c) => {
        pending.add(c); c.once('close', () => pending.delete(c)); c.on('error', () => {});
        c.setTimeout(20_000, () => c.destroy());
        c.once('data', (first) => {
          c.pause(); c.setTimeout(0); c.unshift(first);
          (first[0] === 22 ? safe : bare).emit('connection', c); process.nextTick(() => c.resume());
        });
      });
      const shut = () => { s.close(); for (const c of pending) c.destroy(); };
      await new Promise<void>((ok) => { s.once('error', (e: NodeJS.ErrnoException) => { this.problem = e.code === 'EADDRINUSE' ? 'Another program, perhaps a second Trellis, uses the connection Trellis needs for devices.' : 'Trellis could not listen for other devices on this network.'; ok(); }); const heard = () => { if (this.closed) shut(); else this.open.set(idOf(w), shut); ok(); }; if (w.how === 'network') s.listen(w.port, w.address, heard); else { const path = join(this.room, 's'); rmSync(path, { force: true }); s.listen(path, heard); } });
    }
    await this.offer(want.filter((w) => this.open.has(idOf(w))));
    if (!this.closed) this.o.changed();
  }
  /** Made once on this computer. A browser warns about it the first time, because no company vouches for it. */
  private async certificate(ways: Way[]) {
    const key = join(this.o.folder, 'key.pem'), cert = join(this.o.folder, 'certificate.pem');
    const addresses = ways.filter((w) => w.how === 'network').map((w) => w.address);
    const good = () => {
      try {
        const current = new X509Certificate(readFileSync(cert));
        // Upgrade name-only certificates before first pairing. Never rotate a
        // paired Mac's identity on an address change (the companion pins it).
        return existsSync(key) && Date.parse(current.validTo) > Date.now() + 7 * 86_400_000 &&
          (this.list.length > 0 || addresses.every((address) => current.checkIP(address)));
      } catch { return false; }
    };
    if (!good()) {
      const names = new Set(addresses.map((ip) => `IP:${ip}`));
      if (this.name) names.add(`DNS:${this.name}`);
      if (!names.size) names.add(`IP:${ways[0]!.address}`);
      this.folder();
      const old = process.umask(0o077);
      try {
        await exec('/usr/bin/openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '800', '-subj', '/CN=Trellis',
          '-addext', `subjectAltName=${[...names].join(',')}`, '-addext', 'extendedKeyUsage=serverAuth', '-keyout', key, '-out', cert]);
      } finally { process.umask(old); }
    }
    const pem = readFileSync(cert);
    return { key: readFileSync(key), cert: pem, pin: new X509Certificate(pem).fingerprint256.replaceAll(':', '').toLowerCase() };
  }
  private folder() { mkdirSync(this.o.folder, { recursive: true, mode: 0o700 }); }
  private save() { this.folder(); const f = join(this.o.folder, 'list.json'); writeFileSync(`${f}.new`, JSON.stringify(this.list), { mode: 0o600 }); renameSync(`${f}.new`, f); }

  private hosts(w: Way) { return w.how === 'tailscale' ? this.tailscale.names : [this.name, w.address].filter(Boolean).map((host) => `${host}:${w.port}`); }
  private fromAnotherDevice(w: Way, peer: string | undefined) {
    if (w.how === 'tailscale') return true; // forwarded through the helper's private socket
    if (!peer) return false;
    if (process.env.TRELLIS_NET && peer === '127.0.0.1') return true; // simulated phone
    return !Object.values(networkInterfaces()).some((list) => list?.some((a) => a.address === peer));
  }
  /** The device this request proves to be. */
  private who(q: IncomingMessage, client: DeviceClient): Saved | undefined {
    const credentials = client === 'ios'
      ? /^Bearer ([\w-]+)\.([\w-]+)$/.exec(q.headers.authorization ?? '')
      : /(?:^|;\s*)trellis=([\w-]+)\.([\w-]+)(?:;|$)/.exec(q.headers.cookie ?? '');
    if (!credentials) return;
    const d = this.list.find((x) => x.id === credentials[1] && (x.client ?? 'browser') === client);
    if (d && /^[a-f0-9]{64}$/.test(d.hash) && timingSafeEqual(Buffer.from(hashOf(credentials[2]!)), Buffer.from(d.hash))) return d;
  }
  private drop(k: string, p: Page) { clearTimeout(p.gone); this.pages.delete(k); p.out?.end(); p.out = undefined; p.client.close(); }

  private async handle(q: IncomingMessage, r: ServerResponse, w: Way) {
    const path = (q.url ?? '/').split('?')[0]!, host = (q.headers.host ?? '').toLowerCase();
    const native = path.startsWith('/v1/'), client = native ? 'ios' : 'browser';
    // The bundled iOS renderer uses browser-shaped payloads over the pinned native connection.
    // Keep its seats separate from the original companion, even with the same device and page ID.
    const shared = path.startsWith('/v1/web/'), compact = native && !shared;
    const upload = path === '/file' || path === '/v1/file' || path === '/v1/web/file';
    const send = (status: number, value: unknown, more = {}) => void r.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...more }).end(pack(value));
    r.setHeader('x-content-type-options', 'nosniff'); r.setHeader('referrer-policy', 'no-referrer'); r.setHeader('x-frame-options', 'DENY');
    const hosts = this.hosts(w).map((h) => native && w.how === 'tailscale' ? `${h}:80` : h);
    if (!hosts.includes(host)) return send(421, {});
    if (q.method !== 'GET' && q.method !== 'POST') return send(405, {});
    if (native) {
      // Native requests never carry ambient browser credentials, even on the private tunnel.
      if (!('encrypted' in q.socket && q.socket.encrypted) || q.headers.origin !== undefined || q.headers.cookie !== undefined) return send(403, {});
      if (path === '/v1/info' && q.method === 'GET') return send(200, { version });
      if (upload) {
        if (q.headers['content-type'] !== 'application/octet-stream') return send(415, {});
      } else if (q.method === 'POST' && !/^application\/json(?:;|$)/i.test(q.headers['content-type'] ?? '')) return send(415, {});
    } else {
      const from = `${w.how === 'network' ? 'https' : 'http'}://${host}`;
      if (q.method === 'POST' && q.headers.origin?.toLowerCase() !== from) return send(403, {});
      // Only the rendered pairing form reports this. TCP probes, link previews,
      // certificate checks and returning signed-in browsers never reach this step.
      if (path === '/joining' && q.method === 'POST') {
        const way = this.link?.ways.find((x) => x.how === w.how);
        if (way && !way.opened && this.fromAnotherDevice(w, q.socket.remoteAddress) && !this.who(q, 'browser')) {
          way.opened = true;
          this.o.changed();
        }
        return void r.writeHead(204).end();
      }
      if (q.method === 'GET' && !['/me', '/events'].includes(path)) return this.file(path, q, r);
    }
    if (path === (native ? '/v1/pair' : '/join') && q.method === 'POST') {
      let x: { code?: unknown; name?: unknown; kind?: unknown } | null;
      try { x = JSON.parse(String(await body(q, 4096))); } catch { return send(400, {}); }
      const raw = typeof x?.code === 'string' ? x.code : '';
      const said = native ? raw : raw.toUpperCase().replace(/[^A-Z0-9]/g, ''), link = this.link;
      if (!link || link.client !== client || link.until <= Date.now() || !timingSafeEqual(Buffer.from(hashOf(said)), Buffer.from(hashOf(link.code)))) {
        if (link?.client === client && ++link.wrong >= 10) this.stop();
        return send(403, { error: 'This code does not work. It works once, for ten minutes. Make a new one on the computer where Trellis runs.' });
      }
      const id = randomUUID(), secret = randomBytes(32).toString('base64url'), now = new Date().toISOString();
      const kind = x?.kind === 'tablet' ? 'tablet' : native || x?.kind === 'phone' ? 'phone' : 'computer';
      const name = deviceName(x?.name) || 'A device';
      this.list.push({ id, name, kind, client, lastRoute: w.how, hash: hashOf(secret), added: now, seen: now });
      this.save(); this.stop();
      if (native) return send(201, { version, id, name, token: `${id}.${secret}`, routes: this.routes() });
      return send(201, {}, { 'set-cookie': `trellis=${id}.${secret}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${400 * 86_400}${w.how === 'network' ? '; Secure' : ''}` });
    }
    const device = this.who(q, client);
    if (!device) return send(401, {});
    if (device.paused) return send(403, { error: 'paused' });
    if (q.method === 'GET' && path === (native ? '/v1/me' : '/me')) return send(200, native ? { version, features: ['workspace', 'web-ui-v1'], id: device.id, name: device.name, routes: this.routes() } : { name: device.name });
    const at = String(q.headers['x-trellis-page'] ?? new URLSearchParams(q.url?.split('?')[1]).get('page') ?? '');
    if (!/^[\w-]{8,40}$/.test(at)) return send(400, {});
    const key = `${device.id} ${shared ? 'web ' : ''}${at}`, page = this.pages.get(key);
    if (path === (shared ? '/v1/web/events' : native ? '/v1/events' : '/events') && q.method === 'GET') return this.events(w.how, r, device, key, compact);
    if (q.method !== 'POST') return send(404, {});
    if (!page) return send(409, {});
    // A paused or forgotten device can lose its seat while a request is in flight.
    const active = () => this.pages.get(key) === page;
    if (upload) {
      let name = ''; try { name = decodeURIComponent(String(q.headers['x-name'] ?? '')); } catch { return send(400, {}); }
      const data = await body(q, native ? 50_000_000 : 100_000_000);
      if (!active()) return send(409, {});
      try { return send(200, { value: page.client.take(name, data) }); } catch (e) { if (!(e instanceof Plain)) throw e; return send(200, { error: e.message }); }
    }
    let args: unknown; try { args = JSON.parse(String(await body(q, 5_000_000))); } catch (e) { if (e instanceof Plain) throw e; return send(400, {}); }
    if (!active()) return send(409, {});
    const browserMethod = /^\/api\/([a-zA-Z]+)$/.exec(shared ? path.slice('/v1/web'.length) : path)?.[1];
    if (!compact && !browserMethod) return send(404, {});
    const call = compact ? command(path, args) : browserMethod && Array.isArray(args) && { method: browserMethod, args };
    if (!call) return send(400, { error: 'Unknown command or invalid fields.' });
    if ('project' in call && call.project !== page.client.project) return send(409, {});
    if ('matches' in call && call.matches && (!page.client.current || !call.matches(page.client.current))) return send(409, {});
    if (compact && call.method === 'history') {
      const current = page.client.current;
      return current ? send(200, { value: companionHistory(current) }) : send(409, {});
    }
    if (compact && call.method === 'create') {
      const coordinator = page.client.coordinator;
      if (!coordinator) return send(200, { error: 'Connect models from two companies in Settings on your Mac first.' });
      call.args[0] = { ...call.args[0] as object, coordinator };
    }
    const result = await page.client.call(call.method, call.args);
    if (!active()) return send(409, {});
    if (compact && !result.error && (call.method === 'all' || call.method === 'openAt' || call.method === 'create')) {
      return send(200, { value: companionValue(call.method === 'all' ? 'all' : 'changed', result.value) });
    }
    return send(200, result);
  }

  /** What happens is told to the page as it happens. If the connection breaks, the page comes back to the same place. */
  private events(route: DeviceRoute, r: ServerResponse, device: Saved, key: string, compact: boolean) {
    let page = this.pages.get(key);
    const fresh = !page;
    if (!page) {
      const mine = [...this.pages].filter(([, p]) => p.device === device.id);
      if (mine.length >= 12) this.drop(...(mine.find(([, p]) => !p.out) ?? mine[0]!));
      const made: Page = {
        route, device: device.id,
        client: this.o.open((channel, value) => {
          if (!made.out) return;
          const payload = compact ? companionValue(channel, value) : value;
          if (payload !== undefined) made.out.write(`event: ${channel}\ndata: ${pack(payload)}\n\n`);
        }),
      };
      page = made;
      this.pages.set(key, made);
    }
    const p = page;
    clearTimeout(p.gone);
    p.out?.end();
    p.out = r;
    p.route = device.lastRoute = route;
    device.seen = new Date().toISOString();
    this.save();
    r.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
    r.write(`event: hello\ndata: ${JSON.stringify({ fresh })}\n\n`);
    if (!fresh) p.client.again();
    const beat = setInterval(() => r.write(':\n\n'), 20_000);
    r.on('close', () => {
      clearInterval(beat);
      if (p.out !== r) return; // already replaced or revoked
      p.out = undefined;
      device.seen = new Date().toISOString();
      device.lastRoute = route;
      try { this.save(); } catch (error) { console.error(error); }
      p.gone = setTimeout(() => this.drop(key, p), 10 * 60_000).unref();
      this.o.changed();
    });
    this.o.changed();
  }

  /** Only the files of the built window. They hold nothing about the person. */
  private file(path: string, q: IncomingMessage, r: ServerResponse) {
    this.files ??= new Map(readdirSync(this.o.ui, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => { const full = join(f.parentPath, f.name); return [`/${relative(this.o.ui, full)}`, full]; }));
    const file = this.files.get(path === '/' ? '/index.html' : path); if (!file) return void r.writeHead(404).end();
    // Only immutable public assets are compressed, never session responses.
    let bytes: Buffer;
    if (path.startsWith('/assets/') && /\.(js|css)$/.test(path) && q.headers['accept-encoding']?.split(',').some((value) => value.trim() === 'gzip')) {
      bytes = this.compressed.get(file) ?? gzipSync(readFileSync(file), { level: 3 });
      this.compressed.set(file, bytes);
      r.setHeader('content-encoding', 'gzip');
    } else bytes = readFileSync(file);
    r.writeHead(200, { vary: 'Accept-Encoding', 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': path.startsWith('/assets/') ? 'max-age=31536000, immutable' : 'no-cache' }).end(bytes);
  }
}

async function body(q: IncomingMessage, most: number): Promise<Buffer> {
  const parts: Buffer[] = []; let n = 0; for await (const x of q) { n += x.length; if (n > most) throw new Plain('This is too large.'); parts.push(x); } return Buffer.concat(parts);
}
