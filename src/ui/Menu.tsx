// What a right click or overflow menu offers. Portaled to document.body so fixed coordinates are never shifted by animated/transformed ancestors.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/** Null is a line between two groups. text: it is asked for first, and this is what stands there. */
export type Entry = { label: string; go: (text: string) => unknown; off?: boolean; text?: string; hint?: string } | null;

export function Menu({ x, y, name, items, onClose, className, align = 'left' }: { className?: string; x: number; y: number; /** What it is about. */ name: string; items: Entry[]; onClose: () => void; /** Align menu's right edge to x instead of its left edge. */ align?: 'left' | 'right' }) {
  const was = useRef(document.activeElement), box = useRef<HTMLDivElement>(null), [asking, setAsking] = useState<Entry>(null), [text, setText] = useState('');
  useLayoutEffect(() => {
    const e = box.current!;
    const position = () => {
      // The anchor and viewport are in screen coordinates, the menu uses the app's text scale.
      const zoom = Number(document.documentElement.style.getPropertyValue('--zoom')) || 1;
      const left = x / zoom - (align === 'right' ? e.offsetWidth : 0);
      // The menu lives outside the workspace padding. Keep it clear of the camera and home indicator.
      e.style.left = `clamp(calc(8px + var(--safe-left, 0px)), ${left}px, calc(${innerWidth / zoom - e.offsetWidth - 8}px - var(--safe-right, 0px)))`;
      e.style.top = `clamp(calc(8px + var(--safe-top, 0px)), ${y / zoom}px, calc(${innerHeight / zoom - e.offsetHeight - 8}px - var(--safe-bottom, 0px)))`;
    };
    position();
    const first = e.querySelector<HTMLElement>('input, button:enabled'); first?.focus({ preventScroll: true }); if (first instanceof HTMLInputElement) first.select();
    // Opening the software keyboard resizes the web view while renaming.
    window.addEventListener('resize', position);
    return () => window.removeEventListener('resize', position);
  }, [x, y, align, asking]);
  useEffect(() => {
    const out = (e: Event) => { if (!(e.target instanceof Node && box.current?.contains(e.target))) onClose(); };
    window.addEventListener('pointerdown', out, true); window.addEventListener('blur', onClose);
    return () => { window.removeEventListener('pointerdown', out, true); window.removeEventListener('blur', onClose); };
  }, [onClose]);
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); if (was.current instanceof HTMLElement) was.current.focus(); return; }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!step || asking) return;
    e.preventDefault(); const all = [...box.current!.querySelectorAll<HTMLElement>('button:enabled')]; all[(all.indexOf(document.activeElement as HTMLElement) + step + all.length) % all.length]?.focus();
  };
  const run = (i: Entry, said = '') => { onClose(); void i!.go(said); };
  return createPortal(<div ref={box} className={className ? `menu ${className}` : 'menu'} role={asking ? 'dialog' : 'menu'} aria-label={name} onKeyDown={key} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}>
    {asking ? <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) run(asking, text.trim()); }}>{asking.hint && <small className="g">{asking.hint}</small>}<input className="inp" aria-label="New name" maxLength={60} value={text} onChange={(e) => setText(e.target.value)} /><div className="row"><button type="button" className="b sm" onClick={onClose}>Cancel</button><button className="b k sm" disabled={!text.trim()}>{asking.label}</button></div></form>
      : items.map((i, n) => (i ? <button key={n} type="button" role="menuitem" disabled={i.off} onClick={() => { if (i.text === undefined) run(i); else { setText(i.text); setAsking(i); } }}>{i.label}</button> : <hr key={n} />))}
  </div>, document.body);
}
