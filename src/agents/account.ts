// Which account each agent uses. The rules come from Infinitary: signing in runs the program's own sign-in, in a folder
// that Trellis made, and only that one is ever signed out. The sign-in of this computer is used or not used, never changed.
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Plain } from '../engine/project.ts';
import type { AgentInfo, Program, SignedAt, Signing } from '../shared/types.ts';
import { PROGRAMS } from '../shared/who.ts';
import type { Agent, SignIn } from './agent.ts';
import { using, type Account } from './process.ts';

const NAME: Record<Program, string> = { claude: 'Claude', codex: 'Codex', gemini: 'Gemini' }, FOLDER: Record<Program, string> = { claude: 'CLAUDE_CONFIG_DIR', codex: 'CODEX_HOME', gemini: 'HOME' };
/** Until you choose: the sign-in that is there. Google's rules are shown before Gemini is used, so that one waits for you. */
const first = (p: Program): SignedAt => (p === 'gemini' ? 'off' : 'computer');
type Open = { stop: AbortController; url?: string; code?: ((text: string) => void) | undefined };
export type Kept = Partial<Record<Program, SignedAt>>;
type Look = { /** Tells the window how far a sign-in is. */ tell: (s: Signing | null) => void; open: (url: string) => void };

export class Accounts {
  private readonly agents: Record<Program, Agent & SignIn>; private readonly root: string; private readonly keep: (k: Kept) => void; private readonly look: Look; private at: Kept;
  private now: Open | undefined;
  /** How long a program may take to give its page, and a person to sign in. */
  waits = { page: 30_000, person: 5 * 60_000 };

  constructor(agents: Record<Program, Agent & SignIn>, root: string, kept: Kept, keep: (k: Kept) => void, look: Look) {
    this.agents = agents; this.root = root; this.at = { ...kept }; this.keep = keep; this.look = look;
    for (const p of PROGRAMS) this.use(p, kept[p] ?? first(p));
  }

  async info(p: Program): Promise<AgentInfo> {
    const at = this.at[p] ?? first(p), i = await this.agents[p].info();
    return { ...i, at, ...(at === 'off' && !i.missing ? { there: await this.agents[p].who({}).catch(() => null) } : {}) };
  }

  /** Runs the program's own sign-in. It counts only if the program then says that someone is signed in. */
  async signIn(p: Program) {
    if (this.now) throw new Plain('Another sign-in is still open. Finish or cancel it first.');
    const stop = new AbortController(), mine: Open = { stop }, name = NAME[p]; let timer: NodeJS.Timeout | undefined;
    const after = (ms: number, why: string) => { clearTimeout(timer); timer = setTimeout(() => stop.abort(new Plain(why)), ms); };
    this.now = mine; this.look.tell({ provider: p, page: false, code: false });
    try {
      await this.clear(p); mkdirSync(this.folder(p), { recursive: true, mode: 0o700 }); stop.signal.throwIfAborted();
      after(this.waits.page, `${name} did not give its sign-in page, so the sign-in was stopped. Updating the ${name} program may help.`);
      await this.agents[p].signIn(this.own(p), stop.signal, (url, opensItself, code) => {
        if (mine.url || !/^https:\/\//.test(url)) return;
        mine.url = url; mine.code = code; after(this.waits.person, 'Nobody signed in within five minutes, so the sign-in was stopped.');
        if (!opensItself) this.look.open(url);
        this.look.tell({ provider: p, page: true, code: !!code });
      });
      clearTimeout(timer); stop.signal.throwIfAborted();
      if (await this.agents[p].who(this.own(p)) === null) throw new Plain(`${name} was not signed in. Check your internet connection and try again.`);
      stop.signal.throwIfAborted(); this.save(p, 'own');
    } catch (e) {
      await this.clear(p).catch(() => {}); // nothing half done stays; what cannot be cleared now is cleared before the next try
      if (stop.signal.aborted && !(stop.signal.reason instanceof Plain)) return; // the person canceled it
      throw stop.signal.aborted ? stop.signal.reason : e;
    } finally { clearTimeout(timer); this.now = undefined; this.look.tell(null); }
  }
  cancel() { this.now?.stop.abort(); }
  /** Opens the sign-in page again. */
  page() { if (this.now?.url) this.look.open(this.now.url); }
  code(text: string) { if (!text.trim()) throw new Plain('Paste the code first.'); this.now?.code?.(text.trim()); }

  /** Uses the sign-in that this computer already has. */
  async useComputer(p: Program) {
    if (await this.agents[p].who({}) === null) throw new Plain(`${NAME[p]} is not signed in on this computer. Sign in here instead.`);
    await this.clear(p); this.save(p, 'computer');
  }

  /** Nothing uses this agent any more, also after a restart. Only a sign-in made here is signed out. */
  async disconnect(p: Program, stopWork: () => Promise<void>) {
    const was = this.at[p] ?? first(p); this.use(p, 'off');
    try { await stopWork(); await this.clear(p); } catch (e) { this.use(p, was); throw e; }
    this.save(p, 'off');
  }

  private folder(p: Program) { return join(this.root, p); }
  private own(p: Program): Account { return { env: { [FOLDER[p]]: this.folder(p) } }; }
  private use(p: Program, at: SignedAt) { using[p] = at === 'own' ? this.own(p) : at === 'off' ? { off: `${NAME[p]} is disconnected. You can connect it under Settings, Agents and models.` } : {}; }
  private save(p: Program, at: SignedAt) { this.at[p] = at; this.use(p, at); this.keep(this.at); }
  private async clear(p: Program) {
    if (!existsSync(this.folder(p))) return;
    const a = this.agents[p], own = this.own(p);
    if (await a.who(own) !== null) { await a.signOut(own); if (await a.who(own) !== null) throw new Plain(`${NAME[p]} could not be signed out, so nothing was changed. Try again.`); }
    rmSync(this.folder(p), { recursive: true, force: true });
  }
}
