// Appearance. A theme is only a background, words, and an accent for dark and for light surfaces.
import { ios } from './ios.ts';

// Every other color is worked out from these and moved until it can be read.
type Five = [string, string, string, string, string]; // claude, codex, gemini, you, this computer
type Theme = { name: string; bg: string; ink: string; dark: string; light: string; /** A light theme has its own agent colors and softer strands. */ own?: Five; faint?: string };
export const THEMES: Record<string, Theme> = {
  loom: { name: 'Loom', bg: '#17122d', ink: '#f3f0ff', dark: '#b3a8ff', light: '#5446c2' },
  midnight: { name: 'Midnight', bg: '#0d0f14', ink: '#eef0f4', dark: '#a9bcff', light: '#3b55c4' },
  pine: { name: 'Pine', bg: '#0f201c', ink: '#ecf5f0', dark: '#dceee5', light: '#1f6b55' },
  slate: { name: 'Slate', bg: '#252c38', ink: '#e9edf4', dark: '#a8c6ff', light: '#2f5da8' },
  daylight: { name: 'Daylight', bg: '#f7f8fc', ink: '#1d1c2c', dark: '#b3a8ff', light: '#5243cf', own: ['#d8502f', '#0c8a7b', '#c08000', '#5b4bd6', '#4a5166'], faint: '#9aa0b8' },
  linen: { name: 'Linen', bg: '#faf6ee', ink: '#2d2822', dark: '#c9b2e6', light: '#6f4a93', own: ['#c4573a', '#2c7f7a', '#b98014', '#7a4f9a', '#574f47'], faint: '#aa9e8b' },
  contrast: { name: 'High contrast', bg: '#000000', ink: '#ffffff', dark: '#ffffff', light: '#000000' },
};
/** The colors of services you connect yourself, for dark and for light surfaces. Their names are always written beside them. */
const MORE: Record<string, [string, string]> = { openrouter: ['#f1c251', '#9a6b00'], grok: ['#8fc2ff', '#1f6fb8'], kimi: ['#f0a0c8', '#b03a78'], opencode: ['#b7d36b', '#5f7d12'], bedrock: ['#d9a07a', '#8f5a2c'], custom: ['#8fdde8', '#1f7f8c'] };
const COLORS: Record<string, { dark: Five; light: Five }> = {
  std: { dark: ['#f2946b', '#4fc3ad', '#f1c251', '#b3a8ff', '#d5d3e3'], light: ['#d8502f', '#0c8a7b', '#c08000', '#5b4bd6', '#4a5166'] },
  clear: { dark: ['#d27542', '#38cac8', '#f7c603', '#8f74ea', '#f8f8f9'], light: ['#7f3f05', '#0a7e7d', '#aa8c20', '#1027a7', '#25242b'] },
  soft: { dark: ['#d9a48c', '#8cc0b4', '#dcc58c', '#b5aede', '#cfcdd8'], light: ['#a8664a', '#467f75', '#8f7434', '#6a61a8', '#65636f'] },
};
/** Everything that can be chosen besides the theme. The first of each is the usual one. */
export const CHOICES = {
  width: ['Page width', 'How much of the window an open step uses', { usual: 'Usual', wide: 'Wide', full: 'Full' }],
  colors: ['Agent colors', 'Clearest suits most color blindness', { std: 'Standard', clear: 'Clearest', soft: 'Soft' }],
  strand: ['Strands', 'How connections are drawn', { threads: 'Threads', solid: 'Solid', fine: 'Fine' }],
  pages: ['Pages', 'For dark themes', { white: 'White', match: 'Match theme' }],
  info: ['Step details', 'Under each step', { full: 'Full', names: 'Names only' }],
  size: ['Size', 'Everything in the window', { m: 'Standard', l: 'Large', xl: 'Larger' }],
  motion: ['Motion', 'Always off if your computer reduces motion', { full: 'Full', calm: 'Calm', off: 'Off' }],
} as const;
/** Fonts for three places, as Infinitary has them. Nothing chosen means the font of Trellis, and for reading the same as the app. Any other value is one of these or the name of an installed font. */
export const FONTS = {
  app: ['App font', 'The words of the window, its buttons and Settings', { system: 'This computer’s font' }],
  font: ['Reading font', 'Documents and everything agents write', { serif: 'Serif', easy: 'Easy to read', system: 'This computer’s font' }],
  code: ['Code font', 'Programs and what they print', { system: 'This computer’s font' }],
} as const;
export type Slot = keyof typeof FONTS;
export type Look = { theme: string } & Record<keyof typeof CHOICES | Slot, string>;
/** A font by the name of its family. It is written into a style, so it holds nothing that could end one. */
export const isFamily = (x: unknown): x is string => typeof x === 'string' && x.length <= 100 && /^[^"\\;{}<>\p{Cc}]+$/u.test(x);
export const USUAL: Look = { theme: 'linen', app: '', font: '', code: '', ...Object.fromEntries(Object.entries(CHOICES).map(([k, [, , o]]) => [k, Object.keys(o)[0]!])) as Record<keyof typeof CHOICES, string> };

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a: string, b: string, t: number) => { const to = rgb(b); return `#${rgb(a).map((v, i) => Math.round(v + (to[i]! - v) * t).toString(16).padStart(2, '0')).join('')}`; };
const lum = (h: string) => rgb(h).reduce((s, v, i) => s + [0.2126, 0.7152, 0.0722][i]! * (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4), 0);
export const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
/** Moves a color toward black or white until it stands out enough on all of these. */
const lift = (c: string, on: string[], min: number) => { const to = lum(on[0]!) > 0.3 ? '#000000' : '#ffffff'; for (let t = 0; t <= 1; t += 0.02) { const x = mix(c, to, t); if (on.every((b) => contrast(x, b) >= min)) return x; } return to; };

function surface(bg: string, ink: string, accent: string, o: { light: boolean; page: boolean; high: boolean; agents: Five }) {
  const { light, page, high } = o, card = !light ? mix(bg, ink, 0.06) : page ? bg : '#ffffff', tint = mix(bg, accent, light ? 0.06 : 0.13), hov = mix(bg, ink, light ? 0.05 : 0.11);
  const on = [bg, card, tint, hov], text = high ? 7 : 4.6, mutText = high ? 7 : light ? 6.2 : 4.6, lowText = high ? 7 : light ? 5.2 : 4.6, shape = high ? 4.5 : 3.05, ac = lift(accent, on, text), [claude, codex, gemini, you, comp] = o.agents.map((c) => lift(c, [bg, card], shape)) as Five;
  return { ...Object.fromEntries(Object.entries(MORE).map(([k, c]) => [k, lift(c[light ? 1 : 0], [bg, card], shape)])), bg, ink, card, tint, hov, ac, onac: contrast(ac, '#ffffff') > contrast(ac, '#120e24') ? '#ffffff' : '#120e24', mut: lift(mix(ink, bg, light ? 0.24 : 0.34), on, mutText), low: lift(mix(ink, bg, light ? 0.38 : 0.5), on, lowText), line: mix(bg, ink, high ? 0.45 : 0.16), fld: lift(mix(bg, ink, 0.3), [bg, card], shape), bad: lift(light ? '#ad1245' : '#ffb0a3', on, text), warn: lift(light ? '#9a4300' : '#f4b378', on, text), ok: lift(light ? '#1b6b5d' : '#63d6be', on, text), claude, codex, gemini, you, comp };
}
/** The colors of the stage and of the pages on it. */
export function colors(look: Look, themeName = look.theme) {
  const t = THEMES[themeName] ?? THEMES.loom!, { bg, ink } = t, light = lum(bg) > 0.3, high = t === THEMES.contrast, set = COLORS[look.colors] ?? COLORS.std!, dark = !light && look.pages === 'match', shape = high ? 4.5 : 3.05;
  const agents = (l: boolean) => (!l ? set.dark : t.own && set === COLORS.std ? t.own : set.light);
  const s = surface(bg, ink, light ? t.light : t.dark, { light, page: false, high, agents: agents(light) });
  const stage = { ...s, warp: high ? bg : mix(bg, ink, light ? 0.028 : 0.035), faint: t.faint ?? lift(mix(bg, s.ac, 0.25), [bg], shape), ask: light ? '#ffffff' : ink, ring: lift(t.faint ?? mix(bg, s.ac, 0.3), [bg], shape + 0.2), spark: light ? ink : '#ffffff', shade: light ? 'rgba(40,34,60,.28)' : 'rgba(0,0,0,.75)', k1: lift(light ? '#6053dc' : '#8f82ff', [bg], 3), k2: light ? '#7d72e3' : '#6a5cd6' };
  const page = dark ? surface(mix(bg, ink, 0.07), ink, t.dark, { light: false, page: true, high, agents: agents(false) }) : surface(t === THEMES.linen ? '#fffdf8' : '#ffffff', light ? ink : '#1f1b33', t.light, { light: true, page: true, high, agents: agents(true) });
  return { stage, page, light, dark };
}

const OWN = "'Schibsted Grotesk Variable', system-ui, sans-serif", MONO = 'ui-monospace, Menlo, monospace', NAMED: Record<string, string> = { serif: 'ui-serif, Georgia, serif', easy: "'Atkinson Hyperlegible', Verdana, sans-serif" };
/** The fonts to try, one after the other. What a font has no letters for is drawn in the next one. */
export const fontOf = (slot: Slot, x: string) => (slot === 'code' ? (!x || x === 'system' ? MONO : `"${x}", ${MONO}`) : !x ? (slot === 'font' ? 'inherit' : OWN) : x === 'system' ? 'system-ui, sans-serif' : NAMED[x] ?? `"${x}", ${OWN}`);
const WIDTH: Record<string, string> = { wide: '1320px', full: '6000px' }, SIZE: Record<string, number> = { l: 1.12, xl: 1.25 };
const vars = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => `--${k}:${v}`).join(';');

/** What was chosen on this computer. Anything it does not know becomes the usual choice. */
export function chosen(): Look {
  let kept: Record<string, unknown> = {}; try { kept = JSON.parse(localStorage.getItem('look') ?? '{}') ?? {}; } catch { /* use the usual look */ }
  return Object.fromEntries(Object.entries(USUAL).map(([k, usual]) => { const v = kept[k], ok = k in FONTS ? isFamily(v) && v !== 'sans' /* the usual one was once called this */ : k === 'theme' ? v === 'auto' || Object.hasOwn(THEMES, String(v)) : Object.hasOwn(CHOICES[k as keyof typeof CHOICES][2], String(v)); return [k, ok ? v : usual]; })) as Look;
}
let sheet: CSSStyleSheet | undefined;
/** Shows the chosen look. Called before anything is drawn, and again after each choice. */
export function dress(look = chosen()) {
  const { stage, page, light, dark } = colors(look, look.theme === 'auto' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'daylight' : 'loom') : look.theme);
  // Keep status icons legible without overriding the system when the theme follows iOS.
  void ios?.appearance(look.theme === 'auto' ? 'auto' : light ? 'light' : 'dark').catch(() => {});
  if (!sheet) { sheet = new CSSStyleSheet(); document.adoptedStyleSheets = [sheet]; matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => dress()); }
  sheet.replaceSync(`:root{color-scheme:${light ? 'light' : 'dark'};${vars(stage)};--ui:${fontOf('app', look.app)};--read:${fontOf('font', look.font)};--mono:${fontOf('code', look.code)};--pw:${WIDTH[look.width] ?? '1060px'}}:is(.sheet,.leave){color-scheme:${dark ? 'dark' : 'light'};${vars(page)}}`);
  Object.assign(document.documentElement.dataset, { tone: light ? 'light' : 'dark', strand: look.strand, info: look.info, motion: look.motion, size: look.size });
  const size = SIZE[look.size] ?? 1; if (window.trellis) void window.trellis.size(size); else { document.documentElement.style.setProperty('--zoom', String(size)); document.documentElement.style.zoom = String(size); }
}
export const choose = (look: Look) => { localStorage.setItem('look', JSON.stringify(look)); dress(look); };
export const still = () => document.documentElement.dataset.motion === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches;
