import type { Bridge } from '../main/preload.ts';
import { listed, spoken } from '../shared/words.ts';
import { web } from './web.ts';
declare global { interface Window { trellis?: Bridge } }
/** This is the browser of another device, not the window on the computer where Trellis runs. */
export const away = typeof window !== 'undefined' && !window.trellis;
export const app: Bridge = typeof window !== 'undefined' ? (window.trellis ?? web()) : ({} as Bridge);
export const plain = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** A folder the way people say it: Documents › Trellis › My project */
export const place = (path: string) => path.replace(/^\/Users\/[^/]+(?=\/)/, '').split('/').filter(Boolean).join(' › ');
/** "A", "A and B", "A, B and C" */
export const list = (x: string[]) => (spoken() !== 'en' ? listed(x) : x.length < 2 ? (x[0] ?? '') : `${x.slice(0, -1).join(', ')} and ${x.at(-1)}`);
