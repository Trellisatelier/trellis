// A browser connects to this Mac. Each page has its own project seat.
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
import { Plain, type DeviceKind, type DeviceLink, type DeviceRoute, type DevicesView } from '../shared/types.ts';
import { Tailscale } from './tailscale.ts';

const exec = promisify(execFile), PORT = 47630, MINUTES = 10, LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml' };
type Saved = { id: string; name: string; hash: string; added: string; seen: string; kind?: DeviceKind; paused?: boolean; lastRoute?: DeviceRoute };
type Way = { how: DeviceRoute; address: string; port: number };
/** One open page on another device. It has its own open project. */
export type Client = { call(name: string, args: unknown[]): Promise<unknown>; /** Takes a file from the device and returns where it is. */ take(name: string, data: Buffer): string; /** Tells the page everything as it is now. */ again(): void; close(): void };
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
  private problem = ''; private name = ''; private watch: NodeJS.Timeout | undefined; private files: Map<string, string> | undefined;
  private busy: Promise<void> = Promise.resolve();

  constructor(o: Options) {
    this.o = o; const file = join(o.folder, 'list.json'); if (existsSync(file)) try { this.list = JSON.parse(readFileSync(file, 'utf8')); } catch { this.list = []; } // a damaged list lets nobody in
    this.tailscale = new Tailscale({ program: o.tailscale, folder: join(o.folder, 'tailscale'), socket: join(this.room, 's'), changed: () => { void this.settle(); this.o.changed(); } });
    if (this.list.length) void this.settle();
  }

  view(): DevicesView {
    const list = this.list.map(({ hash: _, ...d }) => {
      const activeRoutes = [...new Set([...this.pages.values()].filter((p) => p.device === d.id && p.out).map((p) => p.route))];
      return { ...d, kind: d.kind ?? 'computer', paused: !!d.paused, online: activeRoutes.length > 0, activeRoutes };
    });
    const routes = this.ways().map((w) => ({ how: w.how, address: w.address, listening: this.open.has(idOf(w)) }));
    const l = this.link;
    return { list, routes, link: l ? { code: l.code, until: l.until, come: l.come, ways: l.ways } : null, tailscale: this.tailscale.view(), problem: this.problem };
  }

  /** A new link replaces the previous one. */
  async add(): Promise<DevicesView> {
    if (this.link) clearTimeout(this.link.timer);
    const code = Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
    const ttl = MINUTES * 60_000;
    this.link = { code, until: Date.now() + ttl, wrong: 0, come: 'no', ways: [], timer: setTimeout(() => this.stop(), ttl).unref() };
    await this.settle();
    if (this.link?.code === code && !this.open.size) { const why = this.problem || 'This computer is not on a network now. Connect it to one and try again.'; this.stop(); throw new Plain(why); }
    return this.view();
  }

  // Called on the serialized listener queue, including when a route disappears.
  private async offer(ways: Way[]) {
    const link = this.link;
    if (!link) return;
    const seen = new Set<DeviceRoute>();
    link.ways = await Promise.all(ways.filter((w) => !seen.has(w.how) && seen.add(w.how)).map(async (w) => {
      const to = (host: string) => `${w.how === 'network' ? 'https' : 'http'}://${host}${w.port === 80 ? '' : `:${w.port}`}/#${link.code}`;
      const url = to(w.how === 'network' ? this.name : w.address);
      return { how: w.how, url, plain: to(w.address), qr: link.ways.find((old) => old.url === url)?.qr ?? await qr(url) };
    }));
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
    if (want.length && !this.name) this.name = process.env.TRELLIS_NET ? process.env.TRELLIS_NET.split(':')[0]! : `${(await exec('/usr/sbin/scutil', ['--get', 'LocalHostName'])).stdout.trim().toLowerCase()}.local`;
    this.problem = '';
    for (const w of want) if (!this.open.has(idOf(w))) {
      const hear = (q: IncomingMessage, r: ServerResponse) => void this.handle(q, r, w).catch((e) => { if (!(e instanceof Plain)) console.error(e); if (!r.headersSent) r.writeHead(e instanceof Plain ? 413 : 500).end(); });

      const safe = w.how === 'network' ? https.createServer({ ...await this.certificate(), minVersion: 'TLSv1.2' }, hear) : undefined;
      if (this.closed) return;
      const bare = safe ? http.createServer((q, r) => {
        const h = this.hosts(w).find((x) => x === q.headers.host?.toLowerCase());
        r.writeHead(h ? 307 : 421, h ? { location: `https://${h}/` } : {}).end();
      }) : http.createServer(hear);
      const pending = new Set<net.Socket>();
      const s = safe ? net.createServer((c) => {
        c.setTimeout(20_000, () => c.destroy());
        c.once('data', (first) => {
          c.pause(); c.setTimeout(0); c.unshift(first);
          (first[0] === 22 ? safe : bare).emit('connection', c); process.nextTick(() => c.resume());
        });
      }) : bare;
      s.on('connection', (c: net.Socket) => {
        pending.add(c); c.once('close', () => pending.delete(c)); c.on('error', () => {});
        if (w.how === 'tailscale' || process.env.TRELLIS_NET || c.remoteAddress !== w.address) this.came('reached');
      });
      const shut = () => { s.close(); for (const c of pending) c.destroy(); };
      await new Promise<void>((ok) => { s.once('error', (e: NodeJS.ErrnoException) => { this.problem = e.code === 'EADDRINUSE' ? 'Another program, perhaps a second Trellis, uses the connection Trellis needs for devices.' : 'Trellis could not listen for other devices on this network.'; ok(); }); const heard = () => { if (this.closed) shut(); else this.open.set(idOf(w), shut); ok(); }; if (w.how === 'network') s.listen(w.port, w.address, heard); else { const path = join(this.room, 's'); rmSync(path, { force: true }); s.listen(path, heard); } });
    }
    await this.offer(want.filter((w) => this.open.has(idOf(w))));
    if (!this.closed) this.o.changed();
  }
  /** Made once on this computer. A browser warns about it the first time, because no company vouches for it. */
  private async certificate() {
    const key = join(this.o.folder, 'key.pem'), cert = join(this.o.folder, 'certificate.pem'), good = () => { try { return Date.parse(new X509Certificate(readFileSync(cert)).validTo) > Date.now() + 7 * 86_400_000 && existsSync(key); } catch { return false; } };
    if (!good()) { this.folder(); const old = process.umask(0o077); try { await exec('/usr/bin/openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '800', '-subj', '/CN=Trellis', '-addext', `subjectAltName=${/^[\d.]+$/.test(this.name) ? 'IP' : 'DNS'}:${this.name}`, '-addext', 'extendedKeyUsage=serverAuth', '-keyout', key, '-out', cert]); } finally { process.umask(old); } }
    return { key: readFileSync(key), cert: readFileSync(cert) };
  }
  private folder() { mkdirSync(this.o.folder, { recursive: true, mode: 0o700 }); }
  private save() { this.folder(); const f = join(this.o.folder, 'list.json'); writeFileSync(`${f}.new`, JSON.stringify(this.list), { mode: 0o600 }); renameSync(`${f}.new`, f); }

  private hosts(w: Way) { return w.how === 'tailscale' ? this.tailscale.names : [`${this.name}:${w.port}`, `${w.address}:${w.port}`]; }
  /** Shows the person how far the new device has come, so that a network that keeps devices apart is not a riddle. */
  private came(how: 'reached' | 'page') { const l = this.link; if (!l || l.come === how || l.come === 'page') return; l.come = how; this.o.changed(); }
  /** The device this request proves to be. */
  private who(q: IncomingMessage): Saved | undefined {
    const credentials = /(?:^|;\s*)trellis=([\w-]+)\.([\w-]+)(?:;|$)/.exec(q.headers.cookie ?? '');
    if (!credentials) return;
    const d = this.list.find((x) => x.id === credentials[1]);
    if (d && /^[a-f0-9]{64}$/.test(d.hash) && timingSafeEqual(Buffer.from(hashOf(credentials[2]!)), Buffer.from(d.hash))) return d;
  }
  private drop(k: string, p: Page) { clearTimeout(p.gone); this.pages.delete(k); p.out?.end(); p.out = undefined; p.client.close(); }

  private async handle(q: IncomingMessage, r: ServerResponse, w: Way) {
    const path = (q.url ?? '/').split('?')[0]!, host = (q.headers.host ?? '').toLowerCase();
    const send = (status: number, value: unknown, more = {}) => void r.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...more }).end(pack(value));
    r.setHeader('x-content-type-options', 'nosniff'); r.setHeader('referrer-policy', 'no-referrer'); r.setHeader('x-frame-options', 'DENY');
    if (!this.hosts(w).includes(host)) return send(421, {});
    const from = `${w.how === 'network' ? 'https' : 'http'}://${host}`;
    if (q.method !== 'GET' && (q.method !== 'POST' || q.headers.origin?.toLowerCase() !== from)) return send(403, {});
    if (path === '/' && (process.env.TRELLIS_NET || q.socket.remoteAddress !== w.address)) this.came('page');
    if (q.method === 'GET' && !['/me', '/events'].includes(path)) return this.file(path, r);
    if (path === '/join' && q.method === 'POST') {
      let x: { code?: unknown; name?: unknown; kind?: unknown } | null;
      try { x = JSON.parse(String(await body(q, 4096))); } catch { return send(400, {}); }
      const raw = typeof x?.code === 'string' ? x.code : '';
      const said = raw.toUpperCase().replace(/[^A-Z0-9]/g, ''), link = this.link;
      if (!link || link.until <= Date.now() || !timingSafeEqual(Buffer.from(hashOf(said)), Buffer.from(hashOf(link.code)))) {
        if (link && ++link.wrong >= 10) this.stop();
        return send(403, { error: 'This code does not work. It works once, for ten minutes. Make a new one on the computer where Trellis runs.' });
      }
      const id = randomUUID(), secret = randomBytes(32).toString('base64url'), now = new Date().toISOString();
      const kind = x?.kind === 'tablet' ? 'tablet' : x?.kind === 'phone' ? 'phone' : 'computer';
      const name = deviceName(x?.name) || 'A device';
      this.list.push({ id, name, kind, lastRoute: w.how, hash: hashOf(secret), added: now, seen: now });
      this.save(); this.stop();
      return send(201, {}, { 'set-cookie': `trellis=${id}.${secret}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${400 * 86_400}${w.how === 'network' ? '; Secure' : ''}` });
    }
    const device = this.who(q);
    if (!device) return send(401, {});
    if (device.paused) return send(403, { error: 'paused' });
    if (path === '/me') return send(200, { name: device.name });
    const at = String(q.headers['x-trellis-page'] ?? new URLSearchParams(q.url?.split('?')[1]).get('page') ?? '');
    if (!/^[\w-]{8,40}$/.test(at)) return send(400, {});
    const key = `${device.id} ${at}`, page = this.pages.get(key);
    if (path === '/events' && q.method === 'GET') return this.events(w.how, r, device, key);
    if (q.method !== 'POST') return send(404, {});
    if (!page) return send(409, {});
    // A paused or forgotten device can lose its seat while a request is in flight.
    const active = () => this.pages.get(key) === page;
    if (path === '/file') {
      let name = ''; try { name = decodeURIComponent(String(q.headers['x-name'] ?? '')); } catch { return send(400, {}); }
      const data = await body(q, 100_000_000);
      if (!active()) return send(409, {});
      try { return send(200, { value: page.client.take(name, data) }); } catch (e) { if (!(e instanceof Plain)) throw e; return send(200, { error: e.message }); }
    }
    let args: unknown; try { args = JSON.parse(String(await body(q, 5_000_000))); } catch (e) { if (e instanceof Plain) throw e; return send(400, {}); }
    if (!active()) return send(409, {});
    const browserMethod = /^\/api\/([a-zA-Z]+)$/.exec(path)?.[1];
    if (!browserMethod) return send(404, {});
    if (!Array.isArray(args)) return send(400, {});
    const result = await page.client.call(browserMethod, args);
    return active() ? send(200, result) : send(409, {});
  }

  /** What happens is told to the page as it happens. If the connection breaks, the page comes back to the same place. */
  private events(route: DeviceRoute, r: ServerResponse, device: Saved, key: string) {
    let page = this.pages.get(key);
    const fresh = !page;
    if (!page) {
      const mine = [...this.pages].filter(([, p]) => p.device === device.id);
      if (mine.length >= 12) this.drop(...(mine.find(([, p]) => !p.out) ?? mine[0]!));
      const made: Page = {
        route, device: device.id,
        client: this.o.open((channel, value) => { made.out?.write(`event: ${channel}\ndata: ${pack(value)}\n\n`); }),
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
  private file(path: string, r: ServerResponse) {
    this.files ??= new Map(readdirSync(this.o.ui, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => { const full = join(f.parentPath, f.name); return [`/${relative(this.o.ui, full)}`, full]; }));
    const file = this.files.get(path === '/' ? '/index.html' : path); if (!file) return void r.writeHead(404).end();
    r.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': path.startsWith('/assets/') ? 'max-age=31536000, immutable' : 'no-cache' }).end(readFileSync(file));
  }
}

async function body(q: IncomingMessage, most: number): Promise<Buffer> {
  const parts: Buffer[] = []; let n = 0; for await (const x of q) { n += x.length; if (n > most) throw new Plain('This is too large.'); parts.push(x); } return Buffer.concat(parts);
}
