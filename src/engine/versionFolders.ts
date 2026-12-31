// Visible working copies are disposable. The version store remains authoritative.
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { homeOf, isPdf, isPicture, isTex, Plain, type FolderReview, type Step, type Version } from '../shared/types.ts';
import { textName } from './files.ts';
import { isProposal, proposalSections } from './sections.ts';
import type { Store } from './project.ts';

const hash = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');
const marker = '.trellis-version';
const stat = (path: string) => lstatSync(path, { throwIfNoEntry: false });
const unsafe = () => new Plain('The version folder is unavailable. Check its location and permissions.');
const stale = () => new Plain('The file changed again just now. Try once more.');
const checkName = (name: string) => {
  if (!/^(?:(?:figures|Sections)\/)?[^./\\\0][^/\\\0]*$/.test(name)) throw unsafe();
};

function directory(path: string, create: boolean) {
  if (create && !stat(path)) mkdirSync(path);
  if (!stat(path)?.isDirectory()) throw unsafe(); // never follow a symlink
}

type Layout = { folder: string; owner: string; expected: Map<string, string>; sections: string[] };
type Files = Record<string, Buffer>;

function contents(store: Store, s: Step, v: Version) {
  const data = store.inputData(s.id, v.n, false);
  const split = isProposal(s) && proposalSections(data.toString('utf8'));
  const files: Files = store.made(s.id, v.n);
  // Bundle the actual input bytes available to this program. A newer CSV in
  // the project's data folder must not change the reproducible copy.
  if (s.codes || s.runs || isTex(s.file)) {
    for (const [id, n] of Object.entries(v.from)) {
      const input = store.project.steps.find((x) => x.id === id);
      if (!input) continue;
      if (s.codes || s.runs) {
        const name = textName(input.file);
        files[name] ??= store.inputData(id, n, isPdf(input.file) || isPicture(input.file));
        if (input.codes) {
          const helper = store.made(id, n)['trellis.py'];
          if (helper) files['trellis.py'] ??= helper;
        }
      } else if (/\.(bib|cls|sty|bst)$/i.test(input.file)) files[input.file] ??= store.inputData(id, n, false);
    }
  }
  if (v.pdf) files[s.file.replace(/\.tex$/i, '.pdf')] = store.pages(s.id, v.n)!;
  files[s.file] = split ? Buffer.from(split.main) : data;
  if (split) for (const [name, text] of Object.entries(split.parts)) files[name] = Buffer.from(text);
  return { files, sections: split ? Object.keys(split.parts) : [] };
}

function writeCopy(folder: string, owner: string, files: Files) {
  // Populate a new directory before exposing it. Never fill in a partially
  // edited directory or reuse one supplied by a different project.
  const temp = join(dirname(folder), '.v-' + randomUUID());
  mkdirSync(temp);
  for (const [name, data] of Object.entries(files)) {
    checkName(name);
    const path = join(temp, name);
    directory(dirname(path), true);
    writeFileSync(path, data, { flag: 'wx' });
  }
  writeFileSync(join(temp, marker), owner, { flag: 'wx' });
  if (stat(folder)) throw unsafe();
  renameSync(temp, folder);
}

function owned(folder: string, owner: string) {
  const path = join(folder, marker);
  return stat(folder)?.isDirectory() && stat(path)?.isFile() && stat(path)!.size === owner.length && readFileSync(path, 'utf8') === owner;
}

function checkPath(store: Store, layout: Layout) {
  const root = dirname(layout.folder), group = dirname(root);
  if (group !== store.folder) directory(group, false);
  directory(root, false);
  if (!owned(layout.folder, layout.owner)) throw unsafe();
}

function fileInfo(folder: string, name: string) {
  checkName(name);
  const path = join(folder, name);
  if (dirname(path) !== folder && !stat(dirname(path))?.isDirectory()) return;
  const info = stat(path);
  if (info?.isFile() && info.size <= 50_000_000) return info;
}

export class VersionFolders {
  private layouts = new Map<string, Layout>();
  private cache = new Map<string, { stamp: string; digest: string }>();

  relocate(from: string, to: string) {
    for (const layout of this.layouts.values()) layout.folder = join(to, relative(from, layout.folder));
    this.cache.clear();
  }

  ensure(store: Store, s: Step, v: Version) {
    const key = s.id + '/' + v.n;
    const existing = this.layouts.get(key);
    if (existing) {
      if (stat(existing.folder)) { checkPath(store, existing); return existing; }
      this.layouts.delete(key);
    }
    const group = store.project.grouped ? join(store.folder, s.runs ? 'results' : homeOf(s)) : store.folder;
    const stem = s.file.replace(/(?:\.slides\.json|\.[^.]+)$/i, '') || s.id;
    checkName(stem);
    directory(group, true);
    const owner = hash(JSON.stringify([store.project.id, s.id, v.n, v.sha]));
    const root = join(group, stem), fallback = join(group, stem + '-' + s.id);
    let folder = '';
    for (const base of [root, fallback]) {
      if (stat(base) && !stat(base)?.isDirectory()) continue;
      const candidate = join(base, 'v' + v.n);
      if (owned(candidate, owner)) { folder = candidate; break; }
      if (!folder && !stat(candidate) && (!stat(base) || !stat(join(base, 'v1')) || (v.n > 1 && dirname(this.layouts.get(s.id + '/1')?.folder ?? '') === base))) folder = candidate;
    }
    if (!folder) throw unsafe();
    const { files, sections } = contents(store, s, v);
    if (!stat(folder)) {
      directory(dirname(folder), true);
      writeCopy(folder, owner, files);
    }
    const expected = new Map(Object.entries(files).map(([name, data]) => [name, hash(data)]));
    const layout = { folder, owner, expected, sections };
    this.layouts.set(key, layout);
    return layout;
  }

  // A read-only project or a name collision must never prevent access to history.
  publish(store: Store, s: Step, v: Version) {
    if (!store.project.grouped) return;
    try { this.ensure(store, s, v); } catch { /* The Finder action retries and reports errors. */ }
  }

  private changed(layout: Layout, fresh?: Map<string, Buffer>) {
    const changes: [string, string][] = [];
    for (const [name, want] of layout.expected) {
      const path = join(layout.folder, name), info = fileInfo(layout.folder, name);
      if (!info) { changes.push([name, 'missing']); continue; }
      const stamp = [info.ino, info.ctimeMs, info.mtimeMs, info.size].join('/');
      let entry = this.cache.get(path);
      if (fresh || entry?.stamp !== stamp) {
        const bytes = readFileSync(path);
        fresh?.set(name, bytes);
        entry = { stamp, digest: hash(bytes) };
        this.cache.set(path, entry);
      }
      if (entry.digest !== want) changes.push([name, entry.digest]);
    }
    return changes;
  }

  changes(store: Store) {
    const edits: Record<string, number[]> = {};
    for (const s of store.project.steps) for (const v of store.versions(s.id)) {
      const layout = this.layouts.get(s.id + '/' + v.n);
      if (!layout) continue;
      try {
        checkPath(store, layout);
        if (this.changed(layout).length) (edits[s.id] ??= []).push(v.n);
      } catch { /* An unavailable copy does not change the approved version. */ }
    }
    return edits;
  }

  // Only a clean, complete folder counts as managed when checking for other
  // files before moving a project to the Trash. Preserve edits and extra files.
  cleanRoots(store: Store) {
    const managed = new Set<string>(), roots = new Set<string>();
    for (const layout of this.layouts.values()) {
      try {
        checkPath(store, layout);
        if (this.changed(layout).length) continue;
        const names = new Set([marker, ...layout.expected.keys()]);
        if (readdirSync(layout.folder, { recursive: true, withFileTypes: true }).some((e) => {
          const path = relative(layout.folder, join(e.parentPath, e.name));
          return e.isDirectory() ? ![...names].some((n) => n.startsWith(path + '/')) : !names.has(path);
        })) continue;
        managed.add(layout.folder);
        roots.add(dirname(layout.folder));
      } catch { /* Unknown contents must remain visible. */ }
    }
    return [...roots].filter((root) => readdirSync(root).every((name) => managed.has(join(root, name)))).map((root) => relative(store.folder, root));
  }

  review(store: Store, id: string, n: number, token?: string) {
    const s = store.step(id), v = store.versions(id)[n - 1];
    if (!v || v.n !== n) throw new Plain('That version does not exist.');
    const layout = this.ensure(store, s, v), current = store.current(id)!;
    const bytes = new Map<string, Buffer>(), changed = this.changed(layout, bytes);
    const stamp = hash(JSON.stringify([layout.owner, current.n, current.sha, changed]));
    if (!changed.length || (token !== undefined && stamp !== token)) throw stale();
    const { files } = contents(store, s, v);
    const source = new Set([s.file, ...layout.sections]);
    const binary = isPdf(s.file) || isPicture(s.file);
    let data = bytes.get(s.file);
    const canEdit = changed.some(([name]) => source.has(name));
    let reason = s.link ? 'This version comes from another project.' :
      !canEdit || !data || changed.some(([name]) => source.has(name) && !bytes.has(name)) ? 'Edit the source file to save a new version.' : '';
    if (!reason && data && layout.sections.length) {
      const main = data.toString('utf8'), used = new Set<string>();
      // Only inline the exact filenames generated from this approved snapshot.
      const joined = main.replace(/\\input\{(Sections\/[^{}]+)\}(%\r?\n)?/g, (all, name: string, newline?: string) => {
        if (!source.has(name) || used.has(name)) return all;
        used.add(name);
        const part = bytes.get(name)!.toString('utf8');
        return !newline && part.endsWith('%') ? part.slice(0, -1) : part;
      });
      if (used.size !== layout.sections.length || /\\(?:input|include)\s*\{/.test(joined)) reason = 'Keep each section input exactly once in the main file.';
      data = Buffer.from(joined);
    }
    const review: FolderReview = { token: stamp, reason, files: changed.map(([name]) => ({
      name, source: source.has(name), missing: !bytes.has(name),
      ...((source.has(name) && !binary || /\.(?:py|json|txt|md|tex|csv|tsv)$/i.test(name)) && files[name]!.length < 500_000 && (bytes.get(name)?.length ?? 0) < 500_000
        ? { before: files[name]!.toString('utf8'), after: bytes.get(name)?.toString('utf8') ?? '' } : {}),
    })) };
    return { layout, review, data, files, v };
  }

  restore(store: Store, id: string, n: number, token: string) {
    if (!token) throw stale();
    const { layout, files } = this.review(store, id, n, token);
    const backup = layout.folder + '-edits-' + randomUUID().slice(0, 8);
    renameSync(layout.folder, backup);
    try { writeCopy(layout.folder, layout.owner, files); }
    catch (err) {
      if (!stat(layout.folder)) renameSync(backup, layout.folder);
      throw err;
    }
    return basename(backup);
  }
}
