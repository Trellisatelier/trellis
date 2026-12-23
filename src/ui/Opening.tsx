// The logo is the middle of a pattern that repeats without end. Eight strands cross the window and pull tight into it,
// one for each thing that must be ready. A strand comes only when its thing really is.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PARTS, type Part, type Ready } from '../shared/types.ts';
import { app, list } from './bridge.ts';
import { Knot } from './Logo.tsx';
import { still } from './look.ts';
import './opening.css';

const R = Math.SQRT2, FROM = -152, TO = 188;
// direction, line, and where the strand's visible part starts and ends in the logo
const LINES = [['/', 27, 3, 24], ['\\', 9, 3, 24], ['/', 45, 12, 33], ['\\', -9, 12, 33], ['/', 15, 3, 12], ['\\', -21, 24, 33], ['/', 57, 24, 33], ['\\', 21, 3, 12]] as const;
const INFO: Record<Part, [name: string, doing: string, color: string]> = {
  folder: ['Folder', 'opening your project', 'you'], claude: ['Claude', 'connecting Claude', 'claude'], files: ['Files', 'checking files for changes', 'you'], codex: ['Codex', 'connecting Codex', 'codex'],
  history: ['History', 'reading project history', 'you'], limits: ['Limits', 'testing the limits on agents', 'comp'], settings: ['Settings', 'applying your settings', 'you'], computer: ['This computer', 'checking this computer', 'comp'],
};
const at = (k: string, c: number, x: number, o = 0) => `${(x + o / R).toFixed(2)} ${((k === '/' ? c - x : c + x) + (k === '/' ? o / R : -o / R)).toFixed(2)}`;

function lattice() {
  const out: { d: string[]; delay: string; back: boolean; gap: string; key: string }[] = [];
  for (const k of ['/', '\\']) for (let n = -5; n < 6; n++) (k === '/' ? [15, 27] : [-21, -9]).forEach((b, i) => {
    const c = b + 30 * n, far = Math.abs(c - (k === '/' ? 36 : 0)) / R; if (far > 124) return;
    const u = k === '/' ? (i ? -21 : -9) : i ? 27 : 15; let x = k === '/' ? (c - u) / 2 : (u - c) / 2; while (x > -125) x -= 15; // over and under alternate at every crossing
    out.push({ key: `${k}${c}`, back: (n + i) % 2 === 0, gap: `${(30 / R - 4.4).toFixed(2)} 4.4`, delay: `${(far * 0.006 + (k === '/' ? 0 : 0.25)).toFixed(2)}s`, d: [-0.95, 0, 0.95].map((o) => `M${at(k, c, x + 2.2 / R, o)}L${at(k, c, 161, o)}`) });
  });
  return out;
}

export function Opening({ leave, onGone, retry }: { /** The app behind is ready to be shown. */ leave: boolean; onGone: () => void; retry: () => void }) {
  const [ready, setReady] = useState<Partial<Record<Part, Ready>>>({}), [out, setOut] = useState(false), [fly, setFly] = useState(''), me = useRef<HTMLDivElement>(null), grid = useMemo(lattice, []);
  const have = PARTS.filter((p) => ready[p]), bad = have.filter((p) => !ready[p]!.ok), whole = have.length === PARTS.length && bad.every((p) => ready[p]!.chosen), halt = leave && !whole && bad.length > 0;
  useEffect(() => app.onReady((r) => setReady((x) => ({ ...x, [r.part]: r }))), []);
  const quiet = still();
  /** The finished logo moves onto the logo of the page behind, wherever that is. */
  const go = useCallback(() => {
    const a = me.current?.querySelector('.knot')?.getBoundingClientRect(), b = document.querySelector('.foot .msg .knot, .page .cen .knot')?.getBoundingClientRect(), zoom = (me.current as { currentCSSZoom?: number } | null)?.currentCSSZoom ?? 1;
    if (a && b) setFly(`translate(${(b.x + b.width / 2 - a.x - a.width / 2) / zoom}px, ${(b.y + b.height / 2 - a.y - a.height / 2) / zoom}px) scale(${b.width / a.width})`);
    setOut(true);
  }, []);
  useEffect(() => { if (leave && whole) { const t = setTimeout(go, quiet ? 0 : 1500); return () => clearTimeout(t); } }, [leave, whole, quiet, go]);
  useEffect(() => { if (out) { const t = setTimeout(onGone, quiet ? 0 : 900); return () => clearTimeout(t); } }, [out, onGone, quiet]);
  useEffect(() => { if (!leave || !whole) return; const skip = go; window.addEventListener('keydown', skip); window.addEventListener('pointerdown', skip); return () => { window.removeEventListener('keydown', skip); window.removeEventListener('pointerdown', skip); }; }, [leave, whole, go]);

  const strand = (i: number) => {
    const [k, c, x1, x2] = LINES[i]!, back = i % 4 > 1, e = 1.55, a = (back ? TO - x2 - e : x1 - e - FROM) * R, line = (o: number) => `M${at(k, c, back ? TO : FROM, o)}L${at(k, c, back ? FROM : TO, o)}`;
    return <g key={i} className={ready[PARTS[i]!]?.ok ? 'ls on' : 'ls'} style={{ '--L': `${((TO - FROM) * R).toFixed(1)}px`, '--a': `${a.toFixed(1)}px`, '--w': `${((x2 - x1 + 2 * e) * R).toFixed(1)}px`, stroke: `var(--${INFO[PARTS[i]!][2]})` } as React.CSSProperties}><path className="lk0" d={line(0)} />{[-1.86, -0.93, 0, 0.93, 1.86].map((o) => <path key={o} d={line(o)} />)}</g>;
  };
  const down = [1, 3, 5, 7], up = [0, 2, 4, 6], cross = (i: number) => { const c = LINES[i]![1], j = [-21, -9, 9, 21].indexOf(c); return [15, 27, 45, 57].filter((_, n) => (n + j) % 2).map((q) => [(q - c) / 2, (q + c) / 2] as const).map(([x, y]) => `M${x - 5.2} ${y}L${x} ${y - 5.2}L${x + 5.2} ${y}L${x} ${y + 5.2}z`).join(''); };
  const box = { viewBox: '-152 -152 340 340', fill: 'none', 'aria-hidden': true } as const, waiting = PARTS.filter((p) => !ready[p]).map((p) => INFO[p][1]), doing = list(waiting.slice(0, 2));
  return (
    <div className={`load${whole ? ' full' : ''}${halt ? ' halt' : ''}${out ? ' out' : ''}`}>
      <svg className="lat" {...box}>{grid.map((g) => <g key={g.key} className={g.back ? 'z' : 'a'} style={{ '--d': g.delay } as React.CSSProperties}>{g.d.map((d) => <path key={d} d={d} strokeDasharray={g.gap} />)}</g>)}</svg>
      <div className="lw" ref={me} style={{ transform: fly }}><svg className="core" {...box}><defs>{down.map((i) => <clipPath key={i} id={`over${i}`}><path d={cross(i)} /></clipPath>)}</defs>{down.map(strand)}{up.map(strand)}{down.map((i) => <g key={i} clipPath={`url(#over${i})`}>{strand(i)}</g>)}</svg><Knot /></div>
      <div className="lt0" role="status"><h1>Trellis</h1>
        {halt ? bad.map((p) => <p key={p}>{ready[p]!.note}</p>) : <p>{whole ? bad.length ? `${list(bad.map((p) => INFO[p][0]))} ${bad.length > 1 ? 'are' : 'is'} disconnected, as you chose` : 'Everything is ready' : doing && doing[0]!.toUpperCase() + doing.slice(1)}</p>}
        {halt && <div><button className="b k" onClick={() => { setReady({}); retry(); }}>Try again</button><button className="b" onClick={go}>Continue without it</button></div>}</div>
      <ul className="lg">{PARTS.map((p, i) => <li key={p} className={ready[p]?.ok ? 'on' : ready[p] ? 'no' : ''}><i style={{ '--c': `var(--${INFO[p][2]})`, '--r': `${i % 2 ? -45 : 45}deg` } as React.CSSProperties} />{INFO[p][0]}{ready[p] && !ready[p]!.ok ? ready[p]!.chosen ? ': disconnected' : ': not ready' : ''}</li>)}</ul>
    </div>
  );
}
