// Answers the window. Every request is checked here before the engine sees it.
import { writeIn } from '../engine/language.ts';
import { LANGUAGES } from '../shared/languages.ts';
import { app, dialog, ipcMain, powerSaveBlocker, shell, systemPreferences, utilityProcess, type BrowserWindow } from 'electron';
import { accessSync, constants, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { claude } from '../agents/claude.ts';
import { codex } from '../agents/codex.ts';
import { gemini } from '../agents/gemini.ts';
import { Accounts, type Kept as Signs } from '../agents/account.ts';
import { type Agents } from '../agents/agent.ts';
import { Services } from '../agents/services.ts';
import { Devices } from './devices.ts';
import { MODEL, Voice, type ModelFile } from './voice.ts';
import { stopAll } from '../agents/process.ts';
import { evidence, mapEvidencePages } from '../engine/evidence.ts';
import { exportStepZip } from '../engine/export.ts';
import { inspectInputs, pdfExcerpt, provided, renderSlides, seePages } from '../engine/files.ts';
import { Plain, sha, Store, write } from '../engine/project.ts';
import { Overview } from '../engine/overview.ts';
import { Projects } from '../engine/projects.ts';
import { fullText, addSource, completeList, keepCopies } from '../engine/sources.ts';
import { enhanceWithLinks, extractUrls, fetchWhole, unfetchedUrls } from '../engine/link.ts';
import { advise, Coordinator, draftStep, localName, nameFor } from '../engine/coordinator.ts';
import { look as lookAt } from '../engine/github.ts';
import { addSkill, dropSkill, keepOwnIn, keepSkill, library, pageOf, putBack, spare } from '../engine/skills.ts';
import { Remote } from '../engine/remote.ts';
import { kit, Runner } from '../engine/run.ts';
import { Pilot } from '../engine/pilot.ts';
import { propose } from '../engine/template.ts';
import { usualOf } from '../shared/plan.ts';
import electronUpdater from 'electron-updater';
import { buildUpdateInfo, checkForUpdates, detectInstallMethod, isTrustedReleaseUrl } from '../shared/updates.ts';
import { leads, maker, PROGRAMS, SERVICES } from '../shared/who.ts';
import type { AgentInfo, Api, Card, Choice, Part, ProjectView, Program, Provider, Ready, Signing, Skill, UpdateInstallState, Usual } from '../shared/types.ts';
import { dash } from '../shared/types.ts';

const agents: Agents = { claude, codex, gemini }, runner = new Runner(agents, () => known), coordinator = new Coordinator(agents, runner, () => readSettings().usual ?? {}), projects = new Projects();
let known: AgentInfo[] = [];
let updateState: UpdateInstallState = { state: 'idle', percent: 0, message: '' };
const pilot = new Pilot(agents, runner, (s, words, by) => coordinator.talk(s, words, null, known, by), (s, id) => void keepCopies(s, id).catch((e) => console.error(e)));
/** The models that may decide in the person's place: the coordinator first, and one of another company for what its own company wrote. */
const deciders = (s: Store): Choice[] => { const u = usualOf(known, readSettings().usual ?? {}), all = [s.project.coordinator, u?.coordinator, u?.worker, u?.checker].filter((c): c is Choice => !!c && leads(c.provider)), out = all.filter((c, i) => all.findIndex((x) => x.provider === c.provider && x.model === c.model) === i); if (!out.length) throw new Plain('No agent that can decide is connected. Connect one in Settings.'); return out; };
/** One open window: the one on this computer, or a page on another device. Each has its own open project. */
type Seat = { tell: (channel: string, value: unknown) => void; away: boolean; store?: Store | undefined; /** Folders and files the person picked, or the app suggested. */ allowed: Set<string> };
/** What only the person at this computer can do: its windows, its sign-ins and its devices. */
const ONLY_HERE = new Set(['connect', 'disconnect', 'connectService', 'offered', 'chooseModels', 'keyPage', 'devices', 'addDevice', 'editDevice', 'stopLink', 'removeDevice', 'tailscale', 'signPage', 'signCode', 'signCancel', 'pickFolder', 'pickFiles', 'pickBatch', 'selectPages', 'openProject', 'addSkill', 'lookSkills', 'keepSkill', 'renewSkill', 'setHome', 'renameProject', 'showProject', 'show', 'folderReview', 'saveFolderEdits', 'restoreFolder', 'kit', 'exportFiles', 'size', 'language', 'microphone', 'microphoneSettings', 'voice', 'hear', 'checkUpdates', 'installUpdate', 'updateProgress', 'openUpdatePage']);

const settingsFile = () => join(app.getPath('userData'), 'settings.json');
type Kept = { /** Runs on other computers that were started here. */ jobs?: string[]; last?: string; home?: string; /** What the person reads. */ language?: string; usual?: Usual; accounts?: Signs; /** Projects opened on this computer, the latest first. */ recent?: { id: string; folder: string; name: string }[] };
const readSettings = (): Kept => { try { return JSON.parse(readFileSync(settingsFile(), 'utf8')); } catch { return {}; } };
const keep = (x: Kept) => { const all = { ...readSettings(), ...x }; mkdirSync(app.getPath('userData'), { recursive: true }); writeFileSync(settingsFile(), JSON.stringify(all)); };
const remember = ({ folder, project: { id, name } }: Store, away: boolean) => keep({ ...(away ? {} : { last: folder }), recent: [{ id, folder, name }, ...(readSettings().recent ?? []).filter((r) => r.folder !== folder && (r.id !== id || existsSync(r.folder)))] }); // a project that moved is listed once, a copy twice
const homeFolder = () => readSettings().home ?? process.env.TRELLIS_HOME ?? join(homedir(), 'Documents', 'Trellis');
const SIZES = [1, 1.12, 1.25], QUIET = new Set(['renameProject', 'folderReview', 'saveRoundNote', 'read', 'tried', 'pages', 'slideImages', 'fetchLinks', 'files', 'exportFiles', 'pinned', 'skills', 'spareSkills', 'lookSkills', 'skillPage', 'advise', 'allowance', 'folders', 'all', 'overall', 'usual', 'size', 'language', 'devices', 'addDevice', 'editDevice', 'stopLink', 'removeDevice', 'tailscale', 'offered', 'keyPage', 'signPage', 'signCode', 'signCancel', 'draft', 'microphone', 'microphoneSettings', 'voice', 'hear', 'updateInfo', 'checkUpdates', 'installUpdate', 'updateProgress', 'openUpdatePage']);
const installMethodOf = () => {
  let resolved = process.execPath;
  try { resolved = realpathSync(process.execPath); } catch { /* ignore */ }
  const caskroomExists = existsSync('/opt/homebrew/Caskroom/trellis') || existsSync('/usr/local/Caskroom/trellis');
  return detectInstallMethod({ isPackaged: app.isPackaged, execPath: process.execPath, resolvedExecPath: resolved, caskroomExists });
};

export const busy = () => runner.busy || pilot.busy;
let devices: Devices;
const remote = new Remote(runner, { has: (id) => !!readSettings().jobs?.includes(id), add: (id) => { const all = readSettings().jobs ?? []; if (!all.includes(id)) keep({ jobs: [...all.slice(-200), id] }); } });
const excerpts = new Set<string>();
export const quit = () => {
  for (const dir of excerpts) rmSync(dir, { recursive: true, force: true });
  excerpts.clear(); remote.close(); devices?.close(); stopAll();
};

export function answer(window: () => BrowserWindow | undefined) {
  keepOwnIn(join(app.getPath('userData'), 'skills'));
  const here: Seat = { tell: (channel, value) => { const w = window(); if (w && !w.isDestroyed()) w.webContents.send(channel, value); }, away: false, allowed: new Set() }, seats = new Set([here]);
  const tell = (channel: string, value: unknown) => { for (const s of seats) s.tell(channel, value); };
  // what the window knows about every project; only what changed is worked out again
  const views = new Map<Store, ProjectView>(), notes = new Map<string, string>(); let waiting: NodeJS.Timeout | undefined;
  const cards = (): Card[] => (readSettings().recent ?? []).map(({ folder, name }): Card & { made: string } => {
    const s = Store.has(folder) ? projects.at(folder) : undefined; if (s && !views.has(s)) views.set(s, s.view());
    return { folder, name: s?.project.name ?? name, view: s ? views.get(s)! : null, note: s ? '' : !existsSync(folder) ? 'The folder is not there now.' : notes.get(folder) ?? 'Opening it…', made: s?.project.createdAt ?? '' };
  }).sort((a, b) => b.made.localeCompare(a.made)).map(({ made: _, ...c }) => c);
  const later = () => { waiting ??= setTimeout(() => { waiting = undefined; tell('all', cards()); }, 250); };
  const openRest = async () => { for (const { folder } of readSettings().recent ?? []) if (existsSync(folder) && !projects.at(folder)) { try { remote.resume(projects.load(folder)); notes.delete(folder); } catch (e) { notes.set(folder, e instanceof Plain ? e.message : 'It could not be opened.'); } later(); await new Promise((r) => setImmediate(r)); } };
  projects.onChange = (s) => { remote.resume(s); views.delete(s); later(); for (const x of seats) if (x.store === s) x.tell('changed', s.view()); };
  const overview = new Overview(agents, join(app.getPath('userData'), 'conversation.json'), cards, (folder) => projects.at(folder), () => readSettings().usual ?? {});
  writeIn(readSettings().language);
  overview.onChange = () => tell('talk', overview.view());
  projects.onArrival = (s) => { runner.advance(s); };
  const browser = (url: string) => { if (!process.env.TRELLIS_NO_BROWSER) void shell.openExternal(url); }, signs = join(app.getPath('userData'), 'sign-ins'), look = { tell: (s: Signing | null) => here.tell('signing', s), open: browser };
  const accounts = new Accounts({ claude, codex, gemini }, signs, readSettings().accounts ?? {}, (x) => keep({ accounts: x }), look), services = new Services(agents, join(signs, 'services.json'), look);
  const others = () => Promise.all(services.list().map((p) => agents[p]!.info())), everyone = async () => (known = [...await Promise.all(PROGRAMS.map((p) => accounts.info(p))), ...await others()]);
  const isProgram = (p: unknown): p is Program => (PROGRAMS as readonly unknown[]).includes(p), named = (p: unknown) => { if (!isProgram(p)) throw new Plain('There is no such agent.'); return p; };
  /** Ends everything this agent is doing, in every project. */
  const release = async (p: Provider) => {
    const { recent = [], usual } = readSettings(), uses = (c: { provider: string } | undefined) => !c || c.provider === p;
    await runner.leave(p); if (uses(usual?.coordinator)) overview.hush(); for (const { folder } of recent) { const s = projects.at(folder); if (s?.thinking && uses(s.project.coordinator)) coordinator.hush(s); }
  };
  const listed = (folder: string, gone = false) => { if (!readSettings().recent?.some((r) => r.folder === folder)) throw new Plain('This project is not in your list.'); if (!gone && !existsSync(folder)) throw new Plain('The folder is not there now. If you moved it, press Find it.'); return folder; };
  const protectedFolder = (folder: string, at: string) => at === '/' || [homedir(), homeFolder(), app.getPath('userData')].some((p) => { const x = existsSync(p) ? realpathSync(p) : p; return x === at || x.startsWith(`${at}/`); }) || readSettings().recent!.some((x) => x.folder !== folder && existsSync(x.folder) && realpathSync(x.folder).startsWith(`${at}/`));
  const occupied = (folder: string) => { const s = projects.at(folder); return !s ? '' : runner.busyIn(s) ? 'A step is still running in this project. Stop it first.' : s.deciding ? 'An AI is deciding something in this project. Stop it first.' : s.thinking ? 'The coordinator is still answering in this project. Stop it first.' : ''; };
  const say = (s: Store, text: string, about: string | null) => { void coordinator.talk(s, text, about, known).then(() => pilot.allow(s)).catch((e) => console.error(e)); };

  const looked = new Map<string, Skill>(), slideCache = new Map<string, Buffer[]>(), slow = (e: unknown): never => { throw e instanceof Plain ? e : new Plain('GitHub took too long to answer. Try again.'); };
  const serve = (me: Seat): Api => {
  const ranges = new Map<string, number>();
  const choosePaths = async () => {
    const r = process.env.TRELLIS_PICK ? { filePaths: process.env.TRELLIS_PICK.split(':') } : await dialog.showOpenDialog(window()!, { properties: ['openFile', 'multiSelections'], buttonLabel: 'Add', message: 'Up to 50 MB per file. Text limit 300 KB. Choose a page range for PDFs over 300,000 characters or 60 scanned pages.', filters: [{ name: 'PDF, text and pictures', extensions: ['pdf', 'png', 'jpg', 'jpeg', 'md', 'txt', 'csv', 'tsv', 'tex', 'bib', 'cls', 'sty', 'bst', 'json', 'yaml', 'yml', 'xml', 'html', 'py', 'r', 'R', 'do'] }] });
    return r.filePaths;
  };
  const need = () => { if (!me.store) throw new Plain('No project is open.'); return me.store; };
  /** Shows this project. The others go on working. */
  const use = (s: Store): ProjectView => { me.store = s; remember(s, me.away); remote.resume(s); later(); return s.view(); };
  const once = <T>(part: Part, ok: boolean, note: string, value: T, chosen = false) => { me.tell('ready', { part, ok, note, chosen } satisfies Ready); return value; };
  /** Files that were sent from the device, or that the person chooses now. */
  const chosen = async (files?: unknown) => { if (!me.away) return api.pickFiles(); if (!Array.isArray(files) || !files.length || !files.every((f) => me.allowed.has(f))) throw new Plain('Choose the files again.'); return files as string[]; };
  const summarizer = (s: Store) => {
    const u = usualOf(known, readSettings().usual ?? {});
    const pick = [s.project.coordinator, u?.coordinator, u?.worker, u?.checker].find((c): c is Choice => !!c && !!agents[c.provider] && known.some((a) => a.ok && a.provider === c.provider));
    return pick ? { agent: agents[pick.provider]!, choice: pick } : undefined;
  };
  const enrichOnSave = async (s: Store, id: string, raw: string): Promise<string> => {
    const trimmed = raw.trim();
    if (!unfetchedUrls(trimmed).length) return trimmed;
    const step = s.step(id);
    try {
      const res = await enhanceWithLinks({ step, text: trimmed, onlyUnfetched: true, agent: summarizer(s), signal: AbortSignal.timeout(35_000) });
      if (res.fetched.length) {
        const hosts = [...new Set(res.fetched.map((f) => new URL(f.url).hostname.replace(/^www\./, '')))].join(', ');
        s.log('app', `Trellis pulled details from ${hosts} for ${step.name}`);
        return res.text.trim();
      }
    } catch { /* saving user input should never fail if a website is unreachable */ }
    return trimmed;
  };
  const api: Api = {
    async start() {
      const { last } = readSettings(); let view: ProjectView | null = null, lost: string | null = null, note = '';
      once('settings', true, '', 0);
      if (me.store) view = me.store.view(); // the window was reloaded or opened again
      else if (last && !existsSync(last)) lost = last;
      else if (last) try { view = use(projects.load(last)); } catch (e) { note = e instanceof Plain ? e.message : 'The last project could not be opened.'; }
      once('folder', !lost, lost ? 'The folder of your last project is not where it was.' : '', 0);
      once('history', !note, note, 0); once('files', true, '', 0);
      const canWrite = (() => { try { mkdirSync(app.getPath('userData'), { recursive: true }); accessSync(app.getPath('userData'), constants.W_OK); return true; } catch { return false; } })();
      once('computer', canWrite, canWrite ? '' : 'Trellis cannot save its settings on this computer.', 0);
      if (me.away && known.length) { for (const p of ['claude', 'codex'] as const) { const i = known.find((a) => a.provider === p)!; once(p, i.ok, i.note, 0, true); } once('limits', true, '', 0); return { view, agents: known, lost, workflowLoops: true }; } // this computer looked already
      const held = Promise.all([claude, codex].filter((a) => !a.off?.()).map((a) => a.limits())).then((x) => x.every(Boolean), () => false).then((ok) => once('limits', ok, ok ? '' : 'The installed Claude Code or Codex cannot be held to its limits. Updating both may help.', 0));
      const more = [await accounts.info('gemini'), ...await others()], enough = more.some((a) => a.ok); // with another service, a program that is missing does not stop the opening
      known = [...await Promise.all((['claude', 'codex'] as const).map((p) => accounts.info(p).then((i): AgentInfo => once(p, i.ok, i.note, i, i.at === 'off' || enough)))), ...more];
      await held; void openRest();
      return { view, agents: known, lost, workflowLoops: true };
    },
    async agents() { return everyone(); },
    async connect(p, how) { if (how === 'computer') await accounts.useComputer(named(p)); else await accounts.signIn(named(p)); const all = await everyone(); runner.resume(); return all; },
    async disconnect(p) {
      if (isProgram(p)) await accounts.disconnect(p, async () => { await release(p); stopAll(p); }); // and anything else it was asked, such as a recommendation
      else { await release(p); services.disconnect(p); }
      return everyone();
    },
    async connectService(x) { if (!x) await services.signIn(); else { if (!Object.hasOwn(SERVICES, x.kind)) throw new Plain('There is no such service.'); await services.connect(x); } return everyone(); },
    async offered(p) { return services.offered(p); },
    async chooseModels(p, ids) { const failed = await services.choose(p, ids), agents = await everyone(); runner.resume(); return { agents, failed }; },
    async devices() { return devices.view(); },
    async addDevice(client) { return devices.add(client); },
    async editDevice(id, change) { devices.edit(id, change); },
    async stopLink() { devices.stop(); },
    async removeDevice(id) { devices.remove(id); },
    async tailscale(what) { const t = devices.tailscale; if (what === 'sign-in') { if (t.page) browser(t.page); } else if (what === 'sign-out') t.signOut(); else t.turn(what === 'on'); },
    async keyPage(kind) { const s = Object.hasOwn(SERVICES, kind) ? SERVICES[kind as keyof typeof SERVICES] : undefined; if (s?.keys) browser(s.keys); else if (kind === 'gemini') browser('https://antigravity.google/terms'); },
    async signPage() { accounts.page(); services.page(); },
    async signCode(text) { accounts.code(text); },
    async signCancel() { accounts.cancel(); services.cancel(); },
    async pickFolder() { const r = await dialog.showOpenDialog(window()!, { properties: ['openDirectory', 'createDirectory'], buttonLabel: 'Use this folder' }); const f = r.filePaths[0]; if (!f) return null; me.allowed.add(f); return f; },
    async pickBatch() {
      const batch = inspectInputs(await choosePaths());
      ranges.clear();
      for (const item of batch) {
        if (!item.error) me.allowed.add(item.file);
        if (item.pages) ranges.set(item.file, item.pages);
      }
      return batch;
    },
    async selectPages(file, first, last) {
      const pages = ranges.get(file);
      if (!pages) throw new Plain('Select the PDF again.');
      const data = pdfExcerpt(file, pages, first, last);
      const dir = mkdtempSync(join(tmpdir(), 'trellis-pages-'));
      excerpts.add(dir);
      const path = join(dir, basename(file).replace(/\.pdf$/i, '').slice(0, 54) + '-pages-' + first + '-' + last + '.pdf');
      writeFileSync(path, data);
      me.allowed.add(path);
      return path;
    },
    async pickFiles() {
      const r = { filePaths: await choosePaths() };
      for (const f of r.filePaths) { provided(f); me.allowed.add(f); } // say now, not later, if one cannot be used
      return r.filePaths;
    },
    async create(input, how, alone, review) {
      if (how === 'quick' && alone === true) throw new Plain('Quick drafts require manual approval.');
      for (const p of [...(input.folder ? [input.folder] : []), ...input.files]) if (!me.allowed.has(p)) throw new Plain('Choose the folder and files again.');
      if (!input.question.trim()) throw new Plain('Write what you want to find out or make.');
      const name = how === 'quick' ? localName(input.question) : await nameFor(agents, known, input.coordinator, input.question, input.files.map((f) => basename(f)), AbortSignal.timeout(20_000)), home = homeFolder();
      let own = name; for (let i = 2; !input.folder && existsSync(join(home, own)); i++) own = `${name}-${i}`;
      const s = projects.add(Store.create({ ...input, name: own, folder: input.folder ?? join(home, own) })); use(s); if (alone === true) s.setPilot(deciders(s)); else if (alone === 'keys' && how !== 'quick') s.setPilot('keys'); if (how === 'plan') say(s, input.question, null); else { propose(s, how, known, readSettings().usual, review); pilot.allow(s); } return s.view();
    },
    async openProject() { const r = await dialog.showOpenDialog(window()!, { properties: ['openDirectory'], buttonLabel: 'Open project' }); return r.filePaths[0] ? use(projects.load(resolve(r.filePaths[0]))) : null; },
    async all() { views.clear(); await openRest(); return cards(); },
    async overall() { return overview.view(); },
    async ask(text) { if (!text.trim()) throw new Plain('Write a message first.'); if (overview.thinking) throw new Plain('The coordinator is still answering. Wait for it, or stop it first.'); void overview.talk(text, known).catch((e) => console.error(e)); },
    async quiet() { overview.hush(); },
    async settle(message, which, yes) { views.clear(); overview.decide(message, which, yes); projects.settle(); },
    async bringIn(folder, step) { projects.link(need(), folder, step); projects.settle(); },
    async renew(id, n) { const s = need(); projects.renew(s, id, n); projects.settle(); },
    async keepLinked(id) { const s = need(); projects.keep(s, id); projects.settle(); },
    async retryPanelist(id, attempt, index) { void runner.retryPanelist(need(), id, attempt, index); },
    async markRevision(id, attempt, index, decision) { need().markRevision(id, attempt, index, decision); },
    async startRound(panel, document, version, follow) { runner.startRound(need(), panel, document, version, follow); },
    async go(ids) { runner.go(need(), ids ?? undefined); },
    async stop(id) { runner.stop(need(), id); },
    async approve(id, sha, reason, keep) { const s = need(); s.approve(id, sha, reason, keep ?? undefined); if (s.step(id).finds) void keepCopies(s, id).catch((e) => console.error(e)); },
    async copies(id) { await keepCopies(need(), id); },
    async group() { need().group(); },
    async visit(id, which, key) { const { url } = need().found(id, which, key); if (!/^https?:\/\/[^\s]+$/.test(url)) throw new Plain('This source has no web address.'); if (me.away) return url; await shell.openExternal(url); },
    async addSource(id, which, what) { const s = need(); await addSource(s, id, which, what); if (which !== 'draft') void keepCopies(s, id).catch((e) => console.error(e)); },
    async completeList(id, which) { await completeList(need(), id, which); },
    async repick(id, version, pick, added) { need().repick(id, version, pick, added); },
    async correctSource(id, version, key, details) { need().correctSource(id, version, key, details); },
    async paper(id, key, readers = [], version) {
      const s = need(), f = s.found(id, s.versions(id).length, key), late = AbortSignal.timeout(75_000);
      const source = s.current(id);
      const copy = s.copyOf(f) ?? await fullText(f, late).catch((e) => { throw e instanceof Plain ? e : new Plain('It took too long. Open the page to get it yourself, then add it with the plus button.'); });
      if (need() !== s || source !== s.current(id) || (version !== undefined && source?.n !== version)) throw new Plain('The source list changed. Open the current list and try again.');
      s.addPaper(f, copy, readers);
    },
    async discard(id, why) { need().discard(id, why); },
    async untell(id, words) { need().untell(id, words); },
    async stillFits(id) { need().stillFits(id); },
    async align(id, wish, ids) { runner.align(need(), id, wish, ids); },
    async revise(id, wish, target, carry, standing) { runner.revise(need(), id, wish, target, carry, standing); },
    async saveDeck(id, deckJson, expected) { const s = need(); s.saveDeck(id, deckJson, expected); projects.settle(); },
    async exportFiles(id, which, firstReference) {
      const s = need(), step = s.step(id);
      const defaultName = `${dash(step.name)}-${which === 'draft' ? 'draft' : `v${which}`}-files.zip`;
      let dest = process.env.TRELLIS_EXPORT_ZIP;
      if (!dest) {
        const picked = await dialog.showSaveDialog(window()!, {
          title: `Export original files for ${step.name}`,
          defaultPath: join(homedir(), 'Downloads', defaultName),
          buttonLabel: 'Export ZIP',
          filters: [{ name: 'ZIP archive', extensions: ['zip'] }],
        });
        if (picked.canceled || !picked.filePath) return { canceled: true, included: [], missing: [], unsupported: [] };
        dest = picked.filePath.endsWith('.zip') ? picked.filePath : `${picked.filePath}.zip`;
      }
      const summary = exportStepZip(s, id, which, dest, firstReference);
      if (!process.env.TRELLIS_EXPORT_ZIP) shell.showItemInFolder(dest);
      return summary;
    },
    async give(id, text, file) {
      const s = need(); if (text !== null) { if (!text.trim()) throw new Plain('Write something first.'); const enriched = await enrichOnSave(s, id, text); s.give(id, { file: 'x.md', data: Buffer.from(`${enriched}\n`) }); }
      else if (s.step(id).runs) { const [f] = await chosen([file]); if (!f) return; if (statSync(f).size > 300_000_000) throw new Plain('This file is too large.'); runner.bring(s, id, readFileSync(f)); }
      else { const [f] = await chosen([file]); if (!f) return; s.give(id, { file: f, ...provided(f) }); }
      runner.advance(s); projects.settle();
    },
    async kit(id) {
      const s = need(), files = kit(s, id), to = process.env.TRELLIS_PICK_KIT ?? (await dialog.showOpenDialog(window()!, { properties: ['openDirectory', 'createDirectory'], buttonLabel: 'Save it here', message: 'Choose where to save the folder with the program.' })).filePaths[0]; if (!to) return;
      const name = `${dash(basename(s.folder))}-to-run`; let dir = join(to, name); for (let i = 2; existsSync(dir); i++) dir = join(to, `${name}-${i}`);
      mkdirSync(dir); for (const [f, data] of Object.entries(files)) writeFileSync(join(dir, f), data); if (!process.env.TRELLIS_PICK_KIT) shell.showItemInFolder(join(dir, 'How-to-run-it.txt'));
    },
    async finishVoting(id, attempt) { runner.finishVoting(need(), id, attempt); },
    async enough(id) { runner.enough(need(), id); },
    async moreTime(id) { runner.moreTime(need(), id); },
    async tried(id, which) { return need().tried(id, which); },
    async sendJob(id, there) { const s = need(); await remote.send(s, id, there); const j = s.job(id); if (j?.state === 'ended' && j.failed) throw new Plain(j.note); },
    async lookJob(id) { await remote.look(need(), id); },
    async stopJob(id) { await remote.cancel(need(), id); },
    async correct(id) { runner.correct(need(), id); },
    async recheck(id) { void runner.start(need(), id, true); },
    async retryReview(id, which) { void runner.retryReview(need(), id, which); },
    async changeIn(folder, changes, coord, unstartedOnly) {
      const s = projects.load(listed(folder));
      if (unstartedOnly && changes.some((c) => c.do !== 'change' || s.state(c.id) !== 'waiting' || s.current(c.id) || s.project.attempts[c.id] || s.step(c.id).lock)) throw new Plain('Choose only unstarted, unlocked steps.');
      if (changes.length) s.change(changes);
      if (coord) { if (!leads(coord.provider)) throw new Plain('Gemini cannot be the coordinator, because Google’s terms do not allow it.'); s.setCoordinator(coord); }
    },
    async unlock(id, why) { need().unlock(id, why); },
    async addFiles(from) {
      const s = need();
      if (from !== undefined && (!Array.isArray(from) || !from.every((f) => me.allowed.has(f)))) throw new Plain('Choose the files again.');
      const files = !me.away && from ? from : await chosen(from);
      return files.length ? s.addFiles(files) : [];
    },
    async addPage(url) { const s = need(), { name, data } = await fetchWhole(url, AbortSignal.timeout(60_000)), dir = mkdtempSync(join(tmpdir(), 'trellis-page-')); try { writeFileSync(join(dir, name), data); return s.addFiles([join(dir, name)]); } finally { rmSync(dir, { recursive: true, force: true }); } },
    async change(changes) { need().edit(changes); },
    async returnStep(id) { need().returnStep(id); },
    async say(text, about) { const s = need(); if (!text.trim()) throw new Plain('Write a message first.'); if (s.thinking) throw new Plain('The coordinator is still answering. Wait for it, or stop it first.'); say(s, text, about); },
    async hush() { coordinator.hush(need()); },
    async amend(message, changes) { need().amend(message, changes); },
    async decide(message, answer) { const s = need(); s.decide(message, answer !== 'no'); if (answer === 'start') runner.go(s); },
    async coordinator(choice) { if (!leads(choice.provider)) throw new Plain('Gemini cannot be the coordinator, because Google’s terms do not allow it.'); need().setCoordinator(choice); },
    async pilot(on) {
      const s = need(); if (on !== true) { pilot.halt(s); s.setPilot(on === 'keys' ? on : null); return; }
      s.setPilot(deciders(s)); if (!s.project.chat.some((m) => m.plan?.state === 'open')) try { runner.go(s); } catch (e) { if (!(e instanceof Plain)) throw e; s.flying = true; } // nothing to start, but perhaps something to decide
      pilot.allow(s);
    },
    async useMine(id) { await runner.useMine(need(), id); },
    async arrange(places, message) { need().arrange(places, message); },
    async rewrite(id, text) { const s = need(); const enriched = await enrichOnSave(s, id, text); s.rewrite(id, enriched); projects.settle(); },
    async fetchLinks(id, text) {
      const s = need(), step = s.step(id);
      if (!extractUrls(text).length) throw new Plain('Add a web link (starting with https://) first.');
      const res = await enhanceWithLinks({ step, text, onlyUnfetched: false, agent: summarizer(s), signal: AbortSignal.timeout(45_000) });
      if (!res.fetched.length) throw new Plain(res.failed[0]?.reason || 'Could not read the linked page.');
      return { text: res.text.trim(), count: res.fetched.length, warnings: res.failed.map((f) => `${f.url}: ${f.reason}`) };
    },
    async enhanceStep(id) {
      const s = need(), step = s.step(id);
      const current = s.read(id);
      if (!extractUrls(current).length) throw new Plain('This step does not contain a web link.');
      const res = await enhanceWithLinks({ step, text: current, onlyUnfetched: false, agent: summarizer(s), signal: AbortSignal.timeout(45_000) });
      if (!res.fetched.length) throw new Plain(res.failed[0]?.reason || 'Could not read the linked page.');
      const nextText = res.text.trim();
      if (nextText !== current.trim()) {
        s.rewrite(id, nextText);
        const hosts = [...new Set(res.fetched.map((f) => new URL(f.url).hostname.replace(/^www\./, '')))].join(', ');
        s.log('app', `Trellis enhanced ${step.name} from ${hosts}`);
        s.save();
        projects.settle();
      }
      return { count: res.fetched.length, warnings: res.failed.map((f) => `${f.url}: ${f.reason}`) };
    },
    async restart(id, words) {
      const s = need(); if (words === null) return runner.restart(s, id);
      if (s.thinking) throw new Plain('The coordinator is still answering. Wait for it, or stop it first.'); s.reopen(id); say(s, words, id);
    },
    async putBack(id) { need().putBack(id); },
    async saveRoundNote(project, note, previous) { need().saveRoundNote(project, note, previous); },
    async restore(id, n) { need().restore(id, n); },
    async read(id, which) { const s = need(); return which === 'newer' ? projects.peek(s, id) : which === 'draft' ? s.draft(id) : which === 'folder' ? ((f) => f.text ?? f.data.toString('utf8'))(provided(s.at(s.step(id)))) : s.read(id, which); },
    async pages(id, which) { return need().pages(id, which); },
    async slideImages(id, which) {
      const pdf = need().pages(id, which); if (!pdf) return [];
      const key = sha(pdf); if (!slideCache.has(key)) { const imgs = await renderSlides(pdf, AbortSignal.timeout(45_000)); if (imgs.length) slideCache.set(key, imgs); return imgs; }
      return slideCache.get(key)!;
    },
    async evidence(id, which) {
      const s = need(), report = evidence(s, id, which);
      const pdf = report && s.pages(id, which);
      if (report && pdf) mapEvidencePages(report, (await seePages(pdf, 0, AbortSignal.timeout(12_000))).texts);
      return report;
    },
    async files(id, which) { return need().made(id, which); },
    async skills() { return library(); },
    async pinned(sha) { return need().skill(sha); },
    async addSkill() {
      const usual = ['.claude/skills', '.codex/skills', '.agents/skills'].map((d) => join(homedir(), d)).find((d) => existsSync(d)); // where Claude Code and Codex keep them
      const folder = process.env.TRELLIS_PICK_SKILL ?? (await dialog.showOpenDialog(window()!, { properties: ['openDirectory', 'showHiddenFiles'], ...(usual ? { defaultPath: usual } : {}), buttonLabel: 'Add this skill', message: 'Choose the folder of a skill. It has a file called SKILL.md in it.' })).filePaths[0];
      return folder ? addSkill(folder) : null;
    },
    async lookSkills(address) { const all = await lookAt(address, AbortSignal.timeout(45_000)).catch(slow); looked.clear(); for (const s of all) looked.set(s.id, s); return all; },
    async keepSkill(id) { const s = looked.get(id); return s ? keepSkill(s) : putBack(id); },
    async renewSkill(id) {
      const s = library().find((x) => x.id === id); if (!s?.from) throw new Plain('This skill is not from GitHub.');
      const { repo, path } = s.from, now = (await lookAt(`https://github.com/${repo}${path ? `/tree/HEAD/${path.split('/').map(encodeURIComponent).join('/')}` : ''}`, AbortSignal.timeout(45_000)).catch(slow)).find((x) => x.id === id); if (!now) throw new Plain('GitHub does not have this skill at its old place any more. Your copy stays as it is.');
      return now.sha === s.sha ? null : keepSkill(now);
    },
    async dropSkill(id) { dropSkill(id); },
    async spareSkills() { return spare(); },
    async skillPage(sha) { const s = [...library(), ...looked.values()].find((x) => x.sha === sha) ?? need().skill(sha); if (!s.from) throw new Plain('This skill is not from GitHub.'); if (me.away) return pageOf(s.from); await shell.openExternal(pageOf(s.from)); },
    async advise(name, goal, format) { if (!goal.trim()) throw new Plain('Say what the step should do first.'); return advise(agents, known, me.store?.project.coordinator, { name, goal, format }, AbortSignal.timeout(60_000)).catch((e) => { throw e instanceof Plain ? e : new Plain('No recommendation could be made now. You can still choose a skill yourself.'); }); },
    async allowance() { return Object.fromEntries(await Promise.all(Object.entries(agents).map(async ([k, a]) => [k, await a!.allowance!().catch(() => [])]))); },
    async language(tag) { if (!Object.hasOwn(LANGUAGES, tag)) throw new Plain('Trellis does not have this language.'); keep({ language: tag }); writeIn(tag); },
    async usual() { return readSettings().usual ?? {}; },
    async setUsual(x) { if (!leads(x.coordinator.provider)) throw new Plain('Gemini cannot be the coordinator, because Google’s terms do not allow it.'); if (maker(x.worker) === maker(x.checker)) throw new Plain('The checker must be from a different company than the agent that does the work.'); keep({ usual: x }); },
    async folders() { return { home: homeFolder(), projects: (readSettings().recent ?? []).map(({ folder, name }) => ({ folder, name, there: existsSync(folder) })) }; },
    async setHome() { const f = process.env.TRELLIS_PICK_HOME ?? (await dialog.showOpenDialog(window()!, { properties: ['openDirectory', 'createDirectory'], buttonLabel: 'Save new projects here' })).filePaths[0]; if (f) keep({ home: f }); },
    async openAt(folder) { return use(projects.load(listed(folder))); },
    async renameProject(folder, name) {
      const s = projects.load(listed(folder)), next = typeof name === 'string' ? name.trim() : '';
      if (s.folder !== folder || protectedFolder(folder, realpathSync(folder))) throw new Plain('Trellis cannot rename this folder.');
      const why = occupied(folder);
      if (why) throw new Plain(why);
      if (overview.thinking) throw new Plain('The coordinator is still answering. Wait for it, or stop it first.');
      const settings = readSettings();
      try {
        projects.rename(s, next, (target) => {
          if (target !== folder && settings.recent!.some((r) => r.folder === target)) throw new Plain('That folder name is already taken. Choose another name.');
          const recent = settings.recent!.map((r) => r.folder === folder ? { id: s.project.id, folder: target, name: next } : r);
          write(settingsFile(), JSON.stringify({ ...settings, recent, ...(settings.last === folder ? { last: target } : {}) }));
        });
      } catch (error) {
        if (error instanceof Plain) throw error;
        console.error(error);
        throw new Plain('Trellis cannot rename this folder.');
      }
      try { overview.rename(folder, s.folder, next); } catch (error) { console.error(error); }
      return s.folder;
    },
    async showProject(folder) { shell.showItemInFolder(listed(folder)); },
    async leaving(folder) {
      listed(folder, true); const there = Store.has(folder); let others: string[] = [];
      if (there) try { others = projects.load(folder).others(); } catch { others = readdirSync(folder).filter((f) => !f.startsWith('.')); } // its record is damaged, so nothing is known to belong to it
      return { there, others, problem: occupied(folder) };
    },
    async forget(folder, trash) {
      listed(folder, true); const why = occupied(folder); if (why) throw new Plain(why);
      if (trash) {
        if (me.away) throw new Plain('A folder can be deleted only at the computer where Trellis runs.');
        // only a folder that holds a project, and never one that holds more than that by its place
        const at = Store.has(folder) ? realpathSync(folder) : ''; if (!at) throw new Plain('There is no Trellis project in this folder now, so it was left alone.');
        if (protectedFolder(folder, at)) throw new Plain('This folder also holds other projects or your own folders, so Trellis does not delete it. You can still remove the project from Trellis.');
        try { await (process.env.TRELLIS_TRASH ? renameSync(at, join(process.env.TRELLIS_TRASH, basename(at))) : shell.trashItem(at)); } catch { throw new Plain('The folder could not be moved to the Trash, so nothing was changed.'); }
      }
      projects.at(folder)?.queue.clear(); projects.close(folder); const { last, recent = [] } = readSettings(); keep({ recent: recent.filter((r) => r.folder !== folder), ...(last === folder ? { last: undefined } : {}) });
      for (const x of seats) if (x.store?.folder === folder) { x.store = undefined; x.tell('changed', null); }
      later();
    },
    async size(times) {
      const w = window(); if (!w || !SIZES.includes(times)) return;
      w.webContents.setZoomFactor(times); const [x, y] = w.getSize() as [number, number], least = [Math.round(900 * times), Math.round(640 * times)] as const;
      w.setMinimumSize(...least); if (x < least[0] || y < least[1]) w.setSize(Math.max(x, least[0]), Math.max(y, least[1]));
    },
    async look() { return me.store?.view() ?? null; },
    async folderReview(id, n) { const s = need(); return s.folders.review(s, id, n).review; },
    async saveFolderEdits(id, n, token) { await runner.saveFolderEdits(need(), id, n, token); },
    async restoreFolder(id, n, token) { need().restoreFolder(id, n, token); },
    async show(id, version) {
      const s = need();
      if (id && version !== undefined) {
        const path = s.versionFolder(id, version);
        const file = join(path, s.step(id).file);
        shell.showItemInFolder(existsSync(file) ? file : path);
        return;
      }
      const file = id ? s.at(s.step(id)) : s.folder, pages = file.replace(/\.tex$/i, '.pdf'), path = existsSync(pages) ? pages : file; if (!existsSync(path)) throw new Plain('It is not in the folder yet.'); shell.showItemInFolder(path); },
    async draft(words, now, using) {
      const s = need(); if (!words.trim()) throw new Plain('Say what the step should do first.');
      return draftStep(agents, s, known, readSettings().usual ?? {}, { words: words.trim().slice(0, 20_000), now, using }, AbortSignal.timeout(3 * 60_000)).catch((e) => { if (!(e instanceof Plain)) console.error(e); throw e instanceof Plain ? e : new Plain(e?.name === 'TimeoutError' ? 'It took too long to make the step. Try again.' : 'The step could not be made now. Try again.'); });
    },
    async microphone() { const say = process.env.TRELLIS_MIC; return say ? say === 'yes' : systemPreferences.askForMediaAccess('microphone'); },
    async microphoneSettings() { await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone'); },
    async voice(get) { if (get) void voice.download(); const v = voice.view(); if (v.state === 'ready') voice.warm(); return v; },
    async hear(sound) { return voice.hear(sound); },
    async updateInfo() { return buildUpdateInfo(app.getVersion(), installMethodOf()); },
    async checkUpdates() { return checkForUpdates({ currentVersion: app.getVersion(), installMethod: installMethodOf() }); },
    async updateProgress() { return { ...updateState }; },
    async installUpdate() {
      if (installMethodOf() !== 'dmg') throw new Plain('Automatic updates are only available for the installed Mac app.');
      if (updateState.state === 'downloading' || updateState.state === 'installing') return { ...updateState };
      const { autoUpdater } = electronUpdater;
      autoUpdater.autoDownload = false;
      autoUpdater.autoInstallOnAppQuit = false;
      updateState = { state: 'downloading', percent: 0, message: 'Downloading update…' };
      const onProgress = (p: { percent?: number }) => {
        const pct = Math.max(0, Math.min(100, Math.round(p.percent ?? 0)));
        updateState = { state: 'downloading', percent: pct, message: `Downloading update… ${pct}%` };
      };
      autoUpdater.on('download-progress', onProgress);
      void (async () => {
        try {
          const checked = await autoUpdater.checkForUpdates();
          if (!checked?.updateInfo) throw new Error('No update package was found on GitHub Releases.');
          await autoUpdater.downloadUpdate();
          updateState = { state: 'installing', percent: 100, message: 'Installing update and restarting…' };
          autoUpdater.quitAndInstall(true, true);
        } catch (err) {
          console.error('Auto-update failed:', err);
          updateState = { state: 'error', percent: 0, message: err instanceof Error ? err.message : 'Could not download or install the update.' };
        } finally {
          autoUpdater.removeListener('download-progress', onProgress);
        }
      })();
      return { ...updateState };
    },
    async openUpdatePage(url) {
      if (!isTrustedReleaseUrl(url)) throw new Plain('That link is not a trusted Trellis release page.');
      await shell.openExternal(url);
    },
  };

  return api;
  };

  /** Does what a window asks. Answers with the result, or with words for the person. */
  const request = async (me: Seat, api: Api, name: string, args: unknown[]) => {
    if (!Object.hasOwn(api, name) || (me.away && ONLY_HERE.has(name))) return { error: 'This can only be done at the computer where Trellis runs.' };
    try { const value = await (api[name as keyof Api] as (...a: unknown[]) => unknown)(...args); if (me.store && !QUIET.has(name)) runner.advance(me.store); return { value }; } // an approval may let the next step begin
    catch (err) { if (!(err instanceof Plain)) console.error(err); return { error: err instanceof Plain ? err.message : 'Something unexpected went wrong. Try again.' }; }
  };

  const mine = serve(here);
  for (const name of Object.keys(mine)) ipcMain.handle(name, (e, ...args) => (e.senderFrame !== window()?.webContents.mainFrame ? { error: 'This request did not come from the Trellis window.' } : request(here, mine, name, args)));

  let awake: number | undefined; // the computer does not fall asleep while another device is connected
  const test = JSON.parse(process.env.TRELLIS_VOICE ?? '{}') as { helper?: string; from?: string; files?: ModelFile[] }; // tests bring a small model of their own
  const voice = new Voice(join(app.getPath('userData'), 'models', MODEL), (dir, said, gone) => {
    const c = utilityProcess.fork(test.helper ?? join(import.meta.dirname, 'voiceHelper.js'), [dir], { serviceName: 'Trellis Voice', stdio: 'inherit' }); c.on('message', said); c.once('exit', gone);
    return { send: (m) => c.postMessage(m), stop: () => { c.kill(); } };
  }, test.from, test.files);
  devices = new Devices({
    folder: join(app.getPath('userData'), 'devices'), tailscale: process.env.TRELLIS_TAILSCALE ?? join(app.isPackaged ? process.resourcesPath : join(import.meta.dirname, '../../vendor'), 'tailscale/trellis-tailscale'), ui: join(import.meta.dirname, '../renderer'),
    changed: () => { here.tell('devices', devices.view()); if (devices.inUse) awake ??= powerSaveBlocker.start('prevent-app-suspension'); else if (awake !== undefined) { powerSaveBlocker.stop(awake); awake = undefined; } },
    open: (say) => {
      const seat: Seat = { tell: say, away: true, allowed: new Set() }, api = serve(seat), sent = mkdtempSync(join(tmpdir(), 'trellis-sent-')); seats.add(seat);
      return {
        get project() { return seat.store?.project.id; },
        get current() { return seat.store?.project; },
        get coordinator() { return usualOf(known, readSettings().usual ?? {})?.coordinator; },
        call: (name, args) => request(seat, api, name, args),
        take(name, data) { const file = join(mkdtempSync(join(sent, 'f-')), basename(name).replace(/[\p{C}/\\:]/gu, ' ').trim().slice(-120) || 'File'); writeFileSync(file, data); provided(file); seat.allowed.add(file); return file; },
        again() { if (seat.store) say('changed', seat.store.view()); say('all', cards()); say('talk', overview.view()); },
        close() { seats.delete(seat); rmSync(sent, { recursive: true, force: true }); },
      };
    },
  });
}
