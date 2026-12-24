// A document with what each paragraph rests on, in the margin.
import { useEffect, useMemo, useRef, useState } from 'react';
import { flagBreakdown } from '../shared/plan.ts';
import type { Evidence as Found, Mark } from '../shared/types.ts';
import { app } from './bridge.ts';
import { collectFlags, findWordSpan, type FlagItem } from './review.ts';
import { Words } from './Sheet.tsx';

const LABEL: Record<Mark['kind'], string> = { computed: 'Computed', sourced: 'Sourced', reviewed: 'Reviewed', judged: 'Judged', unverified: 'Unverified' };
const flat = (s: string) => s.replace(/[*_`\\]/g, '').replace(/\s+/g, ' ').trim();
/** Where these words are on the page, across bold text and links. */
function rangeOf(root: Element, words: string): Range | undefined {
  const at: [Text, number][] = []; let all = '';
  for (const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); w.nextNode();) { const n = w.currentNode as Text; for (let i = 0; i < n.data.length; i++) { const c = /\s/.test(n.data[i]!) ? ' ' : n.data[i]!; if (c === ' ' && all.endsWith(' ')) continue; all += c; at.push([n, i]); } }
  const span = findWordSpan(all, words); if (!span) return undefined;
  const r = new Range(), [from, a] = at[span[0]]!, [to, b] = at[span[1] - 1]!; r.setStart(from, a); r.setEnd(to, b + 1); return r;
}
/** Marks that say the same are one line in the margin. */
const grouped = (marks: Mark[]) => [...Map.groupBy(marks, (m) => `${m.kind} ${m.says}`).values()];

export { collectFlags, type FlagItem };

export type MarkResult = { ok: true; scopeLabel: string } | { ok: false; reason: string };

export function Evidence({ id, which, sha, figures, to, jumpToFlag, markedQuote, onOpen, onReword, onMarkPassage }: { /** The heading to go to. */ to?: { title: string }; /** Jump straight to the first flagged passage when opened from warnings. */ jumpToFlag?: boolean; /** Currently active marked passage quote, if any. */ markedQuote?: string | null; id: string; which: number | 'draft'; sha: string; figures?: Record<string, string>; onOpen: (id: string) => void; onReword?: (words: string) => void; onMarkPassage?: ((quote: string, label?: string, rawQuote?: string) => MarkResult) | undefined }) {
  const [got, setGot] = useState<Found | null>(null), [open, setOpen] = useState<string | null>(null), [flagAt, setFlagAt] = useState<number>(-1), [markNote, setMarkNote] = useState<{ block: number; ok: boolean; text: string } | null>(null), root = useRef<HTMLDivElement>(null), jumped = useRef(false);
  useEffect(() => { let live = true; setGot(null); setOpen(null); setFlagAt(-1); setMarkNote(null); jumped.current = false; void app.evidence(id, which).then((e) => live && setGot(e), () => {}); return () => { live = false; }; }, [id, which, sha]);
  useEffect(() => { if (!markedQuote) setMarkNote((prev) => (prev?.ok ? null : prev)); }, [markedQuote]);
  const { items: flags, counts } = useMemo(() => collectFlags(got), [got]);

  const focusFlag = (index: number) => {
    const f = flags[index]; if (!f) return;
    setFlagAt(index);
    setOpen(f.key);
    requestAnimationFrame(() => {
      const el = root.current?.querySelectorAll('.ev')[f.block];
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  };

  useEffect(() => {
    if (!jumpToFlag || jumped.current || !flags.length) return;
    jumped.current = true;
    focusFlag(0);
  }, [jumpToFlag, flags]);

  useEffect(() => {
    const parts = root.current?.querySelectorAll('.ev > .part') ?? [], bad: Range[] = [], now: Range[] = [];
    got?.blocks.forEach((b, i) => { for (const m of b.marks) { const r = parts[i] && (m.kind === 'unverified' || open?.startsWith(`${i} `)) && rangeOf(parts[i]!, m.words); if (!r) continue; if (m.kind === 'unverified') bad.push(r); if (open === `${i} ${m.kind} ${m.says}`) now.push(r); } });
    CSS.highlights.set('unverified', new Highlight(...bad)); CSS.highlights.set('shown', new Highlight(...now)); return () => { CSS.highlights.delete('unverified'); CSS.highlights.delete('shown'); };
  }, [got, open]);
  useEffect(() => { if (to && got) [...root.current?.querySelectorAll('.part :is(h1, h2, h3, h4)') ?? []].find((h) => flat(h.textContent ?? '') === flat(to.title))?.scrollIntoView({ block: 'start' }); }, [got, to]);
  if (!got) return null;
  const count = counts.total, breakdown = flagBreakdown(counts), currentFlag = flagAt >= 0 ? flagAt : 0;
  return <div className="evs" ref={root}>
    <div className={count ? 'why bad flag-bar' : 'why'}>
      <div>{count ? <><b>{count} {count === 1 ? 'claim has' : 'claims have'} no source{breakdown ? ` (${breakdown})` : ''}.</b> {count === 1 ? 'It is' : 'They are'} underlined below. </> : got.reader ? <><b>No claim without a source was found.</b> </> : null}{got.reader ? `Programs followed the numbers and quotes. ${got.reader} read the rest, and that can be wrong.` : 'Programs followed the numbers and quotes. No second agent has looked for other claims without a source in this version.'}</div>
      {count > 0 && <div className="row flag-nav" role="group" aria-label="Flagged passages">
        <span className="g" aria-live="polite">{flagAt >= 0 ? `Flag ${flagAt + 1} of ${count}` : `${count} ${count === 1 ? 'flag' : 'flags'}`}</span>
        {count === 1
          ? <button className="b sm" onClick={() => focusFlag(0)}>{flagAt < 0 ? 'Jump to flag' : 'Show flag'}</button>
          : <><button className="b sm" onClick={() => focusFlag((currentFlag - 1 + count) % count)}>Previous flag</button>
            <button className="b sm" onClick={() => focusFlag(flagAt < 0 ? 0 : (flagAt + 1) % count)}>{flagAt < 0 ? 'Jump to first flag' : 'Next flag'}</button></>}
      </div>}
    </div>
    {got.behind.length > 0 && <div className="why"><b>It rests on work that was let through:</b><ul>{got.behind.map((b, i) => <li key={i}>{b.says}. {b.step !== id && <button className="lk" onClick={() => onOpen(b.step)}>See it</button>}</li>)}</ul></div>}
    {got.blocks.map((b, i) => {
      const heading = /^#{1,6}\s+(.+)$/.exec(b.text.trim())?.[1];
      const section = heading ?? [...got.blocks.slice(0, i)].reverse().map((x) => /^#{1,6}\s+(.+)$/.exec(x.text.trim())?.[1]).find(Boolean);
      const quote = b.text.replace(/^#{1,6}\s+/, '').trim();
      const isMarkedBlock = !!markedQuote && (markedQuote === quote || (!!b.raw && markedQuote === b.raw));
      const localNote = markNote?.block === i ? markNote : null;
      const cls = ['ev', flagAt >= 0 && flags[flagAt]?.block === i ? 'active-flag' : '', isMarkedBlock ? 'marked-block' : ''].filter(Boolean).join(' ');
      return <div className={cls} key={i}><div className="part"><Words text={b.text} figures={figures} /></div>
      <ul>{grouped(b.marks).map((g) => { const m = g[0]!, key = `${i} ${m.kind} ${m.says}`, words = g.map((x) => x.words).filter(Boolean), short = words.filter((w) => w.length < 20), idx = flags.findIndex((f) => f.key === key); return <li key={key} className={`${m.kind}${open === key ? ' cur' : ''}`}><button aria-expanded={open === key} aria-current={flagAt >= 0 && idx === flagAt ? 'location' : undefined} onClick={() => { setOpen(open === key ? null : key); if (idx >= 0) setFlagAt(idx); }}><b>{LABEL[m.kind]}</b> <span>{short.length > 0 && `${short.slice(0, 4).join(', ')}${short.length > 4 ? ` and ${short.length - 4} more` : ''}: `}{m.says}</span></button>
        {open === key && m.chain.length > 0 && <ol>{m.chain.map((c, k) => <li key={k}>{c.step ? <button className="lk" onClick={() => onOpen(c.step)}>{c.says}</button> : c.says}</li>)}</ol>}
        {m.kind === 'unverified' && onReword && <button className="lk" onClick={() => onReword(words[0] ?? '')}>Reword to match</button>}</li>; })}
        {onMarkPassage && !heading && quote.length >= 3 && <li className="mark-item"><button type="button" className="lk mark-btn" onClick={() => {
          const res = onMarkPassage(quote, section, b.raw);
          setMarkNote(res.ok ? { block: i, ok: true, text: 'Marked for revision — describe your change below.' } : { block: i, ok: false, text: res.reason });
        }}>{isMarkedBlock ? 'Marked to revise' : 'Mark to revise'}</button>
          {localNote && <div className={localNote.ok ? 'mark-inline-ok' : 'mark-inline-err'} role={localNote.ok ? 'status' : 'alert'}><span>{localNote.text}</span>{!localNote.ok && <button type="button" className="lk" onClick={() => setMarkNote(null)}>Dismiss</button>}</div>}
        </li>}</ul></div>;
    })}
  </div>;
}
