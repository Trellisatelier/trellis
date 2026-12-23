// A decision: the options side by side, and who would choose what. A strand forks from the finding into each of them.
import type { CSSProperties } from 'react';
import { directions, letter, type Choosing } from '../shared/choice.ts';
import type { Step } from '../shared/types.ts';
import { modelsOf } from '../shared/plan.ts';
import { list } from './bridge.ts';
import { hue } from '../shared/who.ts';

export function Choice({ c, s, onPick }: { c: Choosing; s: Step; /** Missing once it is decided, or for an older version. */ onPick?: (letter: string) => void }) {
  const n = c.options.length, many = n > 4, color = (who: string) => modelsOf(s).find((m) => m.name === who)?.provider ?? 'you';
  return <div className="pick"><h2>{c.question}</h2><p>{c.finding}</p>{c.options.some((o) => o.like) && <p className="g">These {n} ideas go in {directions(c)} {directions(c) === 1 ? 'direction' : 'different directions'}. Those that are much alike stand side by side, with what only each of them has.</p>}
    {!many && <svg className="fork" viewBox={`0 0 ${n * 100} 40`} preserveAspectRatio="none" aria-hidden="true">{c.options.map((_, i) => <path key={i} className={c.chosen === letter(i) ? 'on' : c.chosen ? 'off' : ''} d={`M${n * 50} 0 C${n * 50} 26 ${i * 100 + 50} 14 ${i * 100 + 50} 40`} />)}</svg>}
    <div className="ways" style={{ '--n': many ? 3 : n } as CSSProperties}>{c.options.map((o, i) => { const l = letter(i), views = c.views.filter((v) => v.pick === l), mine = c.chosen === l; return <section key={l} className={mine ? 'on' : c.chosen ? 'off' : ''}>
      <div className="hd"><h3>{l}. {o.name}</h3>{mine ? <b>{c.chooser ? `${c.chooser} chose this` : 'You chose this'}</b> : onPick && <button className={views.length === c.views.length && views.length > 1 ? 'b k' : 'b'} onClick={() => onPick(l)}>Choose {l}</button>}</div>{o.by && <p className="g"><i className="dot" style={{ background: hue(color(o.by)) }} /> Proposed by {o.by}</p>}<p>{o.what}</p>{o.like && <p className="alike"><b>Much like {list(o.like)}.</b> {o.shared} <b>Only here:</b> {o.special}</p>}<dl><dt>In its favor</dt><dd>{o.good}</dd><dt>Risk</dt><dd>{o.risk}</dd></dl>
      {views.length > 0 && <p className="g">{views.map((v) => <i key={v.who} className="dot" style={{ background: hue(color(v.who)) }} />)} {list(views.map((v) => v.who))} would choose this.</p>}
</section>; })}</div>
    {c.views.map((v) => <p key={v.who} className="g"><b>{v.who}</b> would choose {v.pick}. {v.why}</p>)}
    {!c.chosen && c.views.length > 1 && <p className="g">{s.ideas ? 'None of them saw the other ideas before proposing its own, and none was told who proposed what.' : 'Each agent chose on its own. The second had not seen what the first recommends.'}</p>}</div>;
}
