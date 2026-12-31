import { useLayoutEffect, useRef, useState } from 'react';

export type GraphPosition = { percent: number; left: number; top: number };

const levels = [25, 33, 50, 67, 75, 90, 100, 110, 125, 150, 175, 200, 250];
const min = levels[0]!, max = levels.at(-1)!;
const current = (paper: HTMLElement) => Math.round((Number(paper.style.zoom) || 1) * 100);

/** A pinch belongs to the viewer only when both fingers started inside it. Keep one-finger scrolling native. */
export function pinchZoom(view: HTMLElement, readPercent: () => number, change: (target: number, center: { clientX: number; clientY: number }) => void) {
  let pinch: { distance: number; percent: number; clientX: number; clientY: number } | undefined;
  const start = (e: TouchEvent) => {
    pinch = undefined;
    if (e.touches.length !== 2) return;
    const a = e.touches[0]!, b = e.touches[1]!;
    if (!view.contains(a.target as Node) || !view.contains(b.target as Node)) return;
    const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    if (!distance) return;
    e.preventDefault();
    pinch = { distance, percent: readPercent(), clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 };
  };
  const move = (e: TouchEvent) => {
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();
    const a = e.touches[0]!, b = e.touches[1]!;
    const ratio = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / pinch.distance;
    const next = Math.max(Math.min(pinch.percent, min), Math.min(max, Math.round(pinch.percent * ratio)));
    if (next !== readPercent()) change(next, pinch);
  };
  const end = () => { pinch = undefined; };
  view.addEventListener('touchstart', start, { passive: false });
  view.addEventListener('touchmove', move, { passive: false });
  view.addEventListener('touchend', end);
  view.addEventListener('touchcancel', end);
  return () => {
    view.removeEventListener('touchstart', start);
    view.removeEventListener('touchmove', move);
    view.removeEventListener('touchend', end);
    view.removeEventListener('touchcancel', end);
  };
}

/** Shared by Weave and the PDF reader. Each viewer owns its scale and scroll position. */
export function ZoomButtons({ percent, change }: { percent: number; change: (n: number) => void }) {
  const smaller = levels.findLast((n) => n < percent), larger = levels.find((n) => n > percent);
  return <>
    <button aria-label="Zoom out" title="Zoom out" disabled={!smaller} onClick={() => change(smaller!)}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h12" /></svg>
    </button>
    <button className="zoom-level" aria-label="Reset zoom" title="Reset zoom" onClick={() => change(100)}><span aria-live="polite">{percent}%</span></button>
    <button aria-label="Zoom in" title="Zoom in" disabled={!larger} onClick={() => change(larger!)}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h12M10 4v12" /></svg>
    </button>
  </>;
}

/** Only the drawing scales. Keep the same point under the pointer, or at the center for the toolbar. */
export function useGraphZoom(enabled: boolean, position?: React.RefObject<GraphPosition | null>) {
  const viewport = useRef<HTMLDivElement>(null), canvas = useRef<HTMLDivElement>(null);
  const [percent, setPercent] = useState(100);
  const remember = () => {
    if (!position) return;
    const view = viewport.current!;
    position.current = { percent: current(canvas.current!), left: view.scrollLeft, top: view.scrollTop };
  };
  const change = (target: number, pointer?: { clientX: number; clientY: number }) => {
    const view = viewport.current!, paper = canvas.current!;
    const box = view.getBoundingClientRect(), before = paper.getBoundingClientRect();
    const x = pointer?.clientX ?? box.left + box.width / 2, y = pointer?.clientY ?? box.top + box.height / 2;
    const u = (x - before.left) / before.width, v = (y - before.top) / before.height;
    // Apply immediately so a burst of wheel events always measures the latest drawing.
    paper.style.zoom = String(target / 100);
    const after = paper.getBoundingClientRect(), scale = box.width / view.offsetWidth;
    view.scrollBy((after.left + u * after.width - x) / scale, (after.top + v * after.height - y) / scale);
    setPercent(target);
    remember();
  };
  const fit = () => {
    const view = viewport.current!, paper = canvas.current!;
    const ratio = Math.min(1, view.offsetWidth / paper.offsetWidth, view.offsetHeight / paper.offsetHeight);
    change(Math.max(1, Math.floor(100 * ratio)));
    view.scrollTo(0, 0);
  };
  const smaller = levels.findLast((n) => n < percent), larger = levels.find((n) => n > percent);
  const key = (e: React.KeyboardEvent) => {
    if (!enabled || e.altKey || (e.target as HTMLElement).closest('dialog, input, textarea, select, [contenteditable]')) return;
    const target = e.key === '-' ? smaller : e.key === '+' || e.key === '=' ? larger : e.key === '0' ? 100 : undefined;
    if (target !== undefined) { e.preventDefault(); change(target); }
  };
  useLayoutEffect(() => {
    if (!enabled) return;
    const view = viewport.current!, paper = canvas.current!;
    // Opening a step or the list can unmount the full graph. The compact map scrolls independently.
    const saved = position?.current;
    if (saved) {
      paper.style.zoom = String(saved.percent / 100);
      setPercent(saved.percent);
      view.scrollTo(saved.left, saved.top);
    }
    let remainder = 0;
    const wheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !e.deltaY) return;
      e.preventDefault();
      const now = current(paper);
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
      const next = Math.max(Math.min(now, min), Math.min(max, (now + remainder) * Math.exp(-Math.max(-100, Math.min(100, delta)) / 400)));
      remainder = next - Math.round(next);
      if (Math.round(next) !== now) change(Math.round(next), e);
    };
    const stopPinch = navigator.maxTouchPoints ? pinchZoom(view, () => current(paper), change) : undefined;
    view.addEventListener('wheel', wheel, { passive: false });
    view.addEventListener('scroll', remember);
    return () => {
      stopPinch?.();
      view.removeEventListener('wheel', wheel);
      view.removeEventListener('scroll', remember);
    };
  }, [enabled, position]);

  // The background pans. Steps and threads keep their own drag and click gestures.
  const pan = useRef<{ x: number; y: number; scale: number } | null>(null);
  const background = enabled ? {
    onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
      const view = viewport.current!;
      if (e.button || e.ctrlKey || e.pointerType === 'touch' || !e.isPrimary || (e.target as Element).closest('button,.link-hit')) return;
      if (view.scrollWidth <= view.clientWidth && view.scrollHeight <= view.clientHeight) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const scale = view.getBoundingClientRect().width / view.offsetWidth;
      pan.current = { x: view.scrollLeft + e.clientX / scale, y: view.scrollTop + e.clientY / scale, scale };
    },
    onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
      const origin = pan.current;
      if (origin && e.currentTarget.hasPointerCapture(e.pointerId)) viewport.current!.scrollTo(origin.x - e.clientX / origin.scale, origin.y - e.clientY / origin.scale);
    },
    onLostPointerCapture() { pan.current = null; },
  } : {};
  const controls = enabled && <div className="graph-zoom zoom-controls" role="group" aria-label="Graph zoom" dir="ltr" onKeyDown={key}>
    <ZoomButtons percent={percent} change={change} />
    <button aria-label="Fit graph to view" title="Fit graph to view" onClick={fit}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 8V4h4m6 0h4v4m0 4v4h-4m-6 0H3v-4" /></svg>
    </button>
  </div>;
  return { viewport, canvas, key, controls, background, scale: enabled ? percent / 100 : 1 };
}
