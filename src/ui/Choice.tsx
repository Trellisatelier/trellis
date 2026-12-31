// A decision: the options side by side, and who would choose what. A strand forks from the finding into each of them.
import { useRef, useState, type CSSProperties } from 'react';
import { commentsOf } from '../shared/rulings.ts';
import { directions, letter, type Choosing } from '../shared/choice.ts';
import type { Step } from '../shared/types.ts';
import { modelsOf } from '../shared/plan.ts';
import { list } from './bridge.ts';
import { hue } from '../shared/who.ts';

export function Choice({ c, s, onPick, again }: { c: Choosing; s: Step; /** What another choice would mean, once this is decided. */ again?: string | undefined; /** Missing for an older version, or while it cannot be changed. */ onPick?: (letter: string, added: string) => void }) {
  const [added, setAdded] = useState(c.added ?? '');
  const box = useRef<HTMLDivElement>(null);
  const n = c.options.length, many = n > 4, color = (who: string) => modelsOf(s).find((m) => m.name === who)?.provider ?? 'you';
  return <div className="pick" ref={box}><h2>{c.question}</h2>{s.ideas && c.views.length < 2 + Number(!!s.third) && <p className="why">Incomplete vote · {c.views.length} of {s.third ? 3 : 2} opinions received. All completed ideas remain available.</p>}<p>{c.finding}</p>{c.options.some((o) => o.like) && <p className="g">These {n} ideas go in {directions(c)} {directions(c) === 1 ? 'direction' : 'different directions'}. Those that are much alike stand side by side, with what only each of them has.</p>}
    {c.added && <p><b>This counts as well:</b> {c.added}</p>}
    {onPick && c.chosen && <p className="g">{`You can still take another ${s.ideas ? 'idea' : 'option'}. ${again}`}</p>}
    {c.short && <><div className="data brief"><table><thead><tr><th>Idea</th><th>Cost</th><th>Time</th><th>Main risk</th><th>Fit</th><th>Would choose it</th></tr></thead><tbody>{c.options.map((o, i) => o.brief && <tr key={i} className={c.chosen === letter(i) ? 'on' : undefined}><td><button className="lk" onClick={() => box.current?.querySelectorAll('.ways section')[i]?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>{letter(i)}. {o.name}</button></td><td>{o.brief.cost}</td><td>{o.brief.time}</td><td>{o.brief.risk}</td><td>{o.brief.fit}</td><td>{list(c.views.filter((v) => v.pick === letter(i)).map((v) => v.who))}</td></tr>)}</tbody></table></div><p className="g">{`${c.short} judged this from the ideas below. No program checked it.`}</p></>}
    {onPick && <div className="gb besides"><textarea aria-label="What else counts for your choice" rows={1} value={added} placeholder="If something else counts, say it here before you choose. For example: take over the timeline of another option." onChange={(e) => setAdded(e.target.value)} /></div>}
    {!many && <svg className="fork" viewBox={`0 0 ${n * 100} 40`} preserveAspectRatio="none" aria-hidden="true">{c.options.map((_, i) => <path key={i} className={c.chosen === letter(i) ? 'on' : c.chosen ? 'off' : ''} d={`M${n * 50} 0 C${n * 50} 26 ${i * 100 + 50} 14 ${i * 100 + 50} 40`} />)}</svg>}
    <div className="ways" style={{ '--n': many ? 3 : n } as CSSProperties}>{c.options.map((o, i) => { const l = letter(i), views = c.views.filter((v) => v.pick === l), mine = c.chosen === l; return <section key={l} className={mine ? 'on' : c.chosen ? 'off' : ''}>
      <div className="hd"><h3>{l}. {o.name}</h3>{mine ? <b>{c.chooser ? `${c.chooser} chose this` : 'You chose this'}</b> : onPick && <button className={!c.chosen && views.length === c.views.length && views.length > 1 ? 'b k' : 'b'} onClick={() => onPick(l, added)}>{c.chosen ? `Take ${l} instead` : `Choose ${l}`}</button>}</div>{o.by && <p className="g"><i className="dot" style={{ background: hue(color(o.by)) }} /> Proposed by {o.by}</p>}<p>{o.what}</p>{o.like && <p className="alike"><b>Much like {list(o.like)}.</b> {o.shared} <b>Only here:</b> {o.special}</p>}<dl><dt>In its favor</dt><dd>{o.good}</dd><dt>Risk</dt><dd>{o.risk}</dd></dl>
      {views.length > 0 && <p className="g">{views.map((v) => <i key={v.who} className="dot" style={{ background: hue(color(v.who)) }} />)} {list(views.map((v) => v.who))} would choose this.</p>}
</section>; })}</div>
    {c.views.map((v) => <p key={v.who} className="g"><b>{v.who}</b> would choose {v.pick}. {v.why}</p>)}
    {!c.chosen && c.views.length > 1 && <p className="g">{s.ideas ? 'None of them saw the other ideas before proposing its own, and none was told who proposed what.' : 'Each agent chose on its own. The second had not seen what the first recommends.'}</p>}</div>;
}

/** Every comment of a panel in one list, so that you can decide on them in one place before the next step starts. */
export function Rulings({ text, value, onChange }: { text: string; value: string[]; onChange: (all: string[]) => void }) {
  const all = commentsOf(text); if (!all.length) return null;
  const kinds = [...new Set(all.map((c) => c.kind))];
  return <details className="rulings" open={value.length > 0 || undefined}><summary><b>{all.length === 1 ? 'Decide on 1 comment' : `Decide on ${all.length} comments`}</b> <span className="g">{value.length ? `${value.length} decided.` : ''} Later steps follow your decisions. What you leave open is up to the next writer.</span></summary>
    {kinds.map((k) => <section key={k}><h3>{k}</h3>{all.filter((c) => c.kind === k).map((c) => { const mine = value.find((x) => x.startsWith(`${c.line}:`))?.split(':')[1] ?? ''; return <div className="ruling" key={c.line}>
      <div><b>{c.where}</b> <span className="g">{c.by}</span><p>{c.says}</p></div>
      <select className="inp" aria-label={`Decision on ${c.where}`} value={mine} onChange={(e) => onChange([...value.filter((x) => !x.startsWith(`${c.line}:`)), ...(e.target.value ? [`${c.line}:${e.target.value}`] : [])])}>
        <option value="">Not decided</option><option value="do">Make this change</option><option value="not">Do not change it</option><option value="mine">I will settle it</option></select></div>; })}</section>)}
  </details>;
}
