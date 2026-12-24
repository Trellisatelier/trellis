// AI-designed editable slide deck viewer, inline editor, and visual region marker (*.slides.json).
import { useEffect, useRef, useState } from 'react';
import { describeRegion } from '../shared/revision.ts';
import { formatSlideDeck, parseSlideDeck, SLIDE_LAYOUTS, SLIDE_THEMES, type SlideDeck, type SlideItem, type SlideLayout, type SlideTheme } from '../shared/slides.ts';
import type { RegionBox, RevisionTarget } from '../shared/types.ts';
import { useMade } from './Pages.tsx';

export const REGION_PRESETS: { label: string; box: RegionBox }[] = [
  { label: 'Whole slide', box: { x: 0.03, y: 0.04, w: 0.94, h: 0.92 } },
  { label: 'Title area', box: { x: 0.04, y: 0.04, w: 0.92, h: 0.24 } },
  { label: 'Center / Visual', box: { x: 0.08, y: 0.26, w: 0.84, h: 0.56 } },
  { label: 'Left half', box: { x: 0.04, y: 0.24, w: 0.45, h: 0.68 } },
  { label: 'Right half', box: { x: 0.51, y: 0.24, w: 0.45, h: 0.68 } },
  { label: 'Bottom', box: { x: 0.04, y: 0.68, w: 0.92, h: 0.26 } },
];

type Props = {
  id: string;
  which: number | 'draft';
  sha: string;
  text: string;
  initialPage?: number;
  onPageChange?: (page: number) => void;
  onSave?: ((deckJson: string) => Promise<boolean>) | undefined;
  onMarkTarget?: ((target: RevisionTarget) => void) | undefined;
};

export function DeckEditor({ id, which, sha, text, initialPage = 1, onPageChange, onSave, onMarkTarget }: Props) {
  const parsed = parseSlideDeck(text);
  const { figures } = useMade(id, which, sha);
  const [draft, setDraft] = useState<SlideDeck | null>(parsed);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [at, setAt] = useState(Math.max(1, initialPage));
  const [marking, setMarking] = useState(false);
  const [region, setRegion] = useState<RegionBox | null>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => { setDraft(parseSlideDeck(text)); setEditing(false); setMarking(false); setRegion(null); }, [text, sha]);
  const deck = editing && draft ? draft : parsed;
  const total = deck?.slides.length ?? 1;
  const clamp = (n: number) => Math.min(total, Math.max(1, n));
  useEffect(() => { setAt((cur) => clamp(cur)); }, [total]);
  useEffect(() => { onPageChange?.(at); }, [at, onPageChange]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.target as Element).closest?.('input, textarea, select, [role=tablist]') || e.metaKey || e.altKey) return;
      if (e.key === 'Escape' && marking) { e.preventDefault(); setMarking(false); setRegion(null); return; }
      if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); setAt((n) => clamp(n + 1)); }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); setAt((n) => clamp(n - 1)); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [total, marking]);

  if (!deck) return <div className="none"><p className="err">This editable slide deck could not be parsed as JSON. Switch to JSON view to inspect it.</p></div>;
  const slide = deck.slides[at - 1] ?? deck.slides[0]!;
  const figUrl = (file: string) => {
    const base = file.split('/').at(-1)!;
    return figures[base] ?? figures[base.replace(/\.pdf$/i, '.png')] ?? '';
  };

  const updateSlide = (patch: Partial<SlideItem>) => {
    setDraft((d) => (d ? { ...d, slides: d.slides.map((s, i) => (i === at - 1 ? { ...s, ...patch } : s)) } : d));
  };
  const addSlide = () => {
    setDraft((d) => {
      if (!d) return d;
      const next: SlideItem = { id: `slide-${Date.now().toString(36)}`, layout: 'bullets', title: `Slide ${d.slides.length + 1}`, points: ['Key point'] };
      const slides = [...d.slides.slice(0, at), next, ...d.slides.slice(at)];
      setAt(at + 1);
      return { ...d, slides };
    });
  };
  const removeSlide = () => {
    if (deck.slides.length <= 1) return;
    setDraft((d) => {
      if (!d || d.slides.length <= 1) return d;
      const slides = d.slides.filter((_, i) => i !== at - 1);
      setAt((cur) => Math.min(cur, slides.length));
      return { ...d, slides };
    });
  };
  const moveSlide = (delta: number) => {
    const to = at - 1 + delta;
    if (to < 0 || to >= deck.slides.length) return;
    setDraft((d) => {
      if (!d) return d;
      const slides = [...d.slides];
      const [item] = slides.splice(at - 1, 1);
      slides.splice(to, 0, item!);
      setAt(to + 1);
      return { ...d, slides };
    });
  };
  const commitEdits = () => {
    if (!draft || !onSave) return;
    setSaving(true);
    void onSave(formatSlideDeck(draft)).then((ok) => { if (ok) setEditing(false); }).finally(() => setSaving(false));
  };

  const relPoint = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) };
  };
  const sendMarked = () => {
    if (!region || !onMarkTarget) return;
    onMarkTarget({ kind: 'region', page: at, label: slide.title, region, version: which });
    setMarking(false);
    setRegion(null);
  };

  return (
    <div className="deck editable-deck">
      <ol aria-label="Slide outline">
        {deck.slides.map((s, i) => (
          <li key={s.id + i}>
            <button aria-current={at === i + 1 ? 'page' : undefined} onClick={() => setAt(i + 1)}>
              <i>{i + 1}</i>{s.title}
            </button>
          </li>
        ))}
      </ol>
      <div className="deck-main">
        <div className="deck-toolbar">
          <div className="row">
            {onSave && !editing && <button type="button" className="b sm" onClick={() => { setDraft(parsed); setEditing(true); setMarking(false); setRegion(null); }}>Edit slide</button>}
            {editing && <>
              <button type="button" className="b sm" onClick={addSlide}>+ Add slide</button>
              <button type="button" className="b sm" disabled={at <= 1} onClick={() => moveSlide(-1)}>Move up</button>
              <button type="button" className="b sm" disabled={at >= deck.slides.length} onClick={() => moveSlide(1)}>Move down</button>
              <button type="button" className="b sm" disabled={deck.slides.length <= 1} onClick={removeSlide}>Delete slide</button>
              <button type="button" className="b sm" disabled={saving} onClick={() => { setDraft(parsed); setEditing(false); }}>Cancel</button>
              <button type="button" className="b sm k" disabled={saving} onClick={commitEdits}>{saving ? 'Saving…' : 'Save edits'}</button>
            </>}
            {onMarkTarget && !editing && <button type="button" className={`b sm${marking ? ' k' : ''}`} aria-pressed={marking} onClick={() => { setMarking((m) => !m); setRegion(null); }}>{marking ? 'Cancel marking' : 'Mark region to revise'}</button>}
          </div>
          <span className="g">Editable AI slides · {deck.theme}</span>
        </div>

        {marking && (
          <div className="region-bar" role="region" aria-label="Mark slide region for revision">
            <span>Drag on Slide {at} or pick a region:</span>
            <div className="row">
              {REGION_PRESETS.map((p) => <button key={p.label} type="button" className="b sm" onClick={() => setRegion(p.box)}>{p.label}</button>)}
              {region && <button type="button" className="b sm k" onClick={sendMarked}>Revise {describeRegion(region)}</button>}
            </div>
          </div>
        )}

        <div className="deck-stage" ref={stageRef}>
          <div
            className={`deck-canvas theme-${deck.theme} layout-${slide.layout}${marking ? ' marking' : ''}`}
            onPointerDown={(e) => { if (!marking) return; const p = relPoint(e); drag.current = p; setRegion({ x: p.x, y: p.y, w: 0.02, h: 0.02 }); e.currentTarget.setPointerCapture(e.pointerId); }}
            onPointerMove={(e) => { if (!marking || !drag.current) return; const p = relPoint(e), a = drag.current; setRegion({ x: Math.min(a.x, p.x), y: Math.min(a.y, p.y), w: Math.max(0.02, Math.abs(p.x - a.x)), h: Math.max(0.02, Math.abs(p.y - a.y)) }); }}
            onPointerUp={() => { drag.current = null; }}
          >
            <header className="dc-head">
              <h2>{slide.title}</h2>
              <span className="dc-num">{at} / {deck.slides.length}</span>
            </header>
            <div className="dc-body">
              {slide.subtitle && <p className="dc-sub">{slide.subtitle}</p>}
              {slide.metrics && slide.metrics.length > 0 && (
                <div className="dc-metrics">
                  {slide.metrics.map((m, i) => (
                    <div key={i} className="dc-metric">
                      <strong className="dc-val">{m.value}</strong>
                      <span className="dc-lbl">{m.label}</span>
                      {m.note && <small className="dc-note">{m.note}</small>}
                    </div>
                  ))}
                </div>
              )}
              {slide.figure && (
                <figure className="dc-fig">
                  {figUrl(slide.figure.file)
                    ? <img src={figUrl(slide.figure.file)} alt={slide.figure.caption || slide.title} />
                    : <div className="dc-fig-miss">Figure: {slide.figure.file}</div>}
                  {slide.figure.caption && <figcaption>{slide.figure.caption}</figcaption>}
                </figure>
              )}
              {slide.table && (
                <table className="dc-table">
                  <thead><tr>{slide.table.headers.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
                  <tbody>{slide.table.rows.map((r, i) => <tr key={i}>{slide.table!.headers.map((_, k) => <td key={k}>{r[k] ?? ''}</td>)}</tr>)}</tbody>
                </table>
              )}
              {slide.points && slide.points.length > 0 && (
                slide.aside && slide.aside.length > 0
                  ? <div className="dc-cols"><ul>{slide.points.map((p, i) => <li key={i}>{p}</li>)}</ul><ul>{slide.aside.map((p, i) => <li key={i}>{p}</li>)}</ul></div>
                  : <ul className="dc-list">{slide.points.map((p, i) => <li key={i}>{p}</li>)}</ul>
              )}
            </div>
            {slide.citations && slide.citations.length > 0 && <footer className="dc-cite">{slide.citations.join(' · ')}</footer>}
            {marking && region && (
              <div className="region-box" style={{ left: `${region.x * 100}%`, top: `${region.y * 100}%`, width: `${region.w * 100}%`, height: `${region.h * 100}%` }} />
            )}
          </div>

          {slide.notes && !editing && <p className="dc-notes"><b>Presenter notes:</b> {slide.notes}</p>}

          {editing && draft && (
            <div className="deck-form" role="region" aria-label={`Edit Slide ${at}`}>
              <div className="row">
                <label className="df-fld"><span>Slide title</span><input className="inp" value={slide.title} onChange={(e) => updateSlide({ title: e.target.value })} /></label>
                <label className="df-fld sm"><span>Layout</span>
                  <select className="inp" value={slide.layout} onChange={(e) => updateSlide({ layout: e.target.value as SlideLayout })}>
                    {SLIDE_LAYOUTS.map((l) => <option key={l} value={l}>{l}</option>)}
                  </select>
                </label>
                <label className="df-fld sm"><span>Deck theme</span>
                  <select className="inp" value={draft.theme} onChange={(e) => setDraft({ ...draft, theme: e.target.value as SlideTheme })}>
                    {SLIDE_THEMES.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </label>
              </div>
              <label className="df-fld"><span>Subtitle</span><input className="inp" value={slide.subtitle ?? ''} onChange={(e) => updateSlide({ subtitle: e.target.value || undefined })} /></label>
              <label className="df-fld"><span>Bullet points (one per line)</span><textarea className="inp" rows={4} value={(slide.points ?? []).join('\n')} onChange={(e) => { const pts = e.target.value.split('\n').map((x) => x.trim()).filter(Boolean); updateSlide({ points: pts.length ? pts : undefined }); }} /></label>
              {(slide.layout === 'two-column' || (slide.aside && slide.aside.length > 0)) && <label className="df-fld"><span>Right column points (one per line)</span><textarea className="inp" rows={4} value={(slide.aside ?? []).join('\n')} onChange={(e) => { const pts = e.target.value.split('\n').map((x) => x.trim()).filter(Boolean); updateSlide({ aside: pts.length ? pts : undefined }); }} /></label>}
              {slide.figure && <label className="df-fld"><span>Figure caption</span><input className="inp" value={slide.figure.caption} onChange={(e) => updateSlide({ figure: { ...slide.figure!, caption: e.target.value } })} /></label>}
              <label className="df-fld"><span>Presenter notes</span><textarea className="inp" rows={2} value={slide.notes ?? ''} onChange={(e) => updateSlide({ notes: e.target.value || undefined })} /></label>
            </div>
          )}
        </div>

        <p className="row deck-nav">
          <button className="b sm" disabled={at <= 1} onClick={() => setAt((n) => clamp(n - 1))}>Back</button>
          <span className="g" aria-live="polite">{at} of {deck.slides.length}</span>
          <button className="b sm" disabled={at >= deck.slides.length} onClick={() => setAt((n) => clamp(n + 1))}>Next</button>
        </p>
      </div>
    </div>
  );
}
