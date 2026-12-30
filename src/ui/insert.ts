/** Puts words into a text with the spaces they need. Chinese and Japanese need none. */
export function insert(text: string, at: number, words: string, selectionEnd = at): { text: string; at: number } {
  const before = text.slice(0, at), after = text.slice(selectionEnd), wide = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\uff00-\uffef]/u, w = words.trim();
  const lead = !before || /[\s([{“]$/.test(before) || (wide.test(before.at(-1)!) && wide.test(w[0] ?? '')) ? '' : ' ', trail = !after || /^[\s.,;:!?)\]}”]/.test(after) || (wide.test(after[0]!) && wide.test(w.at(-1) ?? '')) ? '' : ' ';
  return { text: `${before}${lead}${w}${trail}${after}`, at: at + lead.length + w.length + trail.length };
}
