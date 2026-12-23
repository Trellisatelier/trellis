// Opens public web addresses, and nothing else. No sign-in, no cookies, and nothing about the person is sent.
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { Plain } from '../shared/types.ts';

const inside = new BlockList(); // this computer and the network it is in
for (const [net, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]] as const) inside.addSubnet(net, n);
for (const [net, n] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) inside.addSubnet(net, n, 'ipv6');
export const isInside = (ip: string) => { const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1] ?? ip; return isIP(v4) === 4 ? inside.check(v4) : isIP(v4) !== 6 || inside.check(v4, 'ipv6') || /^::ffff:/i.test(ip); };

/** A public address, always encrypted. */
async function allowed(address: string): Promise<URL> {
  let u: URL; try { u = new URL(address); } catch { throw new Plain('That is not a web address.'); }
  if (u.protocol === 'http:') u.protocol = 'https:';
  if (u.protocol !== 'https:' || u.port || u.username || u.password) throw new Plain('Only ordinary web addresses can be opened.');
  // ponytail: the name is looked up again when connecting, so a hostile name server could answer differently; pin the address if this ever reaches more than public pages
  const at = await lookup(u.hostname.replace(/^\[|\]$/g, ''), { all: true }).catch(() => []);
  if (!at.length) throw new Plain(`${u.hostname} could not be found.`);
  if (at.some((a) => isInside(a.address))) throw new Plain(`${u.hostname} is not a public web address.`);
  return u;
}

export type Page = { url: string; type: string; data: Buffer };
export async function get(address: string, signal: AbortSignal, max = 5_000_000, seconds = 20): Promise<Page> {
  const late = AbortSignal.timeout(seconds * 1000), test = process.env.TRELLIS_WEB; let next = address; // tests answer in place of the web
  try {
    for (let hop = 0; hop < 6; hop++) {
      const u = test ? new URL(next) : await allowed(next), r = await fetch(test ? `${test}?url=${encodeURIComponent(next)}` : u, { redirect: 'manual', signal: AbortSignal.any([signal, late]), headers: { 'user-agent': 'Trellis/0.1', accept: 'text/html,application/pdf,application/json;q=0.9,*/*;q=0.5' } });
      const to = r.status >= 300 && r.status < 400 && r.headers.get('location');
      if (to) { await r.body?.cancel(); next = new URL(to, u).href; continue; }
      if (!r.ok) { await r.body?.cancel(); throw Object.assign(new Plain(`${u.hostname} did not give the page (${r.status}).`), { at: next }); }
      const parts: Uint8Array[] = []; let size = 0;
      for await (const p of r.body ?? []) { size += p.length; if (size > max) throw new Plain(`${u.hostname} sent more than ${max / 1e6} MB.`); parts.push(p); }
      return { url: u.href, type: r.headers.get('content-type') ?? '', data: Buffer.concat(parts) };
    }
    throw new Plain('The page kept sending the program elsewhere.');
  } catch (e) { signal.throwIfAborted(); throw e instanceof Plain ? e : new Plain(late.aborted ? 'The page took too long to answer.' : 'The page could not be reached.'); }
}
