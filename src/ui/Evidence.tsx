// A document with what each paragraph rests on, in the margin.
import { useEffect, useMemo, useRef, useState } from 'react';
import { markKey } from '../shared/flags.ts';
import { flagBreakdown } from '../shared/plan.ts';
import type { Evidence as Found, Mark } from '../shared/types.ts';
import { app, plain } from './bridge.ts';
import { said } from '../shared/words.ts';
import { collectFlags, findWordSpan, type FlagItem } from './review.ts';
import { Words } from './Sheet.tsx';

const LABEL: Record<Mark['kind'], string> = { computed: 'Computed', sourced: 'Sourced', reviewed: 'Reviewed', judged: 'Judged', unverified: 'Unverified' };
const flat = (s: string) => s.replace(/[*_`\\]/g, '').replace(/\s+/g, ' ').trim();
/** Where these words are on the page, across bold text and links. */
function rangesIn(root: Element) {
  const at: [Text, number][] = [];
  let all = '', previous: Element | null | undefined;
  for (const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); w.nextNode();) {
    const n = w.currentNode as Text, block = n.parentElement?.closest('td, th, li, p');
    // Adjacent table cells often have no intervening DOM text at all.
    if (block !== previous && all && !all.endsWith(' ')) {
      all += ' ';
      at.push([n, 0]);
    }
    previous = block;
    for (let i = 0; i < n.data.length; i++) {
      const c = /\s/.test(n.data[i]!) ? ' ' : n.data[i]!;
      if (c === ' ' && all.endsWith(' ')) continue;
      all += c;
      at.push([n, i]);
    }
  }
  return (words: string, occurrence: number) => {
    const span = findWordSpan(all, words, occurrence);
    if (!span) return;
    const r = new Range(), [from, a] = at[span[0]]!, [to, b] = at[span[1] - 1]!;
    r.setStart(from, a);
    r.setEnd(to, b + 1);
    return r;
  };
}
/** Marks that say the same are one line in the margin. */
const grouped = (marks: Mark[]) => [...Map.groupBy(marks, (m) => markKey(0, m)).values()];

export { collectFlags, type FlagItem };

export type MarkResult = { ok: true; scopeLabel: string } | { ok: false; reason: string };

export function Evidence({ project, onPage, id, which, sha, figures, to, jumpToFlag, markedQuote, onOpen, onReword, onMarkPassage }: { project: string; onPage?: (page: number) => void; /** The heading to go to. */ to?: { title: string; occurrence?: number }; /** Jump straight to the first flagged passage when opened from warnings. */ jumpToFlag?: boolean; /** Currently active marked passage quote, if any. */ markedQuote?: string | null; id: string; which: number | 'draft'; sha: string; figures?: Record<string, string>; onOpen: (id: string) => void; onReword?: (words: string, issue: string, passage: string) => void; onMarkPassage?: ((quote: string, label?: string, rawQuote?: string) => MarkResult) | undefined }) {
  const [got, setGot] = useState<Found | null>(null), [open, setOpen] = useState<string | null>(null), [flagAt, setFlagAt] = useState<number>(-1), [filter, setFilter] = useState<'all' | 'conflict' | 'unsupported' | 'assumption'>('all'), [markNote, setMarkNote] = useState<{ block: number; ok: boolean; text: string } | null>(null), root = useRef<HTMLDivElement>(null), jumped = useRef(false);
  const [failure, setFailure] = useState<string | null>(null), [retry, setRetry] = useState(0);
  useEffect(() => {
    let live = true;
    setGot(null); setFailure(null); setOpen(null); setFlagAt(-1); setFilter('all'); setMarkNote(null); jumped.current = false;
    void app.evidence(id, which).then((report) => {
      if (!live) return;
      if (report) setGot(report); else setFailure('');
    }, (error) => { if (live) setFailure(plain(error)); });
    return () => { live = false; };
  }, [project, id, which, sha, retry]);
  useEffect(() => { if (!markedQuote) setMarkNote((prev) => (prev?.ok ? null : prev)); }, [markedQuote]);
  const { items: allFlags, counts } = useMemo(() => collectFlags(got), [got]);
  const flags = useMemo(() => (filter === 'all' ? allFlags : allFlags.filter((f) => f.priority === filter)), [allFlags, filter]);

  const focusFlag = (index: number, list: FlagItem[] = flags) => {
    const f = list[index]; if (!f) return;
    setFlagAt(index);
    setOpen(f.key);
    requestAnimationFrame(() => {
      const el = root.current?.querySelectorAll<HTMLElement>('.ev')[f.block], bar = root.current?.querySelector<HTMLElement>('.flag-bar'); if (!el) return;
      el.style.scrollMarginTop = bar && getComputedStyle(bar).position === 'sticky' ? `${bar.offsetHeight + 18}px` : ''; // the bar stays above the text, and is not always as high
      el.scrollIntoView({ block: 'start', behavior: 'auto' });
    });
  };

  useEffect(() => {
    if (!jumpToFlag || jumped.current || !allFlags.length) return;
    jumped.current = true;
    focusFlag(0, allFlags);
  }, [jumpToFlag, allFlags]);

  useEffect(() => {
    const parts = root.current?.querySelectorAll('.ev > .part') ?? [], bad: Range[] = [], now: Range[] = [];
    const current = flags[flagAt];
    got?.blocks.forEach((b, i) => {
      const part = parts[i];
      if (!part || !b.marks.length) return;
      const rangeOf = rangesIn(part);
      for (const m of b.marks) {
        const active = open === markKey(i, m);
        if (!active && m.kind !== 'unverified') continue;
        for (const occurrence of m.occurrences ?? [0]) {
          const range = rangeOf(m.words, occurrence);
          if (!range) continue;
          if (m.kind === 'unverified') bad.push(range);
          if (active && (current?.key !== open || current.words === m.words)) now.push(range);
        }
      }
    });
    CSS.highlights.set('unverified', new Highlight(...bad)); CSS.highlights.set('shown', new Highlight(...now)); return () => { CSS.highlights.delete('unverified'); CSS.highlights.delete('shown'); };
  }, [got, open, flags, flagAt]);
  useEffect(() => { if (to && got) [...root.current?.querySelectorAll('.part :is(h1, h2, h3, h4)') ?? []].filter((h) => flat(h.textContent ?? '') === flat(to.title))[to.occurrence ?? 0]?.scrollIntoView({ block: 'start' }); }, [got, to]);
  if (failure !== null) return <div className="why bad" role="alert"><b>Evidence unavailable</b>
    {failure && <p>{said(failure)}</p>}<button className="b sm" onClick={() => setRetry((n) => n + 1)}>Try again</button></div>;
  if (!got) return <p className="g" role="status">Checking evidence…</p>;
  const optionLabel = (letter?: string) => !letter ? '' : !got.chosen ? 'Option ' + letter : got.chosen === letter ? 'Selected option ' + letter : 'Alternative ' + letter;
  const selected = allFlags.filter((f) => got.blocks[f.block]?.option === got.chosen).length;
  const alternatives = allFlags.filter((f) => got.blocks[f.block]?.option && got.blocks[f.block]?.option !== got.chosen).length;
  const current = flags[flagAt];
  const conflicts = counts.conflicts ?? 0;
  const assumptions = counts.assumptions ?? 0;
  const unsupportedCount = Math.max(0, counts.total - conflicts - assumptions);
  const tiers = [conflicts > 0, unsupportedCount > 0, assumptions > 0].filter(Boolean).length;
  const count = counts.total, shownCount = flags.length, breakdown = said(flagBreakdown(counts)), currentFlag = flagAt >= 0 ? flagAt : 0;
  const switchFilter = (next: 'all' | 'conflict' | 'unsupported' | 'assumption') => {
    setFilter(next);
    setFlagAt(-1);
  };
  return <div className="evs" ref={root}>
    <div className={count ? 'why bad flag-bar' : 'why'}>
      <div className="flag-bar-head">
        <div>{count ? <><b>Needs review · {count}{breakdown ? ` (${breakdown})` : ''}.</b> {count === 1 ? 'It is' : 'They are'} underlined below. </> : got.reader ? <><b>No unresolved claims were detected.</b> </> : null}<span className="g">{got.reader ? `Programs followed the numbers and quotes. ${got.reader} read the rest, and that can be wrong.` : 'Programs followed the numbers and quotes. No second agent has looked for other claims without a source in this version.'}</span></div>
        <p className="g flag-note">Computed means the arithmetic checks out. Verify the inputs separately. Years and whole numbers under 100 are usually skipped. Signs, percentages and calculations can bring them into review.</p>
      </div>
      {(conflicts > 0 || tiers > 1) && <div className="flag-bar-mid">
        {conflicts > 0 && <p><b>Check first</b> · Possible conflicts with calculations or sources · {conflicts}</p>}
        {tiers > 1 && <div className="seg flag-filters" role="group" aria-label="Filter flags">
          <button type="button" aria-pressed={filter === 'all'} onClick={() => switchFilter('all')}>All ({count})</button>
          {conflicts > 0 && <button type="button" aria-pressed={filter === 'conflict'} onClick={() => switchFilter('conflict')}>Conflicts ({conflicts})</button>}
          {unsupportedCount > 0 && <button type="button" aria-pressed={filter === 'unsupported'} onClick={() => switchFilter('unsupported')}>Unsupported ({unsupportedCount})</button>}
          {assumptions > 0 && <button type="button" aria-pressed={filter === 'assumption'} onClick={() => switchFilter('assumption')}>Assumptions ({assumptions})</button>}
        </div>}
      </div>}
      {current && current.occurrences > 1 && <p className="g flag-note">This flag appears {current.occurrences} times. All occurrences are underlined.</p>}
      {got.chosen && <p className="g flag-note">Selected option {got.chosen} · {selected} flags. Alternatives · {alternatives}. Shared text · {count - selected - alternatives}.</p>}
      {shownCount > 0 && <div className="flag-bar-nav">
        {shownCount > 1 && <select className="inp flag-choose" aria-label="View flagged text" value={flagAt}
          onChange={(e) => focusFlag(Number(e.target.value))}>
          <option value={-1} disabled>View flagged text</option>
          {flags.map((f, i) => <option key={i} value={i}>
            {i + 1} · {f.priority === 'conflict' ? '⚠ ' : ''}{f.words.slice(0, 45)} · {said(f.says).slice(0, 80)}
          </option>)}
        </select>}
        <div className="row flag-nav" role="group" aria-label="Flagged passages">
          <span className="g" aria-live="polite">{flagAt >= 0 && optionLabel(got.blocks[flags[flagAt]?.block ?? -1]?.option)} {flagAt >= 0 ? `Flag ${flagAt + 1} of ${shownCount}` : `${shownCount} ${shownCount === 1 ? 'flag' : 'flags'}`}</span>
          {shownCount === 1
            ? <button className="b sm" onClick={() => focusFlag(0)}>{flagAt < 0 ? 'Jump to flag' : 'Show flag'}</button>
            : <><button className="b sm" onClick={() => focusFlag((currentFlag - 1 + shownCount) % shownCount)}>Previous flag</button>
              <button className="b sm" onClick={() => focusFlag(flagAt < 0 ? 0 : (flagAt + 1) % shownCount)}>{flagAt < 0 ? 'Jump to first flag' : 'Next flag'}</button></>}
        </div>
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
      <ul>{b.option && <li><b>{optionLabel(b.option)}</b></li>}{b.page && onPage && <li><button className="lk" onClick={() => onPage(b.page!)}>PDF page {b.page}</button></li>}{grouped(b.marks).map((g) => { const m = g[0]!, key = markKey(i, m), words = g.map((x) => x.words).filter(Boolean), short = words.filter((w) => w.length < 20), idx = flags.findIndex((f) => f.key === key); return <li key={key} className={`${m.kind}${m.reviewAs ? ' assumption' : ''}${open === key ? ' cur' : ''}`}><button aria-expanded={open === key} aria-current={flags[flagAt]?.key === key ? 'location' : undefined} onClick={() => { setOpen(open === key ? null : key); if (idx >= 0) setFlagAt(idx); }}><b>{m.reviewAs === 'Allocation' ? 'Allocation' : m.reviewAs === 'Assumption' ? 'Assumption' : LABEL[m.kind]}</b> <span>{short.length > 0 && `${short.slice(0, 4).join(', ')}${short.length > 4 ? ` and ${short.length - 4} more` : ''}: `}{m.says}</span></button>
        {open === key && m.kind === 'unverified' && g.filter((x) => /\d/.test(x.words) && x.words.length <= 40).map((x) => <ClaimLabel key={JSON.stringify([project, id, sha, i, x.words])} storage={JSON.stringify(['trellis.number', project, id, sha, i, x.words])} words={x.words} />)}
        {open === key && m.chain.length > 0 && <ol>{m.chain.map((c, k) => <li key={k}>{c.step ? <button className="lk" onClick={() => onOpen(c.step)}>{c.says}</button> : c.says}</li>)}</ol>}
        {m.kind === 'unverified' && onReword && <button className="lk" onClick={() => onReword(flags[flagAt]?.key === key ? flags[flagAt]!.words : words[0] ?? '', m.says, b.text)}>Reword to match</button>}</li>; })}
        {onMarkPassage && !heading && quote.length >= 3 && <li className="mark-item"><button type="button" className="lk mark-btn" onClick={() => {
          const res = onMarkPassage(quote, section, b.raw);
          setMarkNote(res.ok ? { block: i, ok: true, text: 'Marked for revision — describe your change below.' } : { block: i, ok: false, text: res.reason });
        }}>{isMarkedBlock ? 'Marked to revise' : 'Mark to revise'}</button>
          {localNote && <div className={localNote.ok ? 'mark-inline-ok' : 'mark-inline-err'} role={localNote.ok ? 'status' : 'alert'}><span>{localNote.text}</span>{!localNote.ok && <button type="button" className="lk" onClick={() => setMarkNote(null)}>Dismiss</button>}</div>}
        </li>}</ul></div>;
    })}
  </div>;
}

/** A reader's local classification never turns an unsupported number into verified evidence. */
function ClaimLabel({ storage, words }: { storage: string; words: string }) {
  const [problem, setProblem] = useState(false);
  const [label, setLabel] = useState(() => {
    try { return localStorage.getItem(storage) ?? ''; } catch { return ''; }
  });
  return <label className="g">Your label for {words}
    <select className="inp" value={label} onChange={(e) => {
      const next = e.target.value;
      setLabel(next);
      try {
        if (next) localStorage.setItem(storage, next);
        else localStorage.removeItem(storage);
        setProblem(false);
      } catch { setProblem(true); }
    }}>
      <option value="">Unclassified</option><option value="target">Target</option><option value="estimate">Estimate</option><option value="derived">Derived value</option><option value="sourced">Sourced fact</option>
    </select>
    {problem ? 'Could not save this label.' : 'On this device only. Verification is unchanged.'}
  </label>;
}
