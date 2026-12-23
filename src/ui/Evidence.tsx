// A document with what each paragraph rests on, in the margin.
import { useEffect, useRef, useState } from 'react';
import type { Evidence as Found, Mark } from '../shared/types.ts';
import { app } from './bridge.ts';
import { Words } from './Sheet.tsx';

const LABEL: Record<Mark['kind'], string> = { computed: 'Computed', sourced: 'Sourced', reviewed: 'Reviewed', judged: 'Judged', unverified: 'Unverified' };
const flat = (s: string) => s.replace(/[*_`\\]/g, '').replace(/\s+/g, ' ').trim();
/** Where these words are on the page, across bold text and links. */
function rangeOf(root: Element, words: string): Range | undefined {
  const at: [Text, number][] = []; let all = '';
  for (const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); w.nextNode();) { const n = w.currentNode as Text; for (let i = 0; i < n.data.length; i++) { const c = /\s/.test(n.data[i]!) ? ' ' : n.data[i]!; if (c === ' ' && all.endsWith(' ')) continue; all += c; at.push([n, i]); } }
  const want = flat(words), i = want ? all.indexOf(want) : -1; if (i < 0) return undefined;
  const r = new Range(), [from, a] = at[i]!, [to, b] = at[i + want.length - 1]!; r.setStart(from, a); r.setEnd(to, b + 1); return r;
}
/** Marks that say the same are one line in the margin. */
const grouped = (marks: Mark[]) => [...Map.groupBy(marks, (m) => `${m.kind} ${m.says}`).values()];

export function Evidence({ id, which, sha, figures, to, onOpen, onReword }: { /** The heading to go to. */ to?: { title: string }; id: string; which: number | 'draft'; sha: string; figures?: Record<string, string>; onOpen: (id: string) => void; onReword?: (words: string) => void }) {
  const [got, setGot] = useState<Found | null>(null), [open, setOpen] = useState<string | null>(null), root = useRef<HTMLDivElement>(null);
  useEffect(() => { let live = true; setGot(null); setOpen(null); void app.evidence(id, which).then((e) => live && setGot(e), () => {}); return () => { live = false; }; }, [id, which, sha]);
  useEffect(() => {
    const parts = root.current?.querySelectorAll('.ev > .part') ?? [], bad: Range[] = [], now: Range[] = [];
    got?.blocks.forEach((b, i) => { for (const m of b.marks) { const r = parts[i] && (m.kind === 'unverified' || open?.startsWith(`${i} `)) && rangeOf(parts[i]!, m.words); if (!r) continue; if (m.kind === 'unverified') bad.push(r); if (open === `${i} ${m.kind} ${m.says}`) now.push(r); } });
    CSS.highlights.set('unverified', new Highlight(...bad)); CSS.highlights.set('shown', new Highlight(...now)); return () => { CSS.highlights.delete('unverified'); CSS.highlights.delete('shown'); };
  }, [got, open]);
  useEffect(() => { if (to && got) [...root.current?.querySelectorAll('.part :is(h1, h2, h3, h4)') ?? []].find((h) => flat(h.textContent ?? '') === flat(to.title))?.scrollIntoView({ block: 'start' }); }, [got, to]);
  if (!got) return null;
  const count = new Set(got.blocks.flatMap((b) => b.marks).filter((m) => m.kind === 'unverified').map((m) => m.words)).size; // the same number in the text and in a table is one
  return <div className="evs" ref={root}>
    <p className={count ? 'why bad' : 'why'}>{count ? <><b>{count} {count === 1 ? 'claim has' : 'claims have'} no source.</b> {count === 1 ? 'It is' : 'They are'} underlined below. </> : got.reader ? <><b>No claim without a source was found.</b> </> : null}{got.reader ? `Programs followed the numbers and quotes. ${got.reader} read the rest, and that can be wrong.` : 'Programs followed the numbers and quotes. No second agent has looked for other claims without a source in this version.'}</p>
    {got.behind.length > 0 && <div className="why"><b>It rests on work that was let through:</b><ul>{got.behind.map((b, i) => <li key={i}>{b.says}. {b.step !== id && <button className="lk" onClick={() => onOpen(b.step)}>See it</button>}</li>)}</ul></div>}
    {got.blocks.map((b, i) => <div className="ev" key={i}><div className="part"><Words text={b.text} figures={figures} /></div>
      <ul>{grouped(b.marks).map((g) => { const m = g[0]!, key = `${i} ${m.kind} ${m.says}`, words = g.map((x) => x.words).filter(Boolean), short = words.filter((w) => w.length < 20); return <li key={key} className={m.kind}><button aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)}><b>{LABEL[m.kind]}</b> <span>{short.length > 0 && `${short.slice(0, 4).join(', ')}${short.length > 4 ? ` and ${short.length - 4} more` : ''}: `}{m.says}</span></button>
        {open === key && m.chain.length > 0 && <ol>{m.chain.map((c, k) => <li key={k}>{c.step ? <button className="lk" onClick={() => onOpen(c.step)}>{c.says}</button> : c.says}</li>)}</ol>}
        {m.kind === 'unverified' && onReword && <button className="lk" onClick={() => onReword(words[0] ?? '')}>Reword to match</button>}</li>; })}</ul></div>)}
  </div>;
}
