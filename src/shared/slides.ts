// AI-designed editable slide decks (*.slides.json): structured, directly editable in Trellis,
// audited by Evidence/checks, and exportable to standalone HTML — an alternative to LaTeX Beamer.
import type { Result } from './types.ts';

export type SlideTheme = 'linen' | 'ink' | 'slate' | 'paper' | 'forest';
export type SlideLayout = 'title' | 'bullets' | 'two-column' | 'figure' | 'metrics' | 'table' | 'summary';
export type SlideMetric = { label: string; value: string; note?: string };
export type SlideTable = { headers: string[]; rows: string[][] };
export type SlideFigure = { file: string; caption: string };
export type SlideItem = {
  id: string;
  layout: SlideLayout;
  title: string;
  subtitle?: string;
  points?: string[];
  aside?: string[];
  metrics?: SlideMetric[];
  table?: SlideTable;
  figure?: SlideFigure;
  notes?: string;
  citations?: string[];
};
export type SlideDeck = {
  title: string;
  subtitle?: string;
  theme: SlideTheme;
  slides: SlideItem[];
};

export const SLIDE_THEMES: readonly SlideTheme[] = ['linen', 'ink', 'slate', 'paper', 'forest'];
export const SLIDE_LAYOUTS: readonly SlideLayout[] = ['title', 'bullets', 'two-column', 'figure', 'metrics', 'table', 'summary'];
export const DECK_VALID = 'The slide deck is valid and complete';

const cleanStr = (v: unknown, max = 600): string => (typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim().slice(0, max) : '');
const cleanList = (v: unknown, maxItems = 12, maxLen = 360): string[] =>
  Array.isArray(v) ? v.map((x) => cleanStr(x, maxLen)).filter(Boolean).slice(0, maxItems) : [];

/** Parses and normalizes a `.slides.json` string into a SlideDeck, or returns null if invalid. */
export function parseSlideDeck(raw: string): SlideDeck | null {
  try {
    const trimmed = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    const data = JSON.parse(trimmed) as Record<string, unknown>;
    if (!data || typeof data !== 'object' || !Array.isArray(data.slides) || !data.slides.length) return null;
    const theme: SlideTheme = SLIDE_THEMES.includes(data.theme as SlideTheme) ? (data.theme as SlideTheme) : 'linen';
    const slides: SlideItem[] = [];
    for (let i = 0; i < data.slides.length; i++) {
      const s = data.slides[i] as Record<string, unknown> | null;
      if (!s || typeof s !== 'object') continue;
      const title = cleanStr(s.title, 180) || `Slide ${i + 1}`;
      const layout: SlideLayout = SLIDE_LAYOUTS.includes(s.layout as SlideLayout) ? (s.layout as SlideLayout) : (i === 0 ? 'title' : 'bullets');
      const id = cleanStr(s.id, 60) || `slide-${i + 1}`;
      const subtitle = cleanStr(s.subtitle, 260);
      const points = cleanList(s.points);
      const aside = cleanList(s.aside);
      const citations = cleanList(s.citations, 12, 160);
      const notes = cleanStr(s.notes, 1600);
      const metrics: SlideMetric[] = Array.isArray(s.metrics)
        ? s.metrics
            .filter((m): m is Record<string, unknown> => !!m && typeof m === 'object')
            .map((m) => ({
              label: cleanStr(m.label, 120),
              value: cleanStr(m.value, 80),
              ...(cleanStr(m.note, 180) ? { note: cleanStr(m.note, 180) } : {}),
            }))
            .filter((m) => m.label && m.value)
            .slice(0, 6)
        : [];
      let table: SlideTable | undefined;
      if (s.table && typeof s.table === 'object') {
        const t = s.table as Record<string, unknown>;
        const headers = cleanList(t.headers, 10, 120);
        const rows = Array.isArray(t.rows)
          ? t.rows.filter(Array.isArray).map((r) => (r as unknown[]).map((c) => cleanStr(c, 160))).filter((r) => r.some(Boolean)).slice(0, 12)
          : [];
        if (headers.length && rows.length) table = { headers, rows };
      }
      let figure: SlideFigure | undefined;
      if (s.figure && typeof s.figure === 'object') {
        const f = s.figure as Record<string, unknown>;
        const file = cleanStr(f.file, 260);
        const caption = cleanStr(f.caption, 280);
        if (file) figure = { file, caption };
      }
      slides.push({
        id,
        layout,
        title,
        ...(subtitle ? { subtitle } : {}),
        ...(points.length ? { points } : {}),
        ...(aside.length ? { aside } : {}),
        ...(metrics.length ? { metrics } : {}),
        ...(table ? { table } : {}),
        ...(figure ? { figure } : {}),
        ...(notes ? { notes } : {}),
        ...(citations.length ? { citations } : {}),
      });
    }
    if (!slides.length) return null;
    const title = cleanStr(data.title, 180) || slides[0]!.title;
    const subtitle = cleanStr(data.subtitle, 260);
    return { title, ...(subtitle ? { subtitle } : {}), theme, slides };
  } catch {
    return null;
  }
}

/** Deterministic pretty-printed JSON so targeted slide diffs stay clean and predictable. */
export function formatSlideDeck(deck: SlideDeck): string {
  return `${JSON.stringify(deck, null, 2)}\n`;
}

/** Converts an editable SlideDeck to structured Markdown so Evidence, quote checks, and number checks audit every slide cleanly. */
export function deckToMarkdown(deck: SlideDeck): string {
  const blocks: string[] = [`# ${deck.title}`];
  if (deck.subtitle) blocks.push(deck.subtitle);
  deck.slides.forEach((s, i) => {
    blocks.push(`## Slide ${i + 1}: ${s.title}`);
    if (s.subtitle) blocks.push(s.subtitle);
    if (s.metrics?.length) {
      blocks.push(s.metrics.map((m) => `- **${m.label}**: ${m.value}${m.note ? ` (${m.note})` : ''}`).join('\n'));
    }
    if (s.points?.length) blocks.push(s.points.map((p) => `- ${p}`).join('\n'));
    if (s.aside?.length) blocks.push(s.aside.map((p) => `- ${p}`).join('\n'));
    if (s.table) {
      const w = s.table.headers.length;
      const esc = (c: string) => c.replace(/\|/g, '\\|');
      const head = `| ${s.table.headers.map(esc).join(' | ')} |`;
      const sep = `| ${s.table.headers.map(() => '---').join(' | ')} |`;
      const body = s.table.rows.map((r) => `| ${Array.from({ length: w }, (_, k) => esc(r[k] ?? '')).join(' | ')} |`).join('\n');
      blocks.push(`${head}\n${sep}\n${body}`);
    }
    if (s.figure) blocks.push(`![${s.figure.caption || s.title}](${s.figure.file})`);
    if (s.citations?.length) blocks.push(`Sources: ${s.citations.join('; ')}`);
    if (s.notes) blocks.push(`Notes: ${s.notes}`);
  });
  return `${blocks.join('\n\n')}\n`;
}

/** Validates an editable slide deck structurally (valid JSON, non-empty slides, valid figure names). */
export function checkSlideDeck(raw: string, allowedFigures: readonly string[] = []): Result {
  const base = { check: DECK_VALID, by: 'program' as const };
  const deck = parseSlideDeck(raw);
  if (!deck) return { ...base, pass: false, reason: 'The slide deck could not be read as valid JSON with at least one slide.' };
  const allowed = new Set(allowedFigures.map((f) => f.split('/').at(-1)!.toLowerCase()));
  if (allowed.size) {
    for (const [i, s] of deck.slides.entries()) {
      if (!s.figure) continue;
      const baseName = s.figure.file.split('/').at(-1)!.toLowerCase();
      const pngAlt = baseName.replace(/\.pdf$/i, '.png');
      if (!allowed.has(baseName) && !allowed.has(pngAlt)) {
        return { ...base, pass: false, reason: `Slide ${i + 1} (${s.title}) references a figure (${s.figure.file}) that is not among the step's files.`, quote: s.figure.file };
      }
    }
  }
  return { ...base, pass: true, seen: { compared: deck.slides.length, of: deck.slides.length }, reason: `It has ${deck.slides.length} ${deck.slides.length === 1 ? 'slide' : 'slides'} in editable format.` };
}

const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const THEME_CSS: Record<SlideTheme, { bg: string; card: string; ink: string; mut: string; ac: string; line: string }> = {
  linen: { bg: '#faf6ee', card: '#ffffff', ink: '#26211c', mut: '#62594e', ac: '#6f4a93', line: '#e3dacd' },
  ink: { bg: '#151226', card: '#211c3a', ink: '#f4f1ff', mut: '#b7b1cf', ac: '#b3a8ff', line: '#352e58' },
  slate: { bg: '#1d2430', card: '#263041', ink: '#eef3fa', mut: '#b2bfd3', ac: '#7db4ff', line: '#3a475d' },
  paper: { bg: '#f7f8fc', card: '#ffffff', ink: '#1b1d29', mut: '#586075', ac: '#4c43c7', line: '#dde1ee' },
  forest: { bg: '#11211c', card: '#193029', ink: '#edf6f1', mut: '#a8c2b6', ac: '#63d6be', line: '#29483e' },
};

/** Generates a self-contained 16:9 standalone HTML deck (printable to PDF via browser Print, keyboard-navigable). */
export function deckToHtml(deck: SlideDeck, figureDataUris: Record<string, string> = {}): string {
  const th = THEME_CSS[deck.theme] ?? THEME_CSS.linen;
  const imgSrc = (file: string) => {
    const base = file.split('/').at(-1)!;
    return figureDataUris[file] ?? figureDataUris[base] ?? figureDataUris[base.replace(/\.pdf$/i, '.png')] ?? escHtml(file);
  };
  const slideHtml = deck.slides.map((s, i) => {
    const parts: string[] = [];
    if (s.subtitle) parts.push(`<p class="sub">${escHtml(s.subtitle)}</p>`);
    if (s.metrics?.length) {
      parts.push(`<div class="metrics">${s.metrics.map((m) => `<div class="metric"><div class="val">${escHtml(m.value)}</div><div class="lbl">${escHtml(m.label)}</div>${m.note ? `<div class="note">${escHtml(m.note)}</div>` : ''}</div>`).join('')}</div>`);
    }
    if (s.figure) {
      parts.push(`<figure class="fig"><img src="${imgSrc(s.figure.file)}" alt="${escHtml(s.figure.caption || s.title)}" />${s.figure.caption ? `<figcaption>${escHtml(s.figure.caption)}</figcaption>` : ''}</figure>`);
    }
    if (s.table) {
      parts.push(`<table><thead><tr>${s.table.headers.map((h) => `<th>${escHtml(h)}</th>`).join('')}</tr></thead><tbody>${s.table.rows.map((r) => `<tr>${s.table!.headers.map((_, k) => `<td>${escHtml(r[k] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
    }
    if (s.points?.length && s.aside?.length) {
      parts.push(`<div class="cols"><ul>${s.points.map((p) => `<li>${escHtml(p)}</li>`).join('')}</ul><ul>${s.aside.map((p) => `<li>${escHtml(p)}</li>`).join('')}</ul></div>`);
    } else if (s.points?.length) {
      parts.push(`<ul>${s.points.map((p) => `<li>${escHtml(p)}</li>`).join('')}</ul>`);
    }
    return `<section class="slide layout-${escHtml(s.layout)}" data-slide="${i + 1}"><header><h2>${escHtml(s.title)}</h2><span class="num">${i + 1} / ${deck.slides.length}</span></header><div class="body">${parts.join('')}</div></section>`;
  }).join('\n');

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><title>${escHtml(deck.title)}</title>
<style>
  :root{--bg:${th.bg};--card:${th.card};--ink:${th.ink};--mut:${th.mut};--ac:${th.ac};--line:${th.line};}
  *{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:20px/1.45 system-ui,-apple-system,sans-serif;padding:24px;display:grid;gap:28px;justify-items:center}
  .slide{width:min(100%,1120px);aspect-ratio:16/9;background:var(--card);border:1px solid var(--line);border-radius:14px;padding:42px 52px;display:flex;flex-direction:column;gap:20px;overflow:hidden;page-break-after:always}
  header{display:flex;justify-content:space-between;align-items:baseline;gap:16px;border-bottom:2px solid var(--line);padding-bottom:14px}
  h2{margin:0;font-size:34px;line-height:1.15;letter-spacing:-.02em}.num{font-size:16px;color:var(--mut);font-weight:600;white-space:nowrap}
  .body{flex:1;min-height:0;display:flex;flex-direction:column;justify-content:center;gap:18px}
  .sub{margin:0;font-size:22px;color:var(--mut)}ul{margin:0;padding-left:28px;display:grid;gap:12px;font-size:23px}
  .cols{display:grid;grid-template-columns:1fr 1fr;gap:32px}.metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:18px}
  .metric{padding:20px;border-radius:12px;border:1px solid var(--line);background:var(--bg)}.val{font-size:40px;font-weight:700;color:var(--ac);line-height:1.1}.lbl{font-size:18px;font-weight:600;margin-top:6px}.note{font-size:15px;color:var(--mut);margin-top:4px}
  .fig{margin:0;flex:1;min-height:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px}.fig img{max-width:100%;max-height:100%;object-fit:contain;background:#fff;border-radius:8px;padding:8px}.fig figcaption{font-size:17px;color:var(--mut)}
  table{width:100%;border-collapse:collapse;font-size:19px}th,td{text-align:left;padding:10px 14px;border-bottom:1px solid var(--line)}th{color:var(--mut);font-weight:600}
  @media print{body{padding:0;gap:0;background:none}.slide{width:100vw;height:100vh;border:0;border-radius:0}}
</style></head><body>${slideHtml}</body></html>`;
}

/** Instructions given to an AI agent when writing an editable `.slides.json` deck. */
export function slideDeckRules(figures: readonly { file: string; caption: string }[] = []): string {
  return `Write an AI-designed editable slide deck as valid JSON (no Markdown fences, no extra prose outside the JSON).
Schema:
{
  "title": "Talk title",
  "subtitle": "Optional subtitle",
  "theme": "linen" | "ink" | "slate" | "paper" | "forest",
  "slides": [
    {
      "id": "slide-1",
      "layout": "title" | "bullets" | "two-column" | "figure" | "metrics" | "table" | "summary",
      "title": "Concise slide title",
      "subtitle": "Optional short lead-in",
      "points": ["Concise, presentation-sized bullet points (3-5 max per slide)"],
      "aside": ["Optional second column for two-column layout"],
      "metrics": [{ "label": "Metric name", "value": "18.4%", "note": "Short context" }],
      "table": { "headers": ["Col 1", "Col 2"], "rows": [["Val 1", "Val 2"]] },
      "figure": { "file": "exact-figure-file.png", "caption": "Short, clear caption" },
      "citations": ["File.md"],
      "notes": "Optional presenter notes kept off the slide canvas"
    }
  ]
}
Design rules:
- Use concise, high-impact slides with large, legible typography (never crowd a slide with dense paragraphs).
- Give charts/figures their own "figure" slide so the visual fills the 16:9 canvas clearly with readable labels.
- Use "metrics" for headline numbers and "table" for compact comparisons (max 5-6 rows).
- When quoting a source verbatim, put the exact words in double quotes followed by [File.md] so Trellis can verify every quote.${figures.length ? `\nAvailable figures (use exact file names):\n${figures.map((f) => `- ${f.file}: ${f.caption}`).join('\n')}` : ''}`;
}
