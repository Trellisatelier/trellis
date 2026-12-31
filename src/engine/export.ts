// User-directed ZIP export of original files and dependencies for Paper and Slides steps.
// Uses Node's built-in zlib (no external packages) and honestly reports missing or unsupported files.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { parseSlideDeck } from '../shared/slides.ts';
import { isSlideDeck, isTex, type ExportSummary, type Step } from '../shared/types.ts';
import { splitParts, splitReferences } from './files.ts';
import { Plain, type Store } from './project.ts';
import { isProposal, proposalSections } from './sections.ts';

export type ZipEntry = { name: string; data: Buffer };

// Precomputed standard IEEE 802.3 CRC-32 table
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosTimeDate(d: Date): { time: number; date: number } {
  const time = ((d.getHours() & 0x1f) << 11) | ((d.getMinutes() & 0x3f) << 5) | ((d.getSeconds() >> 1) & 0x1f);
  const year = Math.max(1980, d.getFullYear()) - 1980;
  const date = ((year & 0x7f) << 9) | (((d.getMonth() + 1) & 0x0f) << 5) | (d.getDate() & 0x1f);
  return { time, date };
}

/** Builds a standard PKZIP archive buffer (DEFLATE with UTF-8 filenames) from in-memory entries. */
export function buildZip(entries: ZipEntry[], now = new Date()): Buffer {
  const { time, date } = dosTimeDate(now);
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const cleanName = entry.name.replace(/^\/+/, '').replace(/\\/g, '/');
    const nameBuf = Buffer.from(cleanName, 'utf8');
    const raw = entry.data;
    const deflated = deflateRawSync(raw);
    const useDeflate = deflated.length < raw.length;
    const body = useDeflate ? deflated : raw;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(raw);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0); // Local file header signature
    local.writeUInt16LE(20, 4); // Version needed (2.0)
    local.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);
    locals.push(local, body);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0); // Central directory signature
    central.writeUInt16LE(20, 4); // Version made by
    central.writeUInt16LE(20, 6); // Version needed
    central.writeUInt16LE(0x0800, 8); // UTF-8 flag
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centrals.push(central);

    offset += local.length + body.length;
  }

  const centralDir = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...locals, centralDir, eocd]);
}

/** Extracts local file dependencies referenced by a LaTeX source (graphics, bibliography, inputs). */
export function texDependencies(tex: string): string[] {
  const deps = new Set<string>();
  const clean = tex.replace(/(^|[^\\])%[^\n]*/g, '$1');
  for (const m of clean.matchAll(/\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}/g)) {
    const raw = m[1]!.trim();
    if (raw) deps.add(raw);
  }
  for (const m of clean.matchAll(/\\(?:bibliography|addbibresource)\{([^}]+)\}/g)) {
    for (const part of m[1]!.split(',')) {
      const raw = part.trim();
      if (raw) deps.add(raw.endsWith('.bib') ? raw : `${raw}.bib`);
    }
  }
  for (const m of clean.matchAll(/\\(?:input|include)\{([^}]+)\}/g)) {
    const raw = m[1]!.trim();
    if (raw) deps.add(raw.endsWith('.tex') ? raw : `${raw}.tex`);
  }
  return [...deps];
}

function hasDependency(included: Set<string>, dep: string): boolean {
  const norm = dep.replace(/^\.\//, '').replace(/\\/g, '/').toLowerCase();
  const base = basename(norm);
  const stem = base.replace(/\.[^.]+$/, '');
  for (const f of included) {
    const fl = f.replace(/\\/g, '/').toLowerCase();
    const fb = basename(fl);
    const fs = fb.replace(/\.[^.]+$/, '');
    if (fl === norm || fb === base) return true;
    if (!extname(norm) && fs === stem && /\.(png|pdf|jpe?g|eps|svg|tex|bib)$/i.test(fb)) return true;
  }
  return false;
}

/** Finds any companion files (e.g., user-placed .pptx or .bib) lying beside the step file in the project folder. */
function companionFiles(store: Store, s: Step, already: Set<string>): ZipEntry[] {
  const path = store.at(s);
  const dir = dirname(path);
  if (!existsSync(dir)) return [];
  const stem = basename(s.file).replace(/(\.slides\.json|\.[^.]+)$/i, '').toLowerCase();
  const out: ZipEntry[] = [];
  for (const name of readdirSync(dir)) {
    if (already.has(name.toLowerCase())) continue;
    const lower = name.toLowerCase();
    if (!/\.(pptx|bib|cls|sty|bst)$/i.test(lower)) continue;
    const fStem = lower.replace(/\.[^.]+$/, '');
    if (fStem === stem || (isTex(s.file) && /\.(bib|cls|sty|bst)$/i.test(lower))) {
      try {
        out.push({ name, data: readFileSync(join(dir, name)) });
        already.add(lower);
      } catch { /* unreadable companion file skipped */ }
    }
  }
  return out;
}

export type CollectedBundle = {
  entries: ZipEntry[];
  included: string[];
  missing: string[];
  unsupported: string[];
};

/**
 * Collects all available original source files and dependencies for a Paper or Slides step
 * without modifying project data or fabricating unavailable formats.
 */
export function collectExportBundle(store: Store, id: string, which: number | 'draft', firstReference?: number): CollectedBundle {
  const s = store.step(id);
  const tex = isTex(s.file), deck = isSlideDeck(s.file);
  if (!tex && !deck) {
    throw new Plain(`Exporting a source ZIP is only supported for Paper and Slides steps (${s.name} is ${s.file}).`);
  }

  const entries: ZipEntry[] = [];
  const seen = new Set<string>();
  const missing: string[] = [];
  const unsupported: string[] = [];

  const add = (name: string, data: Buffer) => {
    const clean = name.replace(/^\/+/, '').replace(/\\/g, '/');
    if (seen.has(clean.toLowerCase())) return;
    seen.add(clean.toLowerCase());
    entries.push({ name: clean, data });
  };

  let sourceText = '';
  if (which === 'draft') {
    const a = store.project.attempts[id];
    if (!a?.sha) throw new Plain(`There is no draft of ${s.name} to export.`);
    sourceText = store.draft(id, a);
    add(s.file, Buffer.from(sourceText, 'utf8'));
    const pdf = store.pages(id, 'draft');
    if (pdf) add(s.file.replace(/\.tex$/i, '.pdf'), pdf);
    else if (tex) missing.push(`${s.file.replace(/\.tex$/i, '.pdf')} (PDF was not compiled for this draft)`);
    for (const [name, data] of Object.entries(store.made(id, 'draft'))) add(name, data);
  } else {
    const v = store.versions(id)[which - 1];
    if (!v) throw new Plain(`Version ${which} of ${s.name} does not exist.`);
    const rawData = readFileSync(store.versionPath(s, v.n));
    sourceText = store.read(id, v.n);
    add(s.file, rawData);
    const pdf = store.pages(id, v.n);
    if (pdf) add(s.file.replace(/\.tex$/i, '.pdf'), pdf);
    else if (tex) missing.push(`${s.file.replace(/\.tex$/i, '.pdf')} (no compiled PDF saved for version ${v.n})`);
    for (const [name, data] of Object.entries(store.made(id, v.n))) add(name, data);
    // For the current approved version, also include any user-placed companion files (.pptx, .bib, .cls, .sty)
    if (v.n === store.current(id)?.n) {
      for (const extra of companionFiles(store, s, seen)) entries.push(extra);
    }
  }

  // Export the selected snapshot, never the author's mutable working copy.
  const splitSource = isProposal(s) && proposalSections(sourceText);
  if (splitSource) {
    const main = entries.find((e) => e.name === s.file)!;
    add(s.file.slice(0, -4) + '-original.tex', main.data);
    main.data = Buffer.from(splitSource.main);
    for (const [name, text] of Object.entries(splitSource.parts)) add(name, Buffer.from(text));
  }

  const pageGuide: string[] = [];
  // Check referenced dependencies honestly instead of silently dropping or fabricating them
  if (tex) {
    const combined = entries.find((e) => e.name === s.file.replace(/\.tex$/i, '.pdf'));
    if (combined && !s.slides && /^(?:Draft|Proposal)(?: \d+)?$/i.test(s.name) && /\\begin\{thebibliography\}/.test(sourceText)) {
      const made = which === 'draft' ? store.project.attempts[id] : store.versions(id)[which - 1], parts = firstReference === undefined && splitParts(combined.data, made?.results.find((r) => r.parts)?.parts ?? []);
      // Section groups are convenient for review but cannot replace the two upload files.
      const headings = made?.results.find((r) => r.parts)?.parts ?? [];
      const packageSections = headings.some((h) => /^(?:project summary|cover sheet|budget justification|facilities|data management plan)\b/i.test(h.title));
      const split = packageSections ? null : splitReferences(combined.data, firstReference);
      if (parts) {
        pageGuide.push('Section guide for review. Shared pages count in each heading.');
        for (const h of headings) pageGuide.push(h.title + ' · pages ' + h.from + '–' + h.to + (h.shared ? ' (shared)' : ''));
      }
      if (parts) for (const p of parts) add(`Sections/${p.name}`, p.data);
      if (split) {
        const { range, pages } = split;
        pageGuide.push('PDF separation using ' + split.tools.join(' and ') + '. Check the split files before upload.');
        if (split.tools.includes('PDFKit')) pageGuide.push('PDFKit can change text spacing. Compare the rendered pages with the original.');
        const describe = (name: string, start: number, end: number) => name + ' · pages ' + (start + 1) + '–' + end +
          ' (' + (end - start) + (end - start === 1 ? ' page)' : ' pages)');
        pageGuide.push(describe('Project-Description.pdf', range.body, range.refs), describe('References-Cited.pdf', range.refs, pages));
        if (split.hold) add('Sections/Internal-Hold.pdf', split.hold);
        add('Sections/Project-Description.pdf', split.body);
        add('Sections/References-Cited.pdf', split.refs);
      } else if (packageSections) pageGuide.push('Multiple application documents detected. Review individual page boundaries before upload.');
      else unsupported.push('Could not separate the references. Preview the combined PDF and select the first standalone reference page.');
    }
    for (const dep of texDependencies(sourceText)) {
      if (!hasDependency(seen, dep)) missing.push(`${dep} (referenced in ${s.file}, not found in saved step assets)`);
    }
  }
  if (deck) {
    const parsed = parseSlideDeck(sourceText);
    if (!parsed) {
      unsupported.push(`${s.file} could not be parsed as valid slide deck JSON; exported raw file as-is.`);
    } else {
      for (const slide of parsed.slides) {
        if (slide.figure?.file && !hasDependency(seen, slide.figure.file)) {
          missing.push(`${slide.figure.file} (referenced on slide "${slide.title}", not found in saved step assets)`);
        }
      }
      if (!seen.has('slides.html')) {
        missing.push('slides.html (standalone HTML deck was not saved for this version)');
      }
    }
  }

  // Honestly report PPTX status for Slides steps (never invent a fake .pptx)
  const hasPptx = [...seen].some((f) => f.endsWith('.pptx'));
  if ((s.slides || deck) && !hasPptx) {
    unsupported.push(
      deck
        ? 'PowerPoint (.pptx) is not generated for AI-designed editable slides; exported original .slides.json, slides.html, and available figure assets.'
        : 'PowerPoint (.pptx) is not generated by the LaTeX slides pipeline; exported original .tex, .pdf, and available figure assets.',
    );
  }

  const included = entries.map((e) => e.name);
  const manifestLines = [
    `Trellis Export Manifest`,
    `Step: ${s.name} (${s.file})`,
    `Version: ${which === 'draft' ? 'draft' : `version ${which}`}`,
    `Project: ${store.project.name}`,
    `Exported: ${new Date().toISOString()}`,
    ...(splitSource ? ['Compile ' + s.file + ' from this folder. Edit individual sections in Sections/.',
      'The unchanged single-file source is ' + s.file.slice(0, -4) + '-original.tex.'] : []),
    '',
    ...(pageGuide.length ? [...pageGuide, ''] : []),
    `Included files (${included.length}):`,
    ...included.map((f) => `  - ${f}`),
    '',
    `Missing dependencies (${missing.length}):`,
    ...(missing.length ? missing.map((m) => `  - ${m}`) : ['  (none)']),
    '',
    `Unavailable / unsupported formats (${unsupported.length}):`,
    ...(unsupported.length ? unsupported.map((u) => `  - ${u}`) : ['  (none)']),
    '',
  ];
  add('EXPORT_MANIFEST.txt', Buffer.from(manifestLines.join('\n'), 'utf8'));

  return { entries, included: entries.map((e) => e.name), missing, unsupported };
}

/** Collects and writes the ZIP archive to `destPath` without altering project files. */
export function exportStepZip(store: Store, id: string, which: number | 'draft', destPath: string, firstReference?: number): ExportSummary {
  const bundle = collectExportBundle(store, id, which, firstReference);
  const zip = buildZip(bundle.entries);
  writeFileSync(destPath, zip);
  return {
    path: destPath,
    included: bundle.included,
    missing: bundle.missing,
    unsupported: bundle.unsupported,
  };
}
