// The language of the window. Every text of the app is written in English in the code; build/words.ts lets it be looked up here. What you or an agent wrote is never changed, and what has no translation shows in English.
import { createElement, Fragment, type ReactNode } from 'react';

let tag = 'en', words: Record<string, string> = {}, shapes: { find: RegExp; to: string; weak: boolean }[] = [], known = new Map<string, string>();
const letters = (s: string) => s.replace(/\{\d+\}/g, '').replace(/[^\p{L}]/gu, '').length;
export function speak(to: string, all: Record<string, string> = {}) {
  tag = to; words = all; known = new Map();
  shapes = Object.keys(all).filter((k) => /\{\d+\}/.test(k) && letters(k) > 1).sort((a, b) => letters(b) - letters(a)).map((k) => ({ find: new RegExp(`^${k.split(/\{\d+\}/).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.*?)')}$`, 's'), to: k, weak: letters(k) < 6 || all[k] === k }));
}
export const spoken = () => tag;
/** For dates and times. In English, they follow the computer. */
export const dates = () => (tag === 'en' ? undefined : tag);
const shown = (x: unknown) => (x === null || x === undefined || typeof x === 'boolean' ? '' : String(x));
/** A text of the app, with what belongs in its gaps. */
export const t = (key: string, ...x: unknown[]): string => (words[key] ?? key).replace(/\{(\d+)\}/g, (_, i) => shown(x[i]));
/** The same inside a page, where a gap can also hold a part of the page. */
export function tx(key: string, ...x: unknown[]): ReactNode {
  if (x.every((v) => v === null || typeof v !== 'object')) return t(key, ...x);
  return createElement(Fragment, null, ...(words[key] ?? key).split(/(\{\d+\})/).filter(Boolean).map((s) => { const i = /^\{(\d+)\}$/.exec(s); return (i ? x[Number(i[1])] : s) as ReactNode; }));
}

/** The comma and the semicolon of a language. */
const mark = (s: string) => (/^(zh|ja)/.test(tag) ? s.replace(', ', tag === 'ja' ? '、' : '，').replace('; ', '；') : tag === 'ar' ? s.replace(',', '،').replace(';', '؛') : s);
const PARTS = [/(?<=[.!?]) (?=\S)/, /; /, / · /, /, /, / and /];
/** Inside a sentence, a text with a capital and no full stop is a name, such as the step "Report". It is yours. */
const isName = (s: string) => /^\p{Lu}/u.test(s) && !/[.!?]$/.test(s);
function find(s: string, inside = false): string | undefined {
  if (inside && isName(s)) return undefined;
  if (words[s] !== undefined) return words[s];
  for (const { find: f, to, weak } of shapes) {
    const m = f.exec(s); if (!m) continue;
    const got = m.slice(1).map((x) => find(x, true)); if (weak && !got.some((x, i) => x !== undefined || /^\d[\d.,]*$/.test(m[i + 1]!))) continue; // a short form such as "{0} steps" counts only around a number or another known text
    const order = [...to.matchAll(/\{(\d+)\}/g)].map((x) => Number(x[1])), gaps: string[] = []; order.forEach((n, i) => { gaps[n] = got[i] ?? m[i + 1]!; }); return t(to, ...gaps);
  }
  const counted = /^(\d+) (\p{Ll}+)$/u.exec(s); if (counted && words[counted[2]!]) return `${counted[1]} ${words[counted[2]!]}`; // "2 sentences"
  for (const p of PARTS) { const all = s.split(p); if (all.length < 2) continue; const got = all.map((x) => find(x, inside)); if (got.every((x) => x !== undefined)) return got.join(p === PARTS[0] ? (/^(zh|ja)/.test(tag) ? '' : ' ') : p === PARTS[4] ? mark(', ') : mark(s.match(p)![0])); }
  if (s.endsWith('.')) { const x = find(s.slice(0, -1)); return x && `${x}${/^(zh|ja)/.test(tag) ? '。' : '.'}`; }
  return undefined;
}
/** A text that a program of Trellis wrote, such as the reason of a check. It is saved in English and recognized by its form; anything else, such as the words of a model, stays as it is. */
export function said<T>(s: T): T { if (tag === 'en' || typeof s !== 'string' || !s) return s; let x = known.get(s); if (x === undefined) { x = find(s) ?? s; if (known.size > 5000) known.clear(); known.set(s, x); } return x as T; }
/** "A, B and C" */
export const listed = (x: string[]) => new Intl.ListFormat(tag, { type: 'conjunction' }).format(x);
