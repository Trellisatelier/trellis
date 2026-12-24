// Reading files that people and agents provide. PDFs are read by macOS itself, in a closed box.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { run } from '../agents/process.ts';
import { isPdf, isPicture, Plain } from '../shared/types.ts';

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
  if (none && blank.length > SCANS) throw new Plain(`${name} is a scan with more than ${SCANS} pages. Add only the part you need.`);
  const seen = blank.length && blank.length <= SCANS ? recognize(data, blank) : undefined; blank.forEach((i, k) => { if (seen?.[k]?.trim()) pages[i] = `${SCANNED}\n${seen[k]}`; });
  if (!pages.some((p) => /\p{L}{3}/u.test(p.replace(SCANNED, '')))) throw new Plain(`No words could be read in ${name}. If it is a scan, make a sharper one and add it again.`);
  const text = pages.map((p, i) => `[page ${i + 1}]\n${p.trim() || '(No text could be read on this page.)'}\n`).join('\n');
  if (text.length > MAX_FILE) throw new Plain(`${name} is too long. This version reads PDFs with up to ${MAX_FILE / 1000} thousand letters, about 100 pages. Add only the part you need.`);
  return text;
}

const SIDE = 1200, PAGES = `ObjC.import('PDFKit');ObjC.import('AppKit');function run(a){const d=$.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(a[0])),n=Number(d.pageCount),out=[];for(let i=0;i<n;i++){const p=d.pageAtIndex(i);out.push(ObjC.unwrap(p.string)||'');if(i<Number(a[1])){const b=p.boundsForBox(0),k=(Number(a[2])||${SIDE})/Math.max(b.size.width,b.size.height),r=$.NSBitmapImageRep.imageRepWithData(p.thumbnailOfSizeForBox($.NSMakeSize(b.size.width*k,b.size.height*k),0).TIFFRepresentation);r.representationUsingTypeProperties(4,$({})).writeToFileAtomically(a[0]+'-'+(i+1)+'.png',false)}}return JSON.stringify(out)}`;
/** The text of every page of a PDF that a program here made, and pictures of the first ones. Nothing if macOS cannot read it. */
export async function seePages(pdf: Buffer, most: number, signal: AbortSignal, side = SIDE): Promise<{ texts: string[]; pictures: Buffer[] }> {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'trellis-look-'))), at = join(dir, 'a.pdf');
  try {
    writeFileSync(at, pdf);
    const { out } = await run('/usr/bin/sandbox-exec', ['-p', box([dir]), '/usr/bin/osascript', '-l', 'JavaScript', '-e', PAGES, at, String(most), String(side)], { cwd: dir, signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]) }), texts = JSON.parse(out) as string[], pictures: Buffer[] = [];
    for (let i = 1; i <= Math.min(most, texts.length); i++) try { pictures.push(readFileSync(`${at}-${i}.png`)); } catch { break; }
    return { texts, pictures };
  } catch { signal.throwIfAborted(); return { texts: [], pictures: [] }; } finally { rmSync(dir, { recursive: true, force: true }); }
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
