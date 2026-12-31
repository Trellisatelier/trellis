// Reading files that people and agents provide. PDFs are read by macOS itself, in a closed box.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { run } from '../agents/process.ts';
import { isPdf, isPicture, Plain, type PagePart } from '../shared/types.ts';
import { profileData } from './profile.ts';

export const MAX_FILE = 300_000;
const MAX_DATA = 50_000_000, EXCERPT = 20_000;

/** What agents get in place of a PDF is its text, so its name says so. */
export const textName = (file: string) => (isPdf(file) || isPicture(file) ? `${file}.txt` : file);

/** Rules for macOS: the program sees none of the person's files except these folders, and writes nowhere else. */
export function box(folders: string[], network = false): string {
  const at = folders.map((f) => `(subpath ${JSON.stringify(f)})`).join('');
  return `(version 1)(allow default)
(deny file-read-data (subpath "/Users")(subpath "/Volumes")(subpath "/private/etc")(subpath "/private/tmp")(subpath "/private/var"))
(deny file-write*)${network ? '' : '(deny network*)'}
(allow file-read-data ${at}(subpath "/private/etc/ssl")(literal "/private/etc/resolv.conf"))
(allow file-write* ${at}(literal "/dev/null"))`;
}

function plainText(name: string, data: Buffer): string {
  if (data.length > MAX_FILE) throw new Plain(`${name} is too large. This version reads text files up to ${MAX_FILE / 1000} KB.`);
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data); }
  catch { throw new Plain(`${name} cannot be read. This version reads PDF, text, Markdown, CSV and LaTeX files, and pictures saved as PNG or JPG.`); }
}

/** Reads a text file that a person or an agent provided. */
export function readText(path: string): string {
  const name = basename(path);
  if (!statSync(path).isFile()) throw new Plain(`${name} is not a file.`);
  return plainText(name, readFileSync(path));
}

const PDFKIT = `ObjC.import('PDFKit');function run(a){const d=$.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(a[0]));if(d.isNil())return '{"bad":true}';if(d.isLocked)return '{"locked":true}';const p=[];for(let i=0;i<Number(d.pageCount);i++)p.push(ObjC.unwrap(d.pageAtIndex(i).string)||'');return JSON.stringify({pages:p})}`;

/** The words in a picture, or in pages of a PDF that hold only a picture. macOS recognizes them, and needs its own cache for that. */
const VISION = `ObjC.import('Vision');ObjC.import('PDFKit');ObjC.import('AppKit');
function words(img){const cg=img.CGImageForProposedRectContextHints(null,$(),$()),r=$.VNRecognizeTextRequest.alloc.init;r.recognitionLevel=0;r.usesLanguageCorrection=true;r.automaticallyDetectsLanguage=true;if(!$.VNImageRequestHandler.alloc.initWithCGImageOptions(cg,$({})).performRequestsError($([r]),null))throw new Error('failed');const out=[],s=r.results;for(let i=0;i<Number(s.count);i++)out.push(ObjC.unwrap(s.objectAtIndex(i).topCandidates(1).objectAtIndex(0).string));return out.join('\\n')}
function page(p){const b=p.boundsForBox(0),k=2200/Math.max(b.size.width,b.size.height);return p.thumbnailOfSizeForBox($.NSMakeSize(b.size.width*k,b.size.height*k),0)}
function run(a){const u=$.NSURL.fileURLWithPath(a[0]);if(!a[1]){const m=$.NSImage.alloc.initWithContentsOfURL(u);return m.isNil()?'{"bad":true}':JSON.stringify({pages:[words(page($.PDFPage.alloc.initWithImage(m)))]})}const d=$.PDFDocument.alloc.initWithURL(u);return JSON.stringify({pages:JSON.parse(a[1]).map(i=>words(page(d.pageAtIndex(i))))})}`;
// ponytail: the window waits while this runs, about a third of a second for each page; move it to its own process if people add long scans
function recognize(data: Buffer, pages?: number[]): string[] | undefined {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'trellis-scan-'))), cache = JSON.stringify(join(homedir(), 'Library/Caches/com.apple.osascript'));
  try {
    writeFileSync(join(dir, 'a'), data);
    return (JSON.parse(execFileSync('/usr/bin/sandbox-exec', ['-p', `${box([dir])}(allow file-read-data file-write* (subpath ${cache}))`, '/usr/bin/osascript', '-l', 'JavaScript', '-e', VISION, join(dir, 'a'), ...(pages ? [JSON.stringify(pages)] : [])], { cwd: dir, timeout: 120_000, maxBuffer: 50_000_000, stdio: ['ignore', 'pipe', 'ignore'] }).toString()) as { pages?: string[] }).pages;
  } catch { return undefined; } finally { rmSync(dir, { recursive: true, force: true }); }
}
const SCANS = 60;
class LongPdf extends Plain {
  readonly pages: number;
  constructor(name: string, pages: number, why: string) {
    super(name + ' ' + why);
    this.pages = pages;
  }
}

/** Inspect every selection. Only the person decides which readable files to keep. */
export function inspectInputs(files: string[]): import('../shared/types.ts').InputPick[] {
  return files.map((file) => {
    try { provided(file); return { file }; }
    catch (e) {
      return { file, error: e instanceof Plain ? e.message : basename(file) + ' could not be opened.',
        ...(e instanceof LongPdf ? { pages: e.pages } : {}) };
    }
  });
}


/** Ignore a running header only if it actually repeats on another page.
 * Never infer a split from a heading embedded in narrative text. */
export function referencePage(texts: string[]) {
  const lines = texts.map((p) => p.split(/\r?\n/).map((x) => x.trim().replace(/\s+/g, ' ')).filter(Boolean));
  const heading = /^(?:References(?: Cited)?|Bibliography)$/i;
  const repeated = (part: string, i: number, row: number) =>
    lines.some((other, k) => k !== i && other[row] === part && !heading.test(part));
  // The first page that opens with the heading, because it can repeat on later pages and a box in a figure can hold the same word.
  const all = lines.flatMap((page, index) => {
    const row = page.findIndex((x) => heading.test(x));
    return row < 0 ? [] : [{ index, separate: row <= 3 && page.slice(0, row).every((line, r) => repeated(line, index, r)) }];
  });
  return all.find((x) => x.separate) ?? all[0] ?? null;
}

/** Where a part of a LaTeX document begins, as LaTeX itself says. */
export type Mark = { title: string; page: number };
/** The pages of each part. A page that two parts share counts for both, and the second is marked as shared. */
export function partPages(marks: Mark[], texts: string[]): PagePart[] {
  const flat = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const opens = ({ title, page }: Mark) => {
    const lines = (texts[page - 1] ?? '').split(/\r?\n/), name = title === 'References' ? /^\d*(?:references|bibliography|literature|works ?cited)/ : null;
    const row = lines.findIndex((l) => { const x = flat(l).replace(/^\d+/, ''), t = flat(title).replace(/^\d+/, ''); return name ? name.test(x) : x.length > 3 && t.startsWith(x); });
    return row >= 0 && (lines.slice(0, row).join(' ').match(/\p{L}{2,}/gu)?.length ?? 0) < 12; // a running head is not text
  };
  return marks.map((m, i) => { const next = marks[i + 1], shared = m.page > 1 && !opens(m); return { title: m.title, from: m.page, to: !next ? Math.max(m.page, texts.length) : next.page > m.page && opens(next) ? next.page - 1 : next.page, ...(shared ? { shared: true as const } : {}) }; });
}
/** The parts, if the document has some that begin on a page of their own, as in a package of several documents. */
export const partsSay = (parts: PagePart[]) => (parts.filter((p) => p.from > 1 && !p.shared).length < 2 ? '' : `Pages of each part: ${parts.map((p) => `${p.title} ${p.to - p.from + 1}`).join('; ')}.`);

export function sectionRange(texts: string[], firstReference?: number) {
  const auto = referencePage(texts);
  if (firstReference === undefined && !auto?.separate) return null;
  const refs = firstReference === undefined ? auto!.index : firstReference - 1;
  // An explicit, previewed boundary may include a unique running header.
  if (!Number.isInteger(refs) || refs < 1 || refs >= texts.length) return null;
  const hold = refs > 1 && /submission hold\b.*do not submit/is.test(texts[0]!) &&
    /conditions for lifting the hold/i.test(texts[0]!) && !/instrument location\s*:/i.test(texts[0]!);
  return { refs, body: hold ? 1 : 0 };
}

// PDFKit handles the original PDF in a sandbox. All range decisions stay in
// TypeScript so the packaged build and the checklist use the same parser.
const SECTIONS = String.raw`ObjC.import('PDFKit');function run(a){
  const d=$.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(a[0]));
  if(a[4] && Number(d.pageCount)!==Number(a[4]))throw new Error('Changed page count');
  for(let i=Number(d.pageCount)-1;i>=Number(a[2]);i--) d.removePageAtIndex(i);
  for(let i=Number(a[1])-1;i>=0;i--) d.removePageAtIndex(i);
  d.writeToURL($.NSURL.fileURLWithPath(a[3]));
}`;

// Keep only selected pages in the saved PDF, not merely in the searchable text.
export function pdfExcerpt(file: string, pages: number, first: number, last: number): Buffer {
  if (![first, last, pages].every(Number.isSafeInteger) || first < 1 || last < first || last > pages)
    throw new Plain('Choose a page range between 1 and ' + pages + '.');
  if (!isPdf(file) || statSync(file).size > MAX_DATA) throw new Plain('Choose the PDF again.');
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'trellis-range-')));
  try {
    const src = join(dir, 'input.pdf'), out = join(dir, 'pages.pdf');
    writeFileSync(src, readFileSync(file));
    execFileSync('/usr/bin/sandbox-exec', ['-p', box([dir]), '/usr/bin/osascript', '-l', 'JavaScript', '-e',
      SECTIONS, src, String(first - 1), String(last), out, String(pages)], { cwd: dir, timeout: 60_000, stdio: 'ignore' });
    const data = readFileSync(out);
    if (data.length > MAX_DATA) throw new Plain('Choose fewer pages.');
    take(basename(file), data);
    return data;
  } catch (e) {
    if (e instanceof Plain) throw e;
    throw new Plain('Could not extract those PDF pages. Select the original again.');
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// Keep the original typeset page streams where qpdf is installed. PDFKit can
// redraw glyphs and alter extracted spacing when it serializes a document.
function exportPages(dir: string, output: string, first: number, last: number) {
  if (![first, last].every(Number.isSafeInteger) || first < 1 || last < first) throw new Plain('Invalid PDF range.');
  const input = join(dir, 'combined.pdf');
  const options = { cwd: dir, timeout: 20_000, stdio: 'ignore' as const };
  const qpdf = ['/opt/homebrew/bin/qpdf', '/usr/local/bin/qpdf'].find((path) => existsSync(path));
  if (qpdf) {
    try {
      execFileSync('/usr/bin/sandbox-exec', ['-p', box([dir]), qpdf, '--empty', '--pages', input, first + '-' + last, '--', output], options);
      return 'qpdf';
    } catch { rmSync(output, { force: true }); }
  }
  execFileSync('/usr/bin/sandbox-exec', ['-p', box([dir]), '/usr/bin/osascript', '-l', 'JavaScript', '-e',
    SECTIONS, input, String(first - 1), String(last), output], options);
  return 'PDFKit';
}

export function splitReferences(pdf: Buffer, firstReference?: number) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'trellis-sections-')));
  try {
    const input = join(dir, 'combined.pdf');
    writeFileSync(input, pdf);
    const script = (code: string, ...args: string[]) => execFileSync('/usr/bin/sandbox-exec',
      ['-p', box([dir]), '/usr/bin/osascript', '-l', 'JavaScript', '-e', code, input, ...args],
      { cwd: dir, timeout: 10000, maxBuffer: 50_000_000, stdio: ['ignore', 'pipe', 'ignore'] });
    const { pages } = JSON.parse(script(PDFKIT).toString()) as { pages: string[] };
    const range = sectionRange(pages, firstReference);
    if (!range) return null;
    const tools = new Set<string>();
    const extract = (start: number, end: number) => {
      const path = join(dir, start + '.pdf');
      tools.add(exportPages(dir, path, start + 1, end));
      return readFileSync(path);
    };
    return { range, pages: pages.length, body: extract(range.body, range.refs), refs: extract(range.refs, pages.length),
      ...(range.body ? { hold: extract(0, range.body) } : {}), tools: [...tools] };
  } catch { return null; } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** One PDF for each part of a package, in order. A part that begins in the middle of a page stays with the one before it. Nothing if it is one document. */
export function splitParts(pdf: Buffer, parts: PagePart[]): { name: string; data: Buffer }[] | null {
  if (!partsSay(parts)) return null;
  const runs = parts[0]!.from > 1 ? [{ titles: ['Front matter'], from: 1, to: parts[0]!.from - 1 }] : [];
  for (const p of parts) { const last = runs.at(-1); if (p.shared && last) { last.titles.push(p.title); last.to = Math.max(last.to, p.to); } else runs.push({ titles: [p.title], from: p.from, to: p.to }); }
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'trellis-parts-')));
  try {
    writeFileSync(join(dir, 'combined.pdf'), pdf);
    return runs.map((r, i) => {
      const path = join(dir, `${i}.pdf`), title = r.titles.join(' and ').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 70) || 'Part';
      exportPages(dir, path, r.from, r.to);
      return { name: `${String(i + 1).padStart(2, '0')}-${title}.pdf`, data: readFileSync(path) };
    });
  } catch { return null; } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** The text of a PDF, with a line such as [page 4] where each page begins. */
function pdfText(name: string, data: Buffer): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'trellis-pdf-')));
  let got: { bad?: true; locked?: true; pages?: string[] };
  try {
    writeFileSync(join(dir, 'a.pdf'), data);
    got = JSON.parse(execFileSync('/usr/bin/sandbox-exec', ['-p', box([dir]), '/usr/bin/osascript', '-l', 'JavaScript', '-e', PDFKIT, join(dir, 'a.pdf')], { cwd: dir, timeout: 60_000, maxBuffer: 100_000_000, stdio: ['ignore', 'pipe', 'ignore'] }).toString());
  } catch { got = { bad: true }; } finally { rmSync(dir, { recursive: true, force: true }); }
  if (got.locked) throw new Plain(`${name} is protected by a password. Save a copy without the password and add that.`);
  if (!got.pages) throw new Plain(`${name} could not be read. It may be damaged.`);
  const pages = got.pages, blank = pages.flatMap((p, i) => (/\p{L}{3}/u.test(p) ? [] : [i])), none = blank.length === pages.length;
  if (none && blank.length > SCANS) throw new LongPdf(name, pages.length, `is a scan with more than ${SCANS} pages. Add only the part you need.`);
  const seen = blank.length && blank.length <= SCANS ? recognize(data, blank) : undefined; blank.forEach((i, k) => { if (seen?.[k]?.trim()) pages[i] = `${SCANNED}\n${seen[k]}`; });
  if (!pages.some((p) => /\p{L}{3}/u.test(p.replace(SCANNED, '')))) throw new Plain(`No words could be read in ${name}. If it is a scan, make a sharper one and add it again.`);
  const text = pages.map((p, i) => `[page ${i + 1}]\n${p.trim() || '(No text could be read on this page.)'}\n`).join('\n');
  if (text.length > MAX_FILE) throw new LongPdf(name, pages.length, `is too long. This version reads PDFs with up to ${MAX_FILE / 1000} thousand letters, about 100 pages. Add only the part you need.`);
  return text;
}

const SIDE = 1200, PAGES = `ObjC.import('PDFKit');ObjC.import('AppKit');
function run(a) {
  const d=$.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(a[0])), n=Number(d.pageCount);
  const texts=[], outside=[], unmeasured=[];
  for (let i=0;i<n;i++) {
    const p=d.pageAtIndex(i), text=ObjC.unwrap(p.string)||'';
    texts.push(text);
    // The crop box is what a PDF reader displays. Leave a small tolerance
    // for glyph overhang. A page without text might contain a figure.
    try {
      const crop=p.boundsForBox(1), r=text.trim() && p.selectionForRange($.NSMakeRange(0,text.length)).boundsForPage(p);
      if (!r || !r.size.width || !r.size.height) unmeasured.push(i+1);
      else if (['x','y'].some(axis=>{
        const dim=axis==='x'?'width':'height', offset=r.origin[axis]-crop.origin[axis];
        return offset < -4 || offset+r.size[dim] > crop.size[dim]+4;
      })) outside.push(i+1);
    } catch { unmeasured.push(i+1); }
    if (i<Number(a[1])) {
      const b=p.boundsForBox(0), k=(Number(a[2])||${SIDE})/Math.max(b.size.width,b.size.height);
      const image=p.thumbnailOfSizeForBox($.NSMakeSize(b.size.width*k,b.size.height*k),0);
      const bitmap=$.NSBitmapImageRep.imageRepWithData(image.TIFFRepresentation);
      bitmap.representationUsingTypeProperties(4,$({})).writeToFileAtomically(a[0]+'-'+(i+1)+'.png',false);
    }
  }
  return JSON.stringify({texts,outside,unmeasured});
}`;

export type PageInfo = { texts: string[]; outside: number[]; unmeasured: number[] };
// Evidence, panel reviews and submission checks often open the same PDF.
// Cache only successful text measurements in memory, never the page images.
const measured = new Map<string, PageInfo>();
const copy = ({ texts, outside, unmeasured }: PageInfo): PageInfo => ({ texts: [...texts], outside: [...outside], unmeasured: [...unmeasured] });

/** Measure every page locally. Rasterize only when a caller explicitly needs images. */
export async function seePages(pdf: Buffer, most: number, signal: AbortSignal, side = SIDE): Promise<PageInfo & { pictures: Buffer[] }> {
  signal.throwIfAborted();
  const key = createHash('sha256').update(pdf).digest('hex'), saved = measured.get(key);
  if (!most && saved) return { ...copy(saved), pictures: [] };
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'trellis-look-'))), at = join(dir, 'a.pdf');
  try {
    writeFileSync(at, pdf);
    const { out } = await run('/usr/bin/sandbox-exec', ['-p', box([dir]), '/usr/bin/osascript', '-l', 'JavaScript', '-e', PAGES, at, String(most), String(side)], { cwd: dir, signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]) });
    signal.throwIfAborted();
    const info = JSON.parse(out) as PageInfo, pictures: Buffer[] = [];
    if (info.texts.length && out.length <= 500_000) {
      measured.set(key, copy(info));
      if (measured.size > 16) measured.delete(measured.keys().next().value!);
    }
    for (let i = 1; i <= Math.min(most, info.texts.length); i++) try { pictures.push(readFileSync(`${at}-${i}.png`)); } catch { break; }
    return { ...info, pictures };
  } catch { signal.throwIfAborted(); return { ...(saved ? copy(saved) : { texts: [], outside: [], unmeasured: [] }), pictures: [] }; }
  finally { rmSync(dir, { recursive: true, force: true }); }
}
/** Renders every slide of a PDF deck as PNG images for scroll-synchronized slide viewing. */
export async function renderSlides(pdf: Buffer, signal: AbortSignal): Promise<Buffer[]> {
  return (await seePages(pdf, 120, signal, 1600)).pictures;
}

const SCANNED = '(The words on this page were recognized in a picture of it. Some may be wrong.)';
/** The file as it is, and its text if that is something else. */
export type Provided = { data: Buffer; text?: string };
export function take(name: string, data: Buffer): Provided {
  if (isPdf(name)) return { data, text: pdfText(name, data) };
  if (isPicture(name)) { const got = recognize(data); if (!got) throw new Plain(`${name} could not be read as a picture.`); return { data, text: got[0]!.trim() ? `(These words were recognized in a picture. Some may be wrong, and what else the picture shows is not described here.)\n${got[0]!.trim()}\n` : '(No words were found in this picture. What it shows is not described here.)\n' }; }
  if (/\.(csv|tsv)$/i.test(name) && data.length > MAX_FILE) { // agents read the beginning, and programs read all of it
    const start = plainText(name, data.subarray(0, data.indexOf(10, EXCERPT) + 1 || EXCERPT)); let lines = 0; for (const b of data) if (b === 10) lines++;
    return { data, text: `${start}\n(This is only the beginning of ${name}, which has ${lines} lines. A step that analyzes with code reads all of it.)\n` };
  }
  if (/\.(json|jsonl|ndjson)$/i.test(name) && data.length > MAX_FILE) {
    const sampleEnd = data.indexOf(10, EXCERPT);
    const start = plainText(name, data.subarray(0, sampleEnd > 0 && sampleEnd < EXCERPT + 2000 ? sampleEnd + 1 : EXCERPT));
    const prof = profileData(name, data);
    const head = prof ? `${prof.summary}\n\nExcerpt:\n` : '';
    return { data, text: `${head}${start}\n(This is only the beginning of ${name}, ${(data.length / 1024).toFixed(0)} KB. A step that analyzes with code reads all of it.)\n` };
  }
  plainText(name, data);
  return { data };
}
export function provided(path: string): Provided {
  const name = basename(path), info = statSync(path);
  if (!info.isFile()) throw new Plain(`${name} is not a file.`);
  if (info.size > MAX_DATA) throw new Plain(`${name} is too large. This version reads files up to ${MAX_DATA / 1e6} MB.`);
  return take(name, readFileSync(path));
}

/** The words of a web page. macOS takes them out, in a closed box, so nothing in the page can run or load. */
export function pageText(type: string, data: Buffer, name: string): { title: string; text: string } {
  if (/pdf/.test(type)) return { title: '', text: pdfText(name, data) };
  if (!/html|text\/plain/.test(type)) throw new Plain(`${name} is not a page of text.`);
  const set = /charset=["']?([\w-]+)/i.exec(`${type} ${data.subarray(0, 2000).toString('latin1')}`)?.[1] ?? 'utf-8'; let html: string;
  try { html = new TextDecoder(set).decode(data); } catch { html = data.toString('utf8'); }
  if (/text\/plain/.test(type)) return { title: '', text: html };
  const toText = (h: string) => { const dir = realpathSync(mkdtempSync(join(tmpdir(), 'trellis-page-'))); try { writeFileSync(join(dir, 'a.html'), h); return execFileSync('/usr/bin/sandbox-exec', ['-p', box([dir]), '/usr/bin/textutil', '-convert', 'txt', '-format', 'html', '-inputencoding', 'UTF-8', '-encoding', 'UTF-8', '-stdout', join(dir, 'a.html')], { cwd: dir, timeout: 20_000, maxBuffer: 50_000_000, stdio: ['ignore', 'pipe', 'ignore'] }).toString().replace(/[^\S\n]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim(); } catch { throw new Plain(`${name} could not be read.`); } finally { rmSync(dir, { recursive: true, force: true }); } };
  const bare = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|nav|header|footer|svg|noscript|form|aside|iframe|template)\b[\s\S]*?<\/\1\s*>/gi, ' ').replace(/<(img|link|meta|object|embed|video|audio|source)\b[^>]*>/gi, ' '), main = /<(main|article)\b[\s\S]*<\/\1\s*>/i.exec(bare)?.[0];
  let text = main ? toText(main) : ''; if (text.length < 400) text = toText(bare.replace(/<title\b[\s\S]*?<\/title>/gi, ''));
  if (text.length < 200) throw new Plain(`${name} holds almost no text.`);
  const title = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]; return { title: title ? toText(`<p>${title}</p>`).replace(/\n/g, ' ') : '', text };
}
