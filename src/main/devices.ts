// Other devices of the person: a phone, a tablet or another computer opens Trellis in its browser and works with this one.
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
import { Plain, type DevicesView } from '../shared/types.ts';
import { Tailscale } from './tailscale.ts';

const exec = promisify(execFile), PORT = 47630, MINUTES = 10, LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml' };
type Saved = { id: string; name: string; hash: string; added: string; seen: string };
type Way = { how: 'network' | 'tailscale'; address: string; port: number };
/** One open page on another device. It has its own open project. */
export type Client = { call(name: string, args: unknown[]): Promise<unknown>; /** Takes a file from the device and returns where it is. */ take(name: string, data: Buffer): string; /** Tells the page everything as it is now. */ again(): void; close(): void };
type Page = { client: Client; device: string; out?: ServerResponse | undefined; gone?: NodeJS.Timeout };
type Options = { folder: string; /** Trellis's own Tailscale program. */ tailscale: string; /** The built window. */ ui: string; open: (tell: (channel: string, value: unknown) => void) => Client; changed: () => void };

const hashOf = (s: string) => createHash('sha256').update(s).digest('hex');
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
  const js = `ObjC.import('CoreImage');ObjC.import('AppKit');function run(a){const f=$.CIFilter.filterWithName('CIQRCodeGenerator');f.setValueForKey($(a[0]).dataUsingEncoding(4),'inputMessage');f.setValueForKey('M','inputCorrectionLevel');return ObjC.unwrap($.NSBitmapImageRep.alloc.initWithCIImage(f.outputImage).representationUsingTypeProperties(4,$()).base64EncodedStringWithOptions(0))}`;
  return exec('/usr/bin/osascript', ['-l', 'JavaScript', '-e', js, text], { timeout: 10_000 }).then((r) => `data:image/png;base64,${r.stdout.trim()}`, () => ''); // the link and the code still work without it
}

const idOf = (w: Way) => (w.how === 'tailscale' ? w.how : w.address);

export class Devices {
  readonly tailscale: Tailscale; private readonly room = mkdtempSync(join(tmpdir(), 'trellis-net-')); // only this user account can open what is in it
  private readonly o: Options; private list: Saved[] = []; private readonly pages = new Map<string, Page>(); private readonly open = new Map<string, () => void>();
  private link: { code: string; until: number; wrong: number; come: 'no' | 'reached' | 'page'; timer: NodeJS.Timeout; ways: { how: Way['how']; url: string; plain: string; qr: string }[] } | undefined;
  private problem = ''; private name = ''; private watch: NodeJS.Timeout | undefined; private files: Map<string, string> | undefined;
  private busy: Promise<void> = Promise.resolve();

  constructor(o: Options) {
    this.o = o; const file = join(o.folder, 'list.json'); if (existsSync(file)) try { this.list = JSON.parse(readFileSync(file, 'utf8')); } catch { this.list = []; } // a damaged list lets nobody in
    this.tailscale = new Tailscale({ program: o.tailscale, folder: join(o.folder, 'tailscale'), socket: join(this.room, 's'), changed: () => { void this.settle(); this.o.changed(); } });
    if (this.list.length) void this.settle();
  }

  view(): DevicesView {
    return { list: this.list.map(({ hash: _, ...d }) => ({ ...d, online: [...this.pages.values()].some((p) => p.device === d.id && p.out) })), link: this.link ? { code: this.link.code, until: this.link.until, come: this.link.come, ways: this.link.ways } : null, tailscale: this.tailscale.view(), problem: this.problem };
  }

  /** Makes a link that adds one device. An earlier link stops working. */
  async add(): Promise<DevicesView> {
    this.stop(); const code = Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
    this.link = { code, until: Date.now() + MINUTES * 60_000, wrong: 0, come: 'no', ways: [], timer: setTimeout(() => this.stop(), MINUTES * 60_000) }; this.link.timer.unref();
    await this.settle();
    if (!this.open.size) { const why = this.problem || 'This computer is not on a network now. Connect it to one and try again.'; this.stop(); throw new Plain(why); }
    await this.offer(); this.o.changed(); return this.view();
  }
  /** Writes down how the open link can be reached now. */
  private async offer() {
    const link = this.link; if (!link) return;
    const seen = new Set<string>(), ways = this.ways().filter((w) => this.open.has(idOf(w)) && !seen.has(w.how) && seen.add(w.how)); // one of each kind is enough
    link.ways = await Promise.all(ways.map(async (w) => { const to = (host: string) => `${w.how === 'network' ? 'https' : 'http'}://${host}${w.port === 80 ? '' : `:${w.port}`}/#${link.code}`, url = to(w.how === 'network' ? this.name : w.address); return { how: w.how, url, plain: to(w.address), qr: await qr(url) }; }));
  }
  stop() { if (!this.link) return; clearTimeout(this.link.timer); this.link = undefined; void this.settle(); this.o.changed(); }

  remove(id: string) {
    this.list = this.list.filter((d) => d.id !== id); this.save();
    for (const [k, p] of this.pages) if (p.device === id) this.drop(k, p);
    void this.settle(); this.o.changed();
  }
  close() { clearInterval(this.watch); for (const [k, p] of this.pages) this.drop(k, p); for (const shut of this.open.values()) shut(); this.open.clear(); this.tailscale.close(); rmSync(this.room, { recursive: true, force: true }); }
  get inUse() { return [...this.pages.values()].some((p) => p.out); }

  private ways(): Way[] { const test = /^([\d.]+):(\d+)$/.exec(process.env.TRELLIS_NET ?? ''); const far = this.tailscale.address; return [...(test ? [{ how: 'network' as const, address: test[1]!, port: Number(test[2]) }] : waysFrom(networkInterfaces())), ...(far ? [{ how: 'tailscale' as const, address: far, port: 80 }] : [])]; }
  /** Listens where this computer is now, and only while there is someone to listen for. */
  private settle(): Promise<void> { return (this.busy = this.busy.then(() => this.settleNow()).catch((e) => { console.error(e); this.problem = 'Trellis could not get ready for other devices. Try again.'; })); }
  private async settleNow() {
    const on = this.list.length > 0 || !!this.link, want = on ? this.ways() : [];
    if (on) this.watch ??= setInterval(() => { const now = this.ways().map(idOf); if (now.length !== this.open.size || now.some((a) => !this.open.has(a))) void this.settle(); }, 15_000).unref(); else { clearInterval(this.watch); this.watch = undefined; }
    for (const [a, shut] of this.open) if (!want.some((w) => idOf(w) === a)) { this.open.delete(a); shut(); }
    if (want.length && !this.name) this.name = process.env.TRELLIS_NET ? process.env.TRELLIS_NET.split(':')[0]! : `${(await exec('/usr/sbin/scutil', ['--get', 'LocalHostName'])).stdout.trim().toLowerCase()}.local`;
    this.problem = ''; let more = false;
    for (const w of want) if (!this.open.has(idOf(w))) {
      const hear = (q: IncomingMessage, r: ServerResponse) => void this.handle(q, r, w).catch((e) => { if (!(e instanceof Plain)) console.error(e); if (!r.headersSent) r.writeHead(e instanceof Plain ? 413 : 500).end(); });
      const inner: http.Server[] = [], serve = <T extends http.Server>(x: T) => { inner.push(x); return x; }; let s: net.Server;
      if (w.how === 'tailscale') s = serve(http.createServer(hear));
      else {
        // an address typed without https:// is sent on to the encrypted one, and says nothing else
        const safe = serve(https.createServer({ ...await this.certificate(), minVersion: 'TLSv1.2' }, hear)), bare = serve(http.createServer((q, r) => { const h = this.hosts(w).find((x) => x === q.headers.host?.toLowerCase()); r.writeHead(h ? 307 : 421, h ? { location: `https://${h}/` } : {}).end(); }));
        s = net.createServer((c) => { c.on('error', () => {}); c.setTimeout(20_000, () => c.destroy()); c.once('data', (first) => { c.pause(); c.setTimeout(0); c.unshift(first); (first[0] === 22 ? safe : bare).emit('connection', c); process.nextTick(() => c.resume()); }); });
      }
      s.on('connection', (c) => { if (w.how === 'tailscale' || process.env.TRELLIS_NET || c.remoteAddress !== w.address) this.came('reached'); }); // not from this computer itself
      const shut = () => { s.close(); for (const x of inner) x.closeAllConnections(); };
      await new Promise<void>((ok) => { s.once('error', (e: NodeJS.ErrnoException) => { this.problem = e.code === 'EADDRINUSE' ? 'Another program, perhaps a second Trellis, uses the connection Trellis needs for devices.' : 'Trellis could not listen for other devices on this network.'; ok(); }); const heard = () => { this.open.set(idOf(w), shut); more = true; ok(); }; if (w.how === 'network') s.listen(w.port, w.address, heard); else { const path = join(this.room, 's'); rmSync(path, { force: true }); s.listen(path, heard); } });
    }
    if (more && this.link?.ways.length) { await this.offer(); this.o.changed(); }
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
    const [, id, secret] = /(?:^|;\s*)trellis=([\w-]+)\.([\w-]+)/.exec(q.headers.cookie ?? '') ?? [], d = this.list.find((x) => x.id === id);
    return d && secret && timingSafeEqual(Buffer.from(hashOf(secret)), Buffer.from(d.hash)) ? d : undefined;
  }
  private drop(k: string, p: Page) { clearTimeout(p.gone); this.pages.delete(k); p.out?.end(); p.client.close(); }

  private async handle(q: IncomingMessage, r: ServerResponse, w: Way) {
    const host = q.headers.host ?? '', from = `${w.how === 'network' ? 'https' : 'http'}://${host}`, send = (status: number, value: unknown, more = {}) => void r.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...more }).end(pack(value));
    r.setHeader('x-content-type-options', 'nosniff'); r.setHeader('referrer-policy', 'no-referrer'); r.setHeader('x-frame-options', 'DENY');
    // only this computer's own names, so that no other web page can pretend to be it, and changes only from its own page
    if (!this.hosts(w).includes(host.toLowerCase())) return send(421, {});
    if (q.method !== 'GET' && (q.method !== 'POST' || q.headers.origin?.toLowerCase() !== from.toLowerCase())) return send(403, {});
    const path = (q.url ?? '/').split('?')[0]!, at = String(q.headers['x-trellis-page'] ?? new URLSearchParams(q.url?.split('?')[1]).get('page') ?? ''), cookie = (id: string, secret: string) => ({ 'set-cookie': `trellis=${id}.${secret}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${400 * 86_400}${w.how === 'network' ? '; Secure' : ''}` });
    if (path === '/' && (process.env.TRELLIS_NET || q.socket.remoteAddress !== w.address)) this.came('page');
    if (q.method === 'GET' && !['/me', '/events'].includes(path)) return this.file(path, r);
    if (path === '/join' && q.method === 'POST') {
      let x: { code?: unknown; name?: unknown } | null; try { x = JSON.parse(String(await body(q, 4096))); } catch { return send(400, {}); }
      const said = String(x?.code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, ''), link = this.link;
      if (!link || !timingSafeEqual(Buffer.from(hashOf(said)), Buffer.from(hashOf(link.code)))) { if (link && ++link.wrong >= 10) this.stop(); return send(403, { error: 'This code does not work. It works once, for ten minutes. Make a new one on the computer where Trellis runs.' }); }
      const id = randomUUID(), secret = randomBytes(32).toString('base64url'), now = new Date().toISOString(), name = String(x?.name ?? '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 40) || 'A device';
      this.list.push({ id, name, hash: hashOf(secret), added: now, seen: now }); this.save(); this.stop(); return send(201, {}, cookie(id, secret));
    }
    const device = this.who(q); if (!device) return send(401, {});
    if (path === '/me') return send(200, { name: device.name });
    if (!/^[\w-]{8,40}$/.test(at)) return send(400, {});
    const key = `${device.id} ${at}`, page = this.pages.get(key);
    if (path === '/events') return this.events(q, r, device, key);
    if (!page) return send(409, {}); // Trellis was started again, so the page has to be loaded again
    if (path === '/file') { let name = ''; try { name = decodeURIComponent(String(q.headers['x-name'] ?? '')); } catch { return send(400, {}); } const data = await body(q, 100_000_000); try { return send(200, { value: page.client.take(name, data) }); } catch (e) { if (!(e instanceof Plain)) throw e; return send(200, { error: e.message }); } }
    const name = /^\/api\/([a-zA-Z]+)$/.exec(path)?.[1]; if (!name) return send(404, {});
    let args: unknown; try { args = JSON.parse(String(await body(q, 5_000_000))); } catch (e) { if (e instanceof Plain) throw e; return send(400, {}); }
    if (!Array.isArray(args)) return send(400, {});
    return send(200, await page.client.call(name, args));
  }

  /** What happens is told to the page as it happens. If the connection breaks, the page comes back to the same place. */
  private events(q: IncomingMessage, r: ServerResponse, device: Saved, key: string) {
    let page = this.pages.get(key); const fresh = !page;
    if (!page) { const mine = [...this.pages].filter(([, p]) => p.device === device.id); if (mine.length >= 12) this.drop(...(mine.find(([, p]) => !p.out) ?? mine[0]!)); const made: Page = { device: device.id, client: this.o.open((channel, value) => { made.out?.write(`event: ${channel}\ndata: ${pack(value)}\n\n`); }) }; page = made; this.pages.set(key, made); }
    const p = page; clearTimeout(p.gone); p.out?.end(); p.out = r; device.seen = new Date().toISOString(); this.save();
    r.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' }); r.write(`event: hello\ndata: ${JSON.stringify({ fresh })}\n\n`); if (!fresh) p.client.again();
    const beat = setInterval(() => r.write(':\n\n'), 20_000); r.on('close', () => { clearInterval(beat); if (p.out !== r) return; p.out = undefined; p.gone = setTimeout(() => this.drop(key, p), 10 * 60_000).unref(); this.o.changed(); });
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
