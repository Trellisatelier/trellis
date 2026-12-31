// Every project that is open, and the results they bring in from each other.
// A result is copied, so each folder stays complete. A newer version is only offered: the person decides.
import { existsSync, realpathSync } from 'node:fs';
import { Plain, Store } from './project.ts';
import type { Link } from '../shared/types.ts';

const real = (folder: string) => { try { return realpathSync(folder); } catch { return folder; } };

export class Projects {
  /** By its real folder, so that one project never has two records in memory. */
  private readonly all = new Map<string, Store>();
  /** Something in this project changed. */
  onChange: (s: Store) => void = () => {};
  /** Something came in from another project, so waiting steps may begin. */
  onArrival: (s: Store) => void = () => {};
  private soon: NodeJS.Immediate | undefined;

  get stores() { return [...this.all.values()]; }
  at(folder: string) { return this.all.get(real(folder)); }

  load(folder: string): Store {
    const known = this.at(folder); if (known && Store.has(folder)) return known;
    const s = Store.open(folder);
    for (const [k, o] of this.all) if (o.project.id === s.project.id && !Store.has(o.folder)) this.all.delete(k); // it was moved
    return this.add(s);
  }
  add(s: Store): Store {
    this.all.set(real(s.folder), s); s.onChange = () => { this.onChange(s); this.later(); };
    this.later(); return s;
  }
  rename(s: Store, name: string, remember: (folder: string) => void) {
    const old = s.folder, key = real(old);
    s.rename(name, remember);
    this.all.delete(key);
    this.add(s);
    // Match the old path as well as the id, since copies can share an id.
    for (const other of this.stores) {
      if (other === s) continue;
      const links = [...other.project.steps, ...other.project.removed].map((x) => x.link)
        .filter((l): l is Link => !!l && l.project === s.project.id && l.folder === old);
      if (!links.length) continue;
      for (const link of links) { link.folder = s.folder; link.name = name; }
      // A read-only consumer can still resolve the source by id when reopened.
      try { other.save(); } catch (error) { console.error(error); this.onChange(other); }
    }
    this.onChange(s);
  }
  close(folder: string) { this.all.delete(real(folder)); }

  /** After the change that caused it is completely saved. */
  private later() { this.soon ??= setImmediate(() => { this.soon = undefined; try { this.settle(); } catch (e) { console.error(e); } }); }

  /** The project a result came from, even if its folder was moved since. */
  source(l: Link): Store | undefined { const s = this.at(l.folder); return s?.project.id === l.project ? s : this.stores.find((x) => x.project.id === l.project); }

  /** Brings in what was waited for, and notices what is newer. Nothing that is already there is replaced. */
  settle() {
    for (const s of this.stores) {
      if (!existsSync(s.folder)) continue;
      const offers: Record<string, number> = {}; let came = false;
      for (const x of s.project.steps) {
        const from = x.link && this.source(x.link), v = from && from !== s ? from.ready(x.link!.step) : undefined; if (!v) continue;
        if (!s.current(x.id)) try { s.bring(x.id, from!, true); came = true; } catch (e) { if (!(e instanceof Plain)) console.error(e); }
        else if (v.n > Math.max(x.link!.seen ?? 0, ...s.versions(x.id).map((o) => o.origin ?? 0))) offers[x.id] = v.n;
      }
      if (JSON.stringify(offers) !== JSON.stringify(s.offers)) { s.offers = offers; this.onChange(s); }
      if (came) this.onArrival(s);
    }
  }

  /** Adds a finished or coming result of another project to this one. */
  link(to: Store, folder: string, step: string) {
    const from = this.at(folder); if (!from) throw new Plain('That project is not open any more. Open it once, and try again.');
    if (from === to || from.project.id === to.project.id) throw new Plain('This item is already in this project.');
    to.link(from, step);
  }
  private newer(s: Store, id: string) { const l = s.step(id).link, from = l && this.source(l); if (!from || !s.offers[id] || !from.ready(l.step)) throw new Plain('There is no newer version now.'); return from; }
  /** The newer text, to read before deciding. */
  peek(s: Store, id: string) { const from = this.newer(s, id), step = s.step(id).link!.step; return from.read(step, from.ready(step)!.n); }
  /** Only a person's click calls these two. */
  renew(s: Store, id: string, n: number) { const from = this.newer(s, id); if (from.ready(s.step(id).link!.step)!.n !== n) throw new Plain('It has changed once more. Read the newest version first.'); s.bring(id, from); }
  keep(s: Store, id: string) { this.newer(s, id); s.keepLinked(id, s.offers[id]!); }
}
