// Trellis in the browser of another device. It asks the computer where Trellis runs for everything, as the window there does.
import { ios, supportsRounds } from './ios.ts';
import type { Bridge } from '../main/preload.ts';

const LOST = 'The computer where Trellis runs cannot be reached. It has to be awake, with Trellis open.';
const page = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
const unpack = (text: string) => JSON.parse(text, (_k, v) => (typeof v?.$bytes === 'string' ? Uint8Array.from(atob(v.$bytes), (c) => c.charCodeAt(0)) : v));

function value(text: string) {
  const x = unpack(text); if (x.error) throw new Error(x.error); return x.value;
}

async function ask(path: string, body: BodyInit, more: Record<string, string> = {}): Promise<any> {
  const r = await fetch(path, { method: 'POST', body, headers: { 'x-trellis-page': page, ...more } }).catch(() => { throw new Error(LOST); });
  if (r.status === 401 || r.status === 403 || r.status === 409) { location.reload(); return new Promise(() => {}); } // it was removed, or Trellis was started again
  if (!r.ok) throw new Error(r.status === 413 ? 'This file is too large.' : 'Something unexpected went wrong. Try again.');
  return value(await r.text());
}

/** Files from this device are sent over first. */
const pick = (many: boolean) => ios ? ios.pick(many) : new Promise<string[]>((done, fail) => {
  const i = Object.assign(document.createElement('input'), { type: 'file', multiple: many, accept: '.pdf,.png,.jpg,.jpeg,.md,.txt,.csv,.tsv,.tex,.bib,.cls,.sty,.bst,.json,.yaml,.yml,.xml,.html,.py,.r,.R,.do' });
  i.oncancel = () => done([]); i.onchange = () => void (async () => { const out: string[] = []; for (const f of i.files ?? []) out.push(await ask('/file', f, { 'x-name': encodeURIComponent(f.name) })); return out; })().then(done, fail); i.click();
});

export function web(): Bridge {
  const heard = new Map<string, Set<(v: any) => void>>(), hear = (channel: string) => (fn: (v: any) => void) => { if (!heard.has(channel)) heard.set(channel, new Set()); heard.get(channel)!.add(fn); return () => { heard.get(channel)!.delete(fn); }; };
  let begun = false, first = true, open = () => {}; const ready = new Promise<void>((ok) => { open = ok; });
  /** The page listens before it asks for anything. */
  const call = async (name: string, ...args: unknown[]) => {
    if (!begun) { begun = true; connect(); }
    await ready;
    const body = JSON.stringify(args);
    if (ios) return value(await ios.call(name, body));
    return ask('/api/' + name, body, { 'content-type': 'application/json' });
  };
  const note = Object.assign(document.createElement('p'), { className: 'cut', textContent: `${LOST} If this device was removed there, add it again. Trying again…`, hidden: true }); note.setAttribute('role', 'status'); let slow: number | undefined;
  const connect = () => {
    if (ios) {
      ios.listen((channel, data) => heard.get(channel)?.forEach((fn) => fn(unpack(data))));
      open();
      return;
    }
    const es = new EventSource(`/events?page=${page}`);
    es.addEventListener('access', (e) => {
      es.close(); clearTimeout(slow);
      note.textContent = JSON.parse(e.data).reason === 'paused'
        ? 'Access paused. Resume access in Devices on the Mac, then reload this page.'
        : 'This device was removed. Add it again on the Mac to reconnect.';
      note.hidden = false;
      document.body.replaceChildren(note);
    });
    es.addEventListener('hello', (e) => { clearTimeout(slow); slow = undefined; note.hidden = true; if (!first && JSON.parse(e.data).fresh) location.reload(); first = false; open(); });
    for (const c of ['ready', 'changed', 'all', 'talk']) es.addEventListener(c, (e) => heard.get(c)?.forEach((fn) => fn(unpack(e.data))));
    es.onerror = () => { document.body.append(note); slow ??= window.setTimeout(() => { note.hidden = false; }, 2500); if (es.readyState === EventSource.CLOSED) setTimeout(() => void fetch('/me').then((r) => (r.status === 401 || r.status === 403 ? location.reload() : connect()), connect), 2000); };
  };
  const own: Partial<Bridge> = {
    async start() {
      const result = await call('start');
      if (ios) result.workflowLoops = await supportsRounds(result.workflowLoops, () => call('updateInfo'));
      return result;
    },
    onReady: hear('ready'), onChange: hear('changed'), onAll: hear('all'), onTalk: hear('talk'), onSigning: hear('signing'), onDevices: hear('devices'),
    pickFiles: () => pick(true), async addFiles() { const f = await pick(true); return f.length ? await call('addFiles', f) : []; },
    async give(id, text) { if (text !== null) return call('give', id, text); const [f] = await pick(false); if (f) await call('give', id, null, f); },
    ...Object.fromEntries(['visit', 'skillPage'].map((name) => [name, async (...x: unknown[]) => { if (ios) return ios.visit(await call(name, ...x)); const w = window.open('about:blank'); try { const url = await call(name, ...x); if (w && /^https?:/.test(url)) { w.opener = null; w.location.href = url; } } catch (e) { w?.close(); throw e; } }])),
  };
  return new Proxy(own, { get: (o, name: string) => o[name as keyof Bridge] ?? ((...args: unknown[]) => call(name, ...args)) }) as Bridge;
}
