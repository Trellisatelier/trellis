// The logo is two interlocked loops. Logo is the small mark; Knot is the coordinator, with threads moving through it.
const FRONT = ['M3 12 12 3', 'M3 24 24 3', 'M12 33 33 12', 'M24 33 33 24'];
const BACK = ['M3 12 24 33', 'M12 3 33 24', 'M3 24 12 33', 'M24 3 33 12'];
const THREADS = ['#fff', '#ffb796', '#7fe6d2', '#ffdb7d'];

export const Logo = () => (
  <svg viewBox="0 0 36 36" width="28" height="28" aria-hidden="true" fill="none" stroke="var(--k1)" strokeWidth="4.6" strokeLinecap="round">
    <path d={FRONT.join('')} />
    <path d={BACK.join('')} opacity=".72" />
  </svg>
);

export const Knot = ({ busy = false }) => (
  <svg className={busy ? 'knot fast' : 'knot'} viewBox="0 0 36 36" fill="none" strokeLinecap="round" aria-hidden="true">
    <g strokeWidth="4.4">{[...FRONT, ...BACK].map((d, i) => <path key={d} d={d} stroke={i < 4 ? 'var(--k1)' : 'var(--k2)'} />)}</g>
    <g className="kl" strokeWidth="2.2">
      {[...FRONT, ...BACK].map((d, i) => <path key={d} d={d} stroke={THREADS[(i + (i >> 2)) % 4]} style={{ animationDelay: `-${(i * 0.7).toFixed(1)}s` }} />)}
    </g>
  </svg>
);
