// Which language the window speaks. It is read before anything is drawn, so a new choice starts the page again, and leads back to where it was made.
import { LANGUAGES } from '../shared/languages.ts';
import { speak } from '../shared/words.ts';

const files = import.meta.glob<Record<string, string>>('../words/*.json', { import: 'default' });
export const language = () => { const tag = localStorage.getItem('language') ?? 'en'; return Object.hasOwn(LANGUAGES, tag) ? tag : 'en'; };
export async function begin() {
  const tag = language(); Object.assign(document.documentElement, { lang: tag, dir: tag === 'ar' ? 'rtl' : 'ltr' });
  if (tag !== 'en') speak(tag, await files[`../words/${tag}.json`]?.().catch(() => ({})) ?? {});
}
export type Back = { drafts: Record<string, string>; question: string };
export function change(tag: string, keep: Back) { localStorage.setItem('language', tag); sessionStorage.setItem('back', JSON.stringify(keep)); location.reload(); }
/** What was being written before the page started again. Once. */
export function back(): Back | null { const x = sessionStorage.getItem('back'); sessionStorage.removeItem('back'); return x ? JSON.parse(x) : null; }
