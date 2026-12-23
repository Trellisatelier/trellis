// Trellis as a device of its own in the person's Tailscale network. The Tailscale app is not needed on this computer.
// The work is done by a small program that comes with Trellis (tailscale/main.go). It runs only while this is turned on.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { accessSync, constants, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { DevicesView } from '../shared/types.ts';

type Says = { state: string; page?: string; name?: string; address?: string; account?: string; note?: string };
type Options = { /** The program. */ program: string; folder: string; /** Where Trellis listens for what comes in. */ socket: string; changed: () => void };
const STATES: Record<string, DevicesView['tailscale']['state']> = { Running: 'on', NeedsLogin: 'sign-in', NeedsMachineAuth: 'approval' };

export class Tailscale {
  private readonly o: Options; private child: ChildProcessWithoutNullStreams | undefined; private says: Says | undefined; private again: NodeJS.Timeout | undefined; private failed = false;
  constructor(o: Options) { this.o = o; if (this.wanted && this.there) this.start(); }

  private get mark() { return join(this.o.folder, 'on'); }
  private get wanted() { return existsSync(this.mark); }
  private get there() { try { accessSync(this.o.program, constants.X_OK); return true; } catch { return false; } }
  /** Its address in the Tailscale network, while it is connected. */
  get address() { return this.child && this.says?.state === 'Running' ? this.says.address : undefined; }
  /** The names under which a browser finds it. */
  get names() { const n = this.says?.name; return [this.address, n, n?.split('.')[0]].filter((x) => !!x) as string[]; }
  /** Tailscale's own sign-in page, and never another one. */
  get page() { const p = this.says?.page; return p && /^https:\/\/login\.tailscale\.com\//.test(p) ? p : undefined; }

  view(): DevicesView['tailscale'] {
    const s = this.says, state = !this.there ? 'missing' : !this.wanted ? 'off' : this.failed ? 'problem' : (s && STATES[s.state]) || 'starting';
    return { state, page: !!this.page, name: s?.name ?? '', address: this.address ?? '', account: state === 'on' ? s?.account ?? '' : '', note: s?.note ?? '' };
  }
  turn(on: boolean) {
    if (on) { mkdirSync(this.o.folder, { recursive: true, mode: 0o700 }); writeFileSync(this.mark, ''); if (!this.child) this.start(); }
    else { rmSync(this.mark, { force: true }); this.close(); }
    this.o.changed();
  }
  signOut() { this.child?.stdin.write('sign-out\n'); }
  close() { clearTimeout(this.again); const c = this.child; this.child = undefined; this.says = undefined; this.failed = false; if (c) { c.stdin.end(); setTimeout(() => c.kill(), 3000).unref(); } }

  private start() {
    clearTimeout(this.again); const c = spawn(this.o.program, [], { stdio: 'pipe' }); this.child = c;
    const name = `trellis-${hostname().replace(/\.local$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`.slice(0, 63).replace(/-+$/, '');
    createInterface({ input: c.stdout }).on('line', (l) => { if (this.child !== c) return; try { this.says = JSON.parse(l); } catch { return; } this.failed = false; this.o.changed(); });
    let why = ''; c.stderr.on('data', (d) => { why = (why + d).slice(-2000); }); c.stdin.on('error', () => {}); // it ended; that is handled below
    const over = () => { if (this.child !== c) return; if (why) console.error(`Tailscale: ${why}`); this.child = undefined; this.says = undefined; this.failed = true; this.again = setTimeout(() => this.start(), 30_000).unref(); this.o.changed(); };
    c.once('error', over); c.once('exit', over);
    c.stdin.write(`${JSON.stringify({ dir: join(this.o.folder, 'state'), hostname: name, socket: this.o.socket })}\n`);
  }
}
