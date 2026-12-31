// One project in one real folder. This is the only code that writes project state.
//
//   <folder>/steps/Question.md ...        the accepted files, for people, in one folder for each kind
//   <folder>/.trellis/project.json        steps, versions, decisions
//   <folder>/.trellis/versions/<step>/    every accepted version, never changed
//   <folder>/.trellis/attempts/<id>/      an agent's own working folder
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path';
import { laterName, partialIdeas, REPROGRAMMED, modelsOf, partLimits, sameModel, tableLimits, amend, apply, builtOn, checkFeedback, pinned, coreText, goesOn, idsOf, lengthRule, isDocument, newId, open, rulesText, stale, usedOf } from '../shared/plan.ts';
import { ruled } from '../shared/rulings.ts';
import { revisionPoints } from '../shared/diff.ts';
import { optionOf, readChoice, writeChoice } from '../shared/choice.ts';
import { compose, coverWarnings, hasTitle, keepOnly, paperId, paperLabel, parse, type Found } from '../shared/sources.ts';
import type { Looked } from './sources.ts';
import { library, parseSkill } from './skills.ts';
import { provided, readText, take, textName, type Provided } from './files.ts';
import { inputSize, textKey } from '../shared/inputSize.ts';
import { isStructuredData } from './profile.ts';
import { readCode } from '../shared/code.ts';
import { deckToHtml, formatSlideDeck, parseSlideDeck } from '../shared/slides.ts';
import { dash, filesOf, GROUPS, homeOf, isPdf, isPicture, isSlideDeck, isTex, isYours, Plain, type Attempt, type Change, type Choice, type Decider, type Event, type FlagCounts, type Job, type Link, type Message, type NewProject, type Outside, type Project, type ProjectView, type RoundNote, type RevisionDecision, type RevisionTarget, type Section, type Skill, type SkillRef, type Step, type StepState, type Try, type Version, type Places } from '../shared/types.ts';
import { budgetReport } from './budget.ts';
import { grantNotes, grantRole, submissionReview } from './readiness.ts';
import { evidence, flagCounts } from './evidence.ts';
import { VersionFolders } from './versionFolders.ts';

export { Plain };

const HIDDEN = '.trellis';
const SAFE_NAME = /^[^./\\\0][^/\\\0]{0,120}$/;
const SAFE_ID = /^[a-z0-9-]{1,60}$/;

export const sha = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
/** Changing any of these means the step's result no longer matches its instructions. */
export const rulesOf = (s: Step) => sha(rulesText(s));
const coreOf = (s: Step) => sha(coreText(s));

/** Writes the whole file or nothing, even if the computer stops halfway. */
export function write(path: string, data: string | Buffer) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${randomUUID().slice(0, 8)}.tmp`, fd = openSync(tmp, 'wx');
  try {
    try { writeFileSync(fd, data); fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(tmp, path);
  } catch (error) {
    try { rmSync(tmp, { force: true }); } catch { /* Preserve the original write failure. */ }
    throw error;
  }
}

/** Compound extension helper so editable slide decks (*.slides.json) keep their full suffix. */
const fileExt = (name: string) => (/\.slides\.json$/i.test(name) ? '.slides.json' : extname(name));

/** What an item is called after its file: without what a file name cannot have. */
const tidy = (name: string) => name.slice(0, name.length - fileExt(name).length).replace(/[/\\\0:\s]+/g, ' ').replace(/^[. ]+/, '').slice(0, 80).trim() || 'File';

/** The fingerprint of a file in the folder, or nothing if there is no such file. */
function onDisk(path: string): string | undefined {
  try { return sha(readFileSync(path)); } catch (e) { return (e as NodeJS.ErrnoException).code === 'ENOENT' ? undefined : 'unreadable'; }
}

const safeLink = (l?: Link) => !l || (SAFE_ID.test(l.step) && /^[a-z0-9-]{1,40}$/.test(l.by) && [l.project, l.folder, l.name].every((x) => typeof x === 'string'));
/** project.json can come from someone else, so names that could point outside the folder are refused. */
const safeSkill = (k?: SkillRef) => !k || (SAFE_ID.test(k.id) && typeof k.name === 'string' && /^[0-9a-f]{64}$/.test(k.sha));
const safeReview = (x: Pick<Attempt, 'panel' | 'carry' | 'replies' | 'items' | 'wishes' | 'subject'>) =>
  (x.subject === undefined || (typeof x.subject === 'string' && SAFE_ID.test(x.subject))) &&
  (x.wishes === undefined || (Array.isArray(x.wishes) && x.wishes.every((w) => typeof w === 'string'))) &&
  (x.items === undefined || (Array.isArray(x.items) && x.items.every((i) => typeof i?.text === 'string' && ['open', 'addressed', 'deferred', 'rejected'].includes(i.decision)))) &&
  (x.carry === undefined || (Array.isArray(x.carry) && x.carry.every((c) => typeof c === 'string' && c.length <= 2000))) &&
  (x.panel === undefined || (Array.isArray(x.panel) && x.panel.every((r) => typeof r?.report === 'string' &&
    (r.issue === undefined || typeof r.issue === 'string') &&
    (r.inputs === undefined || (Array.isArray(r.inputs) && r.inputs.every((i) => typeof i?.file === 'string' && Number.isSafeInteger(i.version) && i.version > 0 && Number.isSafeInteger(i.bytes) && i.bytes >= 0 && /^[0-9a-f]{64}$/.test(i.sha)))) &&
    typeof r.choice?.name === 'string' && typeof r.choice.model === 'string' && SAFE_ID.test(r.attempt)))) &&
  (x.replies === undefined || (Array.isArray(x.replies) && x.replies.every((r) => typeof r?.choice?.name === 'string' &&
    Array.isArray(r.ideas) && r.ideas.every((o) => [o?.name, o?.what, o?.good, o?.risk].every((s) => typeof s === 'string')))));
const safeFiles = (f: Record<string, string> = {}) => Object.entries(f).every(([name, x]) => SAFE_NAME.test(name.replace(/^figures\//, '')) && /^[0-9a-f]{64}$/.test(x));
const safePlaces = (p: Places) => p?.h >= 50 && p.h <= 10_000 && !!p.at && typeof p.at === 'object' && Object.values(p.at).every((q) => [q?.x, q?.y].every((n) => typeof n === 'number' && n >= 0 && n <= 1));
/** A proposed step keeps its position across renames and final id allocation. */
function layoutFor(places: Places, steps: Step[], oldIds = new Map<string, string>(), newIds = new Map<string, string>()): Places {
  const previous = new Map([...newIds].map(([key, id]) => [id, oldIds.get(key) ?? id]));
  const at: Places['at'] = {};
  for (const id of new Set([...steps.map((s) => s.id), ...newIds.values()])) {
    const point = places.at[previous.get(id) ?? id];
    if (point) at[id] = { x: point.x, y: point.y };
  }
  return { h: places.h, ...(places.many ? { many: true } : {}), at };
}
const safePage = (p?: Section[]) => !p || (Array.isArray(p) && p.every((x) => typeof x?.title === 'string' && typeof x.what === 'string' && ['text', 'list', 'table', 'cards', 'timeline'].includes(x.show)));
function validNote(p: Project, note: RoundNote) {
  return typeof note?.step === 'string' && Number.isSafeInteger(note.version) && note.version > 0 &&
    p.versions[note.step]?.[note.version - 1]?.n === note.version && typeof note.text === 'string' &&
    note.text.length <= 4000 && ['open', 'continue', 'stop'].includes(note.decision);
}
function valid(p: Project): Project {
  const ids = new Set<string>(), files = new Set<string>();
  if (p?.format !== 1 || !Array.isArray(p.steps) || typeof p.name !== 'string' || !p.versions || !p.attempts || !Array.isArray(p.events)) throw new Error('shape');
  for (const s of p.steps) {
    if (!SAFE_ID.test(s.id) || !SAFE_NAME.test(s.file) || ids.has(s.id) || files.has(s.file.toLowerCase()) || !safeSkill(s.skill) || !safeLink(s.link) || !safePage(s.page) || (s.limit && !(['words', 'pages'].includes(s.limit.of) && s.limit.most > 0))) throw new Error('step');
    if (!Array.isArray(s.needs) || s.needs.some((n) => !ids.has(n))) throw new Error('needs'); // steps are kept in order, so work can never go in a circle
    if (s.kind === 'agent' && !(s.goal && s.worker && (s.minutes === 0 || s.minutes) && s.tries && (s.checker || !s.ideas) && (!s.reviews || (Array.isArray(s.reviewers) && s.reviewers.length)))) throw new Error('agent');
    ids.add(s.id); files.add(s.file.toLowerCase());
  }
  checkFeedback(p.steps, p.versions);
  if (p.roundNotes !== undefined && (!Array.isArray(p.roundNotes) || !p.roundNotes.every((n) => validNote(p, n)))) throw new Error('roundNotes');
  if (p.places && !safePlaces(p.places)) delete p.places; // only the picture, so it never keeps a project from opening
  p.removed ??= []; p.chat ??= []; // projects made before these existed
  if (!Array.isArray(p.removed) || !Array.isArray(p.chat)) throw new Error('shape');
  for (const m of p.chat) if (m?.plan?.places && !safePlaces(m.plan.places)) delete m.plan.places;
  for (const s of p.removed) { if (!SAFE_ID.test(s.id) || !SAFE_NAME.test(s.file) || ids.has(s.id) || files.has(s.file.toLowerCase()) || !safeSkill(s.skill) || !safeLink(s.link) || !safePage(s.page)) throw new Error('removed'); ids.add(s.id); files.add(s.file.toLowerCase()); }
  for (const id of ids) {
    p.versions[id]?.forEach((v, i) => {
      if (v.n !== i + 1 || ![v.sha, v.text ?? v.sha, v.pdf ?? v.sha].every((x) => /^[0-9a-f]{64}$/.test(x))) throw new Error('version');
      if (!v.from || typeof v.from !== 'object' || Array.isArray(v.from) ||
        Object.entries(v.from).some(([source, n]) => !ids.has(source) || !Number.isSafeInteger(n) || n < 1 || p.versions[source]?.[n - 1]?.n !== n)) throw new Error('inputs');
      if (v.fits !== undefined && (!v.fits || typeof v.fits !== 'object' || Array.isArray(v.fits) || Object.entries(v.fits).some(([source, n]) => !Object.hasOwn(v.from, source) || !p.versions[source]?.some((x) => x.n === n)))) throw new Error('fits');
      if (v.feedback !== undefined && (!Array.isArray(v.feedback) || new Set(v.feedback).size !== v.feedback.length ||
        !v.feedback.every((source) => typeof source === 'string' && source !== id && Object.hasOwn(v.from, source)))) throw new Error('feedback');
      if (v.remarks !== undefined && typeof v.remarks !== 'string') throw new Error('remarks');
      if (!safeReview(v) || !safeFiles(v.files)) throw new Error('files');
    });
  }
  if (p.papers && !(Array.isArray(p.papers) && p.papers.every((x) => typeof x?.of === 'string' && SAFE_NAME.test(x.file)))) throw new Error('papers');
  for (const [id, j] of Object.entries(p.jobs ?? {})) if (!SAFE_ID.test(id) || !/^[\w-]{8,60}$/.test(j?.id) || !/^[A-Za-z0-9_][\w.-]*(@[A-Za-z0-9_][\w.-]*)?$/.test(j.host) || !/^(~\/)?[\w.\/-]+$/.test(j.folder) || ![j.options, j.setup, j.note, j.at, j.order].every((x) => typeof x === 'string') || (j.job !== undefined && !/^[\w.;-]{1,40}$/.test(j.job))) throw new Error('job');
  for (const [id, all] of Object.entries(p.tries ?? {})) if (!SAFE_ID.test(id) || !Array.isArray(all) || !all.every((t) => SAFE_ID.test(t?.attempt) && safeReview(t) && Number.isInteger(t.no) && Array.isArray(t.results) && (!t.sha || /^[0-9a-f]{64}$/.test(t.sha)))) throw new Error('tries');
  for (const [id, a] of Object.entries(p.attempts)) if (!ids.has(id) || !safeReview(a) || ![...(a.wishes ?? []), ...(a.unsupported ?? [])].every((w) => typeof w === 'string') || (a.remarks !== undefined && typeof a.remarks !== 'string') || !SAFE_ID.test(a.id) || !safeFiles(a.files) || !safeSkill(a.skill)) throw new Error('attempt');
  return p;
}

/** The document of a choice, with what the person chose at the top. */
function chosen(text: string, pick?: string, chooser?: string, added?: string): string {
  const old = readChoice(text); if (!old) throw new Plain('The options cannot be read. Run the step again.');
  const { chooser: _by, added: _more, ...c } = old; // of an earlier choice
  if (!pick || !optionOf(c, pick)) throw new Plain('Choose one of the options.');
  return writeChoice({ ...c, chosen: pick, ...(chooser ? { chooser } : {}), ...(added?.trim() ? { added: added.trim().slice(0, 2000) } : {}) });
}

type Files = Record<string, Buffer>;
type Made = Provided & { pdf?: Buffer; files?: Files };
const prints = (files: Files) => Object.fromEntries(Object.entries(files).map(([name, data]) => [name, sha(data)]));

export class Store {
  private directory: string;
  get folder() { return this.directory; }
  readonly project: Project;
  onChange: () => void = () => {};
  /** Steps you started that wait for what they use. Not kept when the app closes. */
  readonly follow = new Map<string, { version: number; plan: string }>();
  readonly queue = new Set<string>();
  thinking: string | null = null;
  /** The work goes on without the person, and what an AI is deciding now. Only while the app runs. */
  flying = false;
  deciding: ProjectView['deciding'] = null;
  /** Newer versions of items from other projects. Worked out while the app runs. */
  offers: Record<string, number> = {};
  /** Only the instruction selected for downstream writers, until this attempt starts. */
  readonly standing = new Set<string>();
  readonly forward = new Map<string, string>();
  /** Brainstorms that go on with the ideas that are there. */
  readonly enough = new Set<string>();
  /** What you asked to change, until the step starts. */
  readonly asks = new Map<string, string>();
  /** Those of them that were decided in a later document. */
  readonly later = new Map<string, string>();
  /** Strict targeted revision context (marked passage or slide region), until the step starts. */
  readonly targets = new Map<string, { spec: RevisionTarget; comment: string }>();
  /** Locked steps that may be done again, because the person changed what they were made from. Until they are approved, or the app closes. */
  private readonly reopened = new Set<string>();
  readonly folders = new VersionFolders();
  private saved?: string;

  private constructor(folder: string, project: Project) { this.directory = folder; this.project = project; }

  /** Keep the same live store, including its queue. Publish only after the project list is saved. */
  rename(name: string, remember: (folder: string) => void) {
    if (!name || name.length > 60 || name !== name.trim() || /^\./.test(name) || /[/\\:\p{Cc}]/u.test(name))
      throw new Plain('Use 1 to 60 characters without slashes, colons or a leading dot.');
    const original = this.folder, previous = this.project.name, target = join(dirname(original), name);
    this.assertCurrent();
    const move = (from: string, to: string) => {
      if (from === to) return;
      const source = lstatSync(from), other = lstatSync(to, { throwIfNoEntry: false });
      if (!source.isDirectory() || dirname(from) === from) throw new Plain('Trellis cannot rename this folder.');
      // A case-only rename can point to the same directory on macOS. Never replace even an empty directory or a dangling link.
      if (other && (other.dev !== source.dev || other.ino !== source.ino)) throw new Plain('That folder name is already taken. Choose another name.');
      renameSync(from, to);
      this.directory = to;
      this.folders.relocate(from, to);
    };
    move(original, target);
    this.project.name = name;
    const saved = this.saved;
    try {
      if (previous !== name) this.record();
      remember(target);
    } catch (error) {
      this.project.name = previous;
      move(target, original);
      if (saved !== this.saved) this.record();
      throw error;
    }
  }

  static has(folder: string) { return existsSync(join(folder, HIDDEN, 'project.json')); }

  static create(input: NewProject): Store {
    const question = input.question.trim(), folder = resolve(input.folder);
    if (!question) throw new Plain('Write what you want to find out or make.');
    if (!isAbsolute(input.folder)) throw new Plain('Choose a folder for the project.');
    if (Store.has(folder)) throw new Plain('This folder already holds a Trellis project. Open it instead.');
    const texts = input.files.map((from) => ({ name: basename(from), ...provided(from), from })); // read everything before writing anything
    mkdirSync(folder, { recursive: true });
    const store = new Store(folder, valid({ format: 1, id: randomUUID(), name: input.name, createdAt: new Date().toISOString(), steps: [], versions: {}, attempts: {}, events: [], removed: [], chat: [], coordinator: input.coordinator, grouped: true }));
    store.provide([{ name: 'Question.md', data: Buffer.from(`${question}\n`) }, ...texts]);
    store.save(); // last, so a half-made project is never opened
    return store;
  }

  /** Adds files the person chose. They join the work when a step is given them to open. */
  addFiles(files: string[]) {
    const start = this.project.steps.length;
    this.provide(files.map((from) => ({ name: basename(from), ...provided(from), from })));
    this.save();
    return this.project.steps.slice(start).map((s) => s.id);
  }

  /** One source of an approved list, or of a draft that waits for the person. */
  found(id: string, which: number | 'draft', key: string): Found {
    const f = this.step(id).finds && parse(which === 'draft' ? this.draft(id) : this.read(id, which)).list.find((x) => x.key === key);
    if (!f) throw new Plain('That source is not in the list.');
    return f;
  }
  private paperInput(f: Found) {
    return this.project.steps.find((s) => s.paper && (s.paperOf ? s.paperOf === paperId(f) : s.name === paperLabel(f) && this.project.papers?.some((p) => p.of === paperId(f) && p.file === s.file)));
  }

  private openList(id: string, version: number) {
    const step = this.step(id), v = this.current(id);
    if (!v || v.n !== version || !step.finds || this.state(id) !== 'accepted' || this.outside()[id]) throw new Plain('Open the current, unchanged source list before editing.');
    this.locked(step); return { step, v };
  }
  /** What the person does to a list themselves: in the draft that waits, or as a new version. */
  changeList(id: string, which: number | 'draft', change: (head: string[], list: Found[]) => { head: string[]; list: Found[] }, what: string) {
    if (which !== 'draft') { const { step, v } = this.openList(id, which), now = parse(this.read(id)), made = change(now.head, now.list); this.add(step, { data: Buffer.from(compose(made.head, made.list)) }, { by: 'you', from: v.from, feedback: v.feedback, results: [] }, what); return; }
    const s = this.step(id), a = this.project.attempts[id]; if (!s.finds || a?.state !== 'ready') throw new Plain('Open the current draft first.');
    const now = parse(this.draft(id)), made = change(now.head, now.list), text = compose(made.head, made.list);
    this.assertCurrent(); this.put(join(this.attemptDir(a), s.file), text); this.update(a, { sha: sha(text) }, ['you', what]);
  }

  correctSource(id: string, version: number | 'draft', key: string, details: { title: string; year: string; venue: string; authors: string; doi: string }) {
    const { head, list } = parse(version === 'draft' ? this.draft(id) : this.read(id, version)), item = list.find((f) => f.key === key);
    if (!item || !details.title.trim() || !/^(?:\d{4})?$/.test(details.year) || (details.doi && !/^10\.\d{4,9}\/\S+$/i.test(details.doi)) ||
      Object.values(details).some((s) => typeof s !== 'string' || /[\r\n]/.test(s) || s.length > 2000)) throw new Plain('Check the title, four-digit year and DOI.');
    const input = this.paperInput(item);
    const corrected: Found = { ...item, originalId: paperId(item), originalYear: item.originalYear || item.year,
      title: details.title.trim(), venue: details.venue.trim(), year: details.year, doi: details.doi.trim(),
      authors: details.authors.split(';').map((x) => x.trim()).filter(Boolean) };
    if (version === 'draft') {
      const prior = JSON.stringify({ title: item.title, authors: item.authors, year: item.year, venue: item.venue, doi: item.doi });
      this.changeList(id, version, () => ({
        head: [...head, 'Citation corrected for ' + key + '. Prior metadata ' + prior],
        list: list.map((f) => f === item ? corrected : f)
      }), 'You corrected the draft citation for ' + key);
      return;
    }
    const { step, v } = this.openList(id, version);
    const label = paperLabel(corrected);
    if (input && this.project.steps.some((x) => x !== input && x.name.toLowerCase() === label.toLowerCase())) throw new Plain('That input label is already in use.');
    const data = Buffer.from(compose([...head, 'You corrected the citation for ' + key + '. Original record in version ' + version + '.'], list.map((f) => f === item ? corrected : f)));
    if (input) { input.name = label; input.paperOf = paperId(item); }
    this.add(step, { data }, { by: 'you', from: v.from, feedback: v.feedback, results: [] }, 'You corrected the citation for ' + key);
  }

  /** Adding a file never grants implicit access to other steps. */
  addPaper(f: Found, { ext, data, file }: { ext: string; data: Buffer; file?: string }, readers: string[] = []) {
    const users = [...new Set(readers)].map((id) => this.step(id));
    if (users.some((s) => s.kind !== 'agent' || s.lock || this.state(s.id) !== 'waiting' || this.current(s.id))) throw new Plain('Choose only unstarted, unlocked steps.');
    let input = this.paperInput(f);
    if (!input) {
      const name = paperLabel(f) + '.' + ext;
      const supplied = take(name, data);
      this.provide([{ name: file ?? name, ...supplied, ...(file ? { from: join(this.folder, 'papers', file) } : {}) }], paperLabel(f));
      input = this.project.steps.at(-1)!;
      input.paperOf = paperId(f);
      if (!file) {
        const cautions = coverWarnings(f, supplied.text ?? data.toString('utf8', 0, 2000));
        this.project.papers = [...(this.project.papers ?? []).filter((x) => x.of !== paperId(f)), { of: paperId(f), file: input.file, cautions }];
      }
      this.save();
    }
    const paper = input.id;
    const changes: Change[] = users.filter((s) => !s.needs.includes(paper)).map((s) => ({ do: 'change', id: s.id, set: { needs: [...s.needs, paper] } }));
    if (changes.length) this.change(changes);
  }

  /** The copy that is kept of this paper, if it is still in the folder. */
  copyOf(f: Found): { file: string; ext: string; data: Buffer } | undefined {
    const file = this.project.papers?.find((x) => x.of === paperId(f))?.file, path = file && join(this.folder, 'papers', file); return path && existsSync(path) ? { file, ext: extname(file).slice(1), data: readFileSync(path) } : undefined;
  }
  keepCopy(f: Found, { ext, data }: { ext: string; data: Buffer }) {
    const file = this.freeName(`${paperLabel(f)}.${ext}`, undefined, { paper: true }, 'papers'); this.put(join(this.folder, 'papers', file), data);
    let cautions: string[] = [];
    try {
      const text = take(file, data).text ?? data.toString('utf8', 0, 2000);
      cautions = coverWarnings(f, text);
    } catch { cautions = ['The cover could not be checked. Verify publication details.']; }
    this.project.papers = [...(this.project.papers ?? []).filter((x) => x.of !== paperId(f)), { of: paperId(f), file, cautions }]; this.save();
  }

  private provide(items: (Provided & { name: string; from?: string })[], paper = '') {
    for (const { name, data, text, from } of items) {
      const file = this.freeName(name, from && resolve(from), paper ? { paper: true } : {}), all = [...this.project.steps, ...this.project.removed], base = paper || tidy(name); let label = paper || `${base}${file.slice(dash(base).length, file.length - fileExt(file).length).replace('-', ' ')}`;
      for (let count = 1; all.some((s) => s.name.toLowerCase() === label.toLowerCase()); count++) label = count === 1 ? file : `${file} (${count})`; // data.csv beside a step called Data
      const step: Step = { id: newId(label, [...all.map((s) => s.id), ...Object.keys(this.project.versions)]), name: label, file, kind: 'you', needs: [], ...(paper ? { paper: true } : {}) };
      this.project.steps.push(step);
      this.push(step, { data, text }, { by: 'you', from: {}, results: [] }, `You added ${step.name}`);
      this.put(this.at(step), data);
      this.folders.publish(this, step, this.current(step.id)!);
    }
  }

  /** An item that another project makes. Its text comes in when it is ready there. These steps then open it. */
  link(from: Store, id: string, users: string[] = []) {
    const x = from.step(id), all = [...this.project.steps, ...this.project.removed], there = all.find((s) => s.link?.project === from.project.id && s.link.step === id);
    const open = (to: string) => this.change(users.map((u) => ({ do: 'change', id: u, set: { needs: [...this.step(u).needs, to] } })));
    if (there && users.length && this.project.steps.includes(there)) return open(there.id);
    if (there) throw new Plain(this.project.steps.includes(there) ? `${there.name} is already here.` : `${there.name} was removed from this project. Put it back under Add a step.`);
    const coming = this.project.chat.flatMap((m) => (m.plan?.state === 'open' ? m.plan.changes.flatMap((c) => (c.do !== 'remove' && c.set.name) || []) : [])), taken = (n: string) => [...all.map((s) => s.name), ...coming].some((x) => x.toLowerCase() === n.toLowerCase()); // a proposed plan keeps its names, or it could no longer be approved
    let name = x.name; for (let i = 2; taken(name); i++) name = `${x.name} (${from.project.name.slice(0, 30).trim()}${i > 2 ? ` ${i - 1}` : ''})`;
    const now = [...this.project.steps], events = [...this.project.events];
    this.project.steps.push({ id: newId(name, [...all.map((s) => s.id), ...Object.keys(this.project.versions)]), name, file: this.freeName(`${name}${fileExt(x.file)}`), kind: 'you', needs: [], ...(x.finds ? { finds: true } : {}), ...(x.runs ? { runs: true } : {}), link: { project: from.project.id, folder: from.folder, name: from.project.name, step: id, by: x.link?.by ?? x.worker?.provider ?? 'you' } });
    this.log('you', `You brought in ${name} from ${from.project.name}`);
    try { if (users.length) open(this.project.steps.at(-1)!.id); else this.save(); } catch (e) { this.project.steps = now; this.project.events = events; throw e; } // all of it, or nothing
  }
  /** Copies the newest finished version from the other project. */
  bring(id: string, from: Store, arrived = false) {
    const s = this.step(id), l = s.link!, v = from.ready(l.step)!, x = from.step(l.step);
    if (this.outside()[id] === 'edited') throw new Plain(`${s.file} was edited outside Trellis. Choose which version to keep first.`);
    const data = readFileSync(from.versionPath(x, v.n)), pdf = v.pdf ? readFileSync(from.pdfPath(x, v.n)) : undefined, text = v.text ? from.read(l.step, v.n) : undefined;
    if (sha(data) !== v.sha || (pdf && sha(pdf) !== v.pdf) || (text !== undefined && sha(text) !== v.text)) throw new Plain(`The saved version of ${x.name} in ${l.name} was changed, so it was not copied.`);
    this.add(s, { data, text, pdf, files: from.made(l.step, v.n) }, { by: v.by, ...(v.model ? { model: v.model } : {}), from: {}, results: v.results, ...(v.skill ? { skill: v.skill } : {}), ...(v.override ? { override: v.override, ...(v.decided ? { decided: v.decided } : {}) } : {}), ...(v.remarks ? { remarks: v.remarks } : {}), ...(v.votes ? { votes: v.votes } : {}), ...(v.given ? { given: v.given } : {}), origin: v.n }, arrived ? `${s.name} came in from ${l.name}` : `You took the newer version of ${s.name} from ${l.name}`, arrived ? 'app' : 'you');
  }
  keepLinked(id: string, n: number) { const s = this.step(id); s.link!.seen = n; this.log('you', `You kept your version of ${s.name}`); this.save(); }

  /** Never the name of a file that is already in the folder, unless it is that very file. */
  private freeName(want: string, reuse?: string, of: Pick<Step, 'codes' | 'paper'> = {}, inside = ''): string {
    const ext = fileExt(want), base = dash(tidy(want)), there = (f: string, more: string[]) => more.some((x) => existsSync(x)) || (this.project.grouped && ['results', 'code', 'documents'].some((d) => existsSync(join(this.folder, d, f.slice(0, f.length - ext.length)))));
    const beside = (f: string) => (/\.(md|py)$/i.test(f) ? filesOf(f) : f.replace(/\.tex$/i, '.pdf')), used = new Set(['trellis.py', 'figures', ...[...this.project.steps, ...this.project.removed].flatMap((s) => (s.kind === 'agent' || s.link ? [s.file, beside(s.file)] : [s.file]))].map((f) => f.toLowerCase()));
    for (let i = 1; ; i++) { const f = `${base}${i > 1 ? `-${i}` : ''}${ext}`, path = inside ? join(this.folder, inside, f) : this.at({ ...of, file: f }); if ([f, ...(reuse ? [] : [beside(f)])].every((x) => !used.has(x.toLowerCase())) && (path === reuse || !existsSync(path)) && (reuse || !there(f, [join(dirname(path), beside(f))]))) return f; }
  }

  /** Where the file of an item lies. */
  at(s: Pick<Step, 'file' | 'codes' | 'paper'>) { return join(this.folder, this.project.grouped ? homeOf(s) : '', s.file); }
  /** Where a file that was made together with it lies: a figure, a program, or its results. */
  private besideAt(s: Step, name: string) {
    if (this.atTop(s)) return join(dirname(this.at(s)), name);
    return this.project.grouped ? join(this.folder, name.endsWith('.py') ? 'code' : s.runs ? 'results' : 'documents', dash(tidy(s.file)), dash(name)) : join(this.folder, filesOf(s.file), name);
  }
  /** How the report of an analysis names the folder of its figures. */
  figuresAt(s: Step) { return this.project.grouped ? `../results/${dash(tidy(s.file))}` : filesOf(s.file); }
  /** Every file of an item that people see in the folder. */
  private filesIn(s: Step): string[] { const names = [...new Set(this.versions(s.id).flatMap((v) => Object.keys(v.files ?? {})).flatMap((f) => [f, dash(f)]))]; return [this.at(s), ...(isTex(s.file) ? [this.at(s).replace(/tex$/i, 'pdf')] : []), ...names.map((n) => this.besideAt(s, n))]; }

  /** Puts the files of an older project into folders. They keep their names, because approved programs and documents use them. */
  group() {
    const p = this.project, all = [...p.steps, ...p.removed], out = this.outside(); if (p.grouped) return;
    if (Object.values(p.attempts).some((a) => ['working', 'checking'].includes(a.state))) throw new Plain('A step is running. Wait for it, or stop it first.');
    const edited = p.steps.find((s) => out[s.id] === 'edited'); if (edited) throw new Plain(`${edited.file} was edited outside Trellis. Choose which version to keep first.`);
    const from = all.map((s) => this.filesIn(s)); p.grouped = true; const moves = new Map(all.flatMap((s, i) => this.filesIn(s).map((to, k) => [from[i]![k]!, to] as const)).filter(([a, b]) => a !== b && existsSync(a)));
    const taken = [...moves.values()].find((to) => existsSync(to)); if (taken) { delete p.grouped; throw new Plain(`There is already a file ${taken.slice(this.folder.length + 1)} in the folder. Move it away first.`); }
    this.log('you', 'You put the files into folders'); this.record(); // first, so that a file that was not moved is only missing, and can be put back
    this.assertCurrent();
    for (const [a, b] of moves) { mkdirSync(dirname(b), { recursive: true }); renameSync(a, b); }
    for (const d of new Set([...moves.keys()].map(dirname))) if (d !== this.folder && !readdirSync(d).length) rmdirSync(d);
    this.publishVersions();
    this.onChange();
  }

  private publishVersions() {
    for (const s of this.project.steps) for (const v of this.versions(s.id)) this.folders.publish(this, s, v);
  }

  /** What lies in the folder although it is not part of the project. */
  others(): string[] {
    const groups: readonly string[] = this.project.grouped ? GROUPS : this.project.papers ? ['papers'] : [], short = (path: string) => { const at = path.toLowerCase().split('/'); return at.slice(0, groups.includes(at[0]!) ? 2 : 1).join('/'); };
    const own = new Set(['.trellis', '.ds_store', ...[...this.project.steps, ...this.project.removed].flatMap((s) => this.filesIn(s)).map((f) => f.slice(this.folder.length + 1)), ...(this.project.papers ?? []).map((x) => `papers/${x.file}`)].map(short));
    for (const root of this.folders.cleanRoots(this)) own.add(short(root));
    return readdirSync(this.folder, { withFileTypes: true }).flatMap((f) => (f.isDirectory() && groups.includes(f.name) ? readdirSync(join(this.folder, f.name)).filter((x) => x !== '.DS_Store').map((x) => `${f.name}/${x}`) : [f.name])).filter((f) => !own.has(short(f)));
  }

  static open(folder: string): Store {
    if (!existsSync(folder)) throw new Plain('The project folder is not where it was. It may have been moved or renamed.');
    if (!Store.has(folder)) throw new Plain('This folder does not hold a Trellis project.');
    let project: Project, record: string;
    try {
      record = readFileSync(join(folder, HIDDEN, 'project.json'), 'utf8');
      project = valid(JSON.parse(record));
    }
    catch { throw new Plain('The project record in this folder is damaged. Your files are still in the folder.'); }
    const store = new Store(folder, project);
    store.saved = sha(record); let broken = false;
    for (const s of [...project.steps, ...project.removed]) for (const v of project.versions[s.id] ?? []) {
      const path = store.versionPath(s, v.n);
      if (onDisk(path) !== v.sha || (v.text && onDisk(store.textPath(s, v.n)) !== v.text) || (v.pdf && onDisk(store.pdfPath(s, v.n)) !== v.pdf) || Object.entries(v.files ?? {}).some(([f, x]) => onDisk(join(store.filesPath(s, v.n), f)) !== x)) throw new Plain(`A saved version of ${s.name} is missing or was changed, so this project cannot be opened safely.`);
    }
    // work that was running when the app closed did not finish
    for (const a of Object.values(project.attempts)) if ((a.state === 'working' || a.state === 'checking') && (broken = true)) Object.assign(a, { state: 'stopped', endedAt: new Date().toISOString(), note: 'Trellis was closed before this finished.' });
    if (broken) store.save();
    store.publishVersions();
    return store;
  }

  step(id: string): Step { const s = this.project.steps.find((x) => x.id === id); if (!s) throw new Plain('That step is no longer in the project.'); return s; }
  versions(id: string): Version[] { return this.project.versions[id] ?? []; }
  current(id: string): Version | undefined { return this.versions(id).at(-1); }
  versionPath(s: Step, n: number) { return join(this.folder, HIDDEN, 'versions', s.id, `${n}${fileExt(s.file)}`); }
  /** What agents read. For a PDF or a large table, that is the text saved beside it. */
  textPath(s: Step, n: number, beside = !!this.versions(s.id)[n - 1]?.text) { return beside ? join(this.folder, HIDDEN, 'versions', s.id, `${n}.txt`) : this.versionPath(s, n); }
  pdfPath(s: Step, n: number) { return join(this.folder, HIDDEN, 'versions', s.id, `${n}.pdf`); }
  filesPath(s: Step, n: number) { return join(this.folder, HIDDEN, 'versions', s.id, `${n}.files`); }
  private draftFiles(a: Attempt) { return `${this.attemptDir(a)}.files`; }
  /** The programs, figures and results of an analysis, exactly as they were checked. */
  made(id: string, which: number | 'draft'): Files {
    const s = this.step(id), a = this.project.attempts[id], list = which === 'draft' ? a?.files : this.versions(id)[which - 1]?.files, dir = which === 'draft' ? a && this.draftFiles(a) : this.filesPath(s, which);
    return Object.fromEntries(Object.entries(list ?? {}).map(([name, x]) => { const data = readFileSync(join(dir!, name)); if (sha(data) !== x) throw new Plain(`${name} changed after it was checked. Run the step again.`); return [dash(name), data]; }));
  }
  keepFiles(a: Attempt, files: Files) { this.assertCurrent(); rmSync(this.draftFiles(a), { recursive: true, force: true }); for (const [name, data] of Object.entries(files)) this.put(join(this.draftFiles(a), name), data); a.files = prints(files); }
  draftPdf(a: Attempt) { return `${this.attemptDir(a)}.pdf`; } // beside the agent's folder, not in it
  attemptDir(a: Attempt) { return join(this.folder, HIDDEN, 'attempts', a.id); }
  /** Recheck the actual bytes before using a snapshot, even if it was intact at open. */
  inputData(id: string, n: number, asText = true): Buffer {
    const s = this.step(id), v = this.versions(id)[n - 1];
    if (!v) throw new Plain('That version does not exist.');
    const text = asText && !!v.text;
    const data = readFileSync(this.textPath(s, n, text));
    if (sha(data) !== (text ? v.text : v.sha)) throw new Plain(`${s.file} changed after it was checked. Run the step again.`);
    return data;
  }
  read(id: string, n = this.current(id)?.n): string { return this.inputData(id, n ?? 0).toString('utf8'); }
  /** The pages of a PDF the person provided, or that was made from a LaTeX document. */
  pages(id: string, which: number | 'draft'): Buffer | null {
    const s = this.step(id), a = this.project.attempts[id], v = this.versions(id)[Number(which) - 1];
    if (which === 'draft') { if (!a?.pdf) return null; const pdf = readFileSync(this.draftPdf(a)); if (sha(pdf) !== a.pdf) throw new Plain('The PDF changed after it was checked. Run the step again.'); return pdf; }
    if (v && isPicture(s.file)) return this.inputData(id, v.n, false);
    if (!v || (!isPdf(s.file) && !v.pdf)) return null;
    const pdf = readFileSync(this.pdfPath(s, which));
    if (sha(pdf) !== (v.pdf ?? v.sha)) throw new Plain('The PDF changed after it was checked. Run the step again.');
    return pdf;
  }
  private lookedAt(a: Attempt) { return `${this.attemptDir(a)}.found.json`; }
  keepLooked(a: Attempt, x: Looked | undefined) { const text = x && JSON.stringify(x); if (text) this.put(this.lookedAt(a), text); this.update(a, { looked: text && sha(text) }); }
  /** What the search brought before it was stopped. */
  looked(a: Attempt): Looked | undefined { if (!a.looked) return undefined; try { const text = readFileSync(this.lookedAt(a), 'utf8'); return sha(text) === a.looked ? JSON.parse(text) as Looked : undefined; } catch { return undefined; } }
  /** A search that ended while the agent was choosing goes on from its results, unless what to look for changed. */
  private searched(s: Step): boolean { const a = this.project.attempts[s.id]; return !!s.finds && !!a?.looked && ['stopped', 'failed'].includes(a.state) && a.rules === rulesOf(s) && JSON.stringify(a.from) === JSON.stringify(this.inputs(s)) && !!this.looked(a); }
  keepPdf(a: Attempt, pdf: Buffer) { this.put(this.draftPdf(a), pdf); a.pdf = sha(pdf); }
  private clear(a: Attempt) { rmSync(this.attemptDir(a), { recursive: true, force: true }); rmSync(this.draftPdf(a), { force: true }); rmSync(this.lookedAt(a), { force: true }); rmSync(this.draftFiles(a), { recursive: true, force: true }); }

  private tryPath(id: string, t: Try) { return join(this.folder, HIDDEN, 'tries', id, `${t.attempt}-${t.no}${fileExt(this.step(id).file)}`); }
  /** Keeps a try before something takes its place: its text, its checks, and what was said about it. */
  keepTry(a: Attempt, why: Try['why'], said = '') {
    if (a.recheck || (!a.sha && !a.results.length && why !== 'stopped' && why !== 'failed')) return;
    const s = this.step(a.step); let text: string | undefined; try { text = a.sha ? this.draft(a.step, a) : undefined; } catch { /* it was changed after the check, so it is not what was checked */ }
    const t: Try = { ...(a.items ? { items: a.items } : {}), ...(a.wishes ? { wishes: a.wishes } : {}), ...(a.carry ? { carry: a.carry } : {}), ...(a.panel?.length ? { panel: structuredClone(a.panel) } : {}), ...(a.replies?.length ? { replies: structuredClone(a.replies) } : {}), attempt: a.id, no: a.tryNo, at: new Date().toISOString(), model: a.worker.name, to: this.versions(s.id).length + 1, why, ...(said.trim() ? { said: said.trim().slice(0, 2000) } : {}), ...(text !== undefined ? { sha: sha(text) } : {}), from: structuredClone(a.from), ...(a.feedback ? { feedback: [...a.feedback] } : {}), ...(a.given ? { given: structuredClone(a.given) } : {}), results: structuredClone(a.results), ...(a.unsupported?.length ? { unsupported: a.unsupported } : {}) };
    if (text !== undefined) this.put(this.tryPath(s.id, t), text);
    ((this.project.tries ??= {})[s.id] ??= []).push(t);
  }
  /** The last finished draft of an attempt, or of the one it went on from. */
  lastTry(a: Attempt): Try | undefined { return this.project.tries?.[a.step]?.findLast((t) => t.sha && (t.attempt === a.id || t.attempt === a.after)); }
  /** Work that was stopped goes on from its last finished draft, unless what it was made from, its instructions or its author changed. */
  private keeps(s: Step): boolean {
    const a = this.project.attempts[s.id]; if (a?.state !== 'stopped' || a.recheck || s.finds || s.runs || s.picks || s.reviews || a.rules !== rulesOf(s)) return false;
    return JSON.stringify([a.from, a.worker]) === JSON.stringify([this.inputs(s), s.worker]) && !!(a.sha || this.lastTry(a));
  }
  /** An earlier try beside what took its place: the next try, the draft that waits now, or the approved version. */
  tried(id: string, which: number): { before: string; after: string | null; by: string } {
    const all = this.project.tries?.[id] ?? [], t = all[which]; if (!t?.sha) throw new Plain('This try left no text.');
    const of = (x: Try) => { const text = readFileSync(this.tryPath(id, x), 'utf8'); if (sha(text) !== x.sha) throw new Plain('This try was changed in the folder, so it is not shown.'); return text; };
    const next = all.slice(which + 1).find((x) => x.sha && x.to === t.to), a = this.project.attempts[id];
    return { before: of(t), ...(next ? { after: of(next), by: `try ${all.indexOf(next) + 1}` } : this.versions(id)[t.to - 1] ? { after: this.read(id, t.to), by: `version ${t.to}` } : a?.sha && a.state === 'ready' ? { after: this.draft(id), by: 'the draft that waits for you' } : { after: null, by: '' }) };
  }

  /** Only the checks changed since this was approved, or you edited it yourself, so the checks can be tried on it as it is. */
  private tryable(s: Step): boolean {
    const v = this.current(s.id); return !!v && s.kind === 'agent' && !!s.checker && !s.finds && !s.runs && !s.picks && (v.core === coreOf(s) ? v.rules !== rulesOf(s) || (v.by === 'you' && !v.results.length) : false) && s.needs.every((n) => this.current(n)?.n === usedOf(v, n) && this.state(n) === 'accepted');
  }
  /** The checks can also run again on an approved version that nothing has changed, for example with another checker. */
  private checkable(s: Step): boolean { return this.tryable(s) || (s.kind === 'agent' && !!s.checker && !s.finds && !s.runs && !s.picks && !s.reviews && this.settled(s.id) === 'accepted'); }
  /** Only its inputs have newer versions. An analysis is always done again, because its numbers come from them. */
  private fitting(s: Step): boolean {
    const v = this.current(s.id); return !!v && s.kind === 'agent' && !s.runs && !this.project.attempts[s.id] && !this.queue.has(s.id) && this.asTold(s, v) && this.settled(s.id) === 'out-of-date' && s.needs.every((n) => v.from[n] && this.state(n) === 'accepted');
  }
  /** What it was made from stays on record. */
  stillFits(id: string) {
    const s = this.step(id), v = this.current(id); if (!v || !this.fitting(s)) throw new Plain(`${s.name} cannot be kept as it is. Run the step again.`);
    v.fits = { ...v.fits, ...Object.fromEntries(s.needs.map((n) => [n, this.current(n)!.n])) };
    this.log('you', `You kept ${s.name} as it is, although something it was made from changed`); this.save();
  }
  /** Something the person was asked for. The item takes the name of its kind of file. */
  give(id: string, made: { file: string; data: Buffer; text?: string }, by?: Decider) {
    const s = this.step(id); if (s.kind !== 'you' || !s.goal || this.current(id)) throw new Plain('Nothing is needed here now.');
    s.file = ''; s.file = this.freeName(`${s.name}${fileExt(made.file).toLowerCase()}`); // its own old name does not count
    this.add(s, made, { by: by?.provider ?? 'you', ...(by ? { model: by.name, decided: by } : {}), from: Object.fromEntries(s.needs.filter((n) => this.current(n)).map((n) => [n, this.current(n)!.n])), results: [] }, by ? `${by.name} assumed ${s.name}` : `You provided ${s.name}`);
  }
  private locked(s: Step) { if (s.lock && this.current(s.id) && !(this.reopened.has(s.id) && this.settled(s.id) !== 'accepted')) throw new Plain(`${s.name} is locked, because you approved it as final. Unlock it on its page first.`); }
  /** The person does again what was made from this item, so what is locked among it opens. It is locked again once its new version is approved. */
  reopen(id: string) {
    for (const s of stale(this.project, id)) if (s.lock && this.current(s.id) && !this.reopened.has(s.id)) { this.reopened.add(s.id); this.log('you', `You unlocked ${s.name}, because ${this.step(id).name} changed`); }
    this.save();
  }
  unlock(id: string, why: string) {
    const s = this.step(id); if (!s.lock) return; if (!why.trim()) throw new Plain('Say why it has to change. The reason is kept.');
    delete s.lock; this.log('you', `You unlocked ${s.name}: ${why.trim().slice(0, 300)}`); this.save();
  }

  /** Files changed in the folder by another program. Nothing is replaced until the person decides. */
  outside(): Record<string, Outside> {
    const found: Record<string, Outside> = {};
    for (const s of this.project.steps) {
      const v = this.current(s.id), path = this.at(s);
      if (!v) continue;
      const now = onDisk(path);
      if (now === v.sha) continue;
      if (!now) { found[s.id] = 'missing'; continue; }
      // an older version of our own means the app stopped between saving and copying
      if (this.versions(s.id).some((o) => o.sha === now)) this.put(path, readFileSync(this.versionPath(s, v.n)));
      else found[s.id] = 'edited';
    }
    return found;
  }

  state(id: string): StepState {
    const a = this.project.attempts[id];
    // A stopped rerun may still have a resumable draft. Keep it separate from
    // the approved result, and recheck the latter against the live plan.
    if (a?.state === 'stopped' && this.current(id) && this.settled(id) === 'accepted') return 'accepted';
    return a ? (a.state === 'ready' ? 'needs-you' : a.state) : this.settled(id);
  }
  /** The approved version, if it still matches what it was made from. A new draft on top of it does not matter. */
  ready(id: string): Version | undefined { return this.project.steps.some((s) => s.id === id) && this.settled(id) === 'accepted' ? this.current(id) : undefined; }
  /** The approved graph remains valid during a rerun. Queue scheduling still
   * waits for the parent's new decision via state(), never this snapshot. */
  private settled(id: string): StepState {
    const s = this.step(id), v = this.current(id);
    if (!v && this.apart(s)) return this.job(id) && this.job(id)!.state !== 'ended' ? 'away' : 'your-turn';
    if (!v) return s.kind === 'you' && s.goal && s.needs.every((n) => this.state(n) === 'accepted') ? 'your-turn' : 'waiting';
    if (s.kind === 'you') return 'accepted';
    return this.asTold(s, v) && s.needs.every((n) => this.current(n)?.n === usedOf(v, n) && this.settled(n) === 'accepted') ? 'accepted' : 'out-of-date';
  }
  /** Its instructions are still the ones it was made with. */
  private asTold(s: Step, v: Version): boolean {
    // A new panel pin selects the next review. Check the approved graph
    // against its original pins, unless one was removed or another rule changed.
    const pins = Object.fromEntries((v.feedback ?? []).map((source) => [source, v.from[source]!]));
    return v.rules === rulesOf(s) || (!!s.reviews && Object.keys(pinned(s)).length > 0 &&
      Object.keys(pins).every((source) => s.feedback?.[source]) && v.rules === rulesOf({ ...s, feedback: pins }));
  }

  job(id: string): Job | undefined { return this.project.jobs?.[id]; }
  keepJob(id: string, job: Job, what?: string) { (this.project.jobs ??= {})[id] = job; if (what) this.log('you', what); this.save(); }

  /** The step whose approved program this one runs. */
  codeOf(s: Step): Step | undefined { return s.runs ? this.project.steps.find((x) => x.codes && s.needs.includes(x.id)) : undefined; }
  private readonly kinds = new Map<string, boolean>();
  /** Its approved program is made for the person's own hardware, so Trellis cannot run it. */
  apart(s: Step): boolean {
    const c = this.codeOf(s), v = c && this.ready(c.id); if (!v || !s.needs.every((n) => this.state(n) === 'accepted')) return false;
    if (!this.kinds.has(v.sha)) this.kinds.set(v.sha, readCode(this.read(c.id)).apart);
    return this.kinds.get(v.sha)!;
  }

  private readonly flagCache = new Map<string, FlagCounts>();
  /** Never cache a failed scan or present it as a clean review. */
  private scan(id: string, which: number | 'draft', key: string): FlagCounts {
    const cached = this.flagCache.get(key);
    if (cached) return cached;
    try {
      const counts = flagCounts(evidence(this, id, which));
      if (this.flagCache.size >= 256) this.flagCache.clear();
      this.flagCache.set(key, counts);
      return counts;
    } catch { return { unavailable: true, sentences: 0, numbers: 0, quotes: 0, total: 0 }; }
  }

  private flagsFor(s: Step): FlagCounts | undefined {
    const v = this.current(s.id); if (!v || s.kind !== 'agent' || s.finds || s.codes) return undefined;
    const key = JSON.stringify([s.id, v.n, v.sha, v.rules, v.from, v.unsupported, v.results]);
    const counts = this.scan(s.id, v.n, key);
    return counts.total || counts.unavailable ? counts : undefined;
  }

  draftFlags(a: Attempt) {
    return this.scan(a.step, 'draft', JSON.stringify([a.step, a.id, a.sha, a.unsupported, a.from, a.results]));
  }

  private readiness?: { budgets: Record<string, ReturnType<typeof budgetReport>>; key: string; notes: Record<string, string[]>; submission?: ProjectView['submission'] };
  /** What to look at in each step. A method that changed after it was approved is for the person to see. */
  private reviewNotes(): Record<string, string[]> {
    const notes = { ...this.readinessNotes() };
    for (const a of Object.values(this.project.attempts)) if (a.state === 'ready' && a.reprogrammed) notes[a.step] = [REPROGRAMMED, ...(notes[a.step] ?? [])];
    return notes;
  }
  private readinessNotes() {
    const p = this.project;
    const steps = p.steps.filter((s) => s.kind === 'agent');
    if (!steps.some((s) => ['budget justification', 'submission checklist'].includes(grantRole(s.name)))) {
      this.readiness = undefined;
      return {};
    }
    const items = steps.map((s) => {
      const a = p.attempts[s.id], current = this.current(s.id);
      const draft = a?.state === 'ready' && a.sha ? a : undefined;
      return { s, current, draft, from: (draft ?? current)?.from ?? {} };
    });
    const key = JSON.stringify([p.steps.map((s) => [s.id, s.name, s.file]),
      items.map(({ current, draft, from }) => [current?.n, current?.sha, draft?.sha, (draft ?? current)?.carry, from])]);
    if (this.readiness?.key === key) return this.readiness.notes;
    const notes: Record<string, string[]> = {}, budgets: Record<string, ReturnType<typeof budgetReport>> = {};
    let submission: ProjectView['submission'];
    const cache = new Map<string, string>();
    const read = (id: string, version: number) => {
      const key = id + ':' + version;
      if (!cache.has(key)) cache.set(key, this.read(id, version));
      return cache.get(key)!;
    };
    for (const { s, current, draft, from } of items) {
      if (!current && !draft) continue;
      const role = grantRole(s.name);
      if (!s.finds && !['proposal', 'summary', 'draft', 'budget justification', 'submission checklist'].includes(role)) continue;
      let text: string;
      try {
        if (current && role === 'submission checklist') submission = submissionReview(s.id, current.n, read(s.id, current.n));
        text = draft ? this.draft(s.id) : read(s.id, current!.n);
      } catch { continue; } // Missing files are reported separately.
      // A newer peer draft must not change the assessment of a saved result.
      const peers = new Map<string, string>();
      const inputs: Parameters<typeof budgetReport>[1] = [];
      for (const [id, version] of Object.entries(from)) {
        const source = p.steps.find((x) => x.id === id);
        if (!source || !version) continue;
        try {
          if (source.kind === 'agent' || id === 'question') {
            peers.set(id === 'question' ? 'question' : grantRole(source.name), read(id, version));
          } else if (role === 'budget justification' && !this.versions(id)[version - 1]?.decided) {
            inputs.push({ id, version, file: basename(source.file), text: read(id, version) });
          } else if (/NSF/i.test(source.file)) peers.set(id, read(id, version));
        } catch { /* An unavailable input provides no evidence. */ }
      }
      if (role === 'budget justification') budgets[s.id] = budgetReport(text, inputs);
      const nsf = [text, ...peers.values()].some((body) => /\bNSF\b|National Science Foundation/i.test(body));
      const list = grantNotes(s, text, peers, nsf, budgets[s.id], (draft ?? current)?.carry);
      if (list.length) notes[s.id] = list;
    }
    this.readiness = { key, notes, budgets, submission };
    return notes;
  }

  private readonly sizes = new Map<string, number>();
  /** Cache by the immutable extracted text, including earlier versions pinned as feedback. */
  private inputSizes(steps: Step[]) {
    const result: Record<string, number> = {};
    const measure = (id: string, v?: Version) => {
      if (!v) return;
      const key = textKey(v);
      if (!this.sizes.has(key)) {
        try { this.sizes.set(key, this.read(id, v.n).length); }
        catch { return; } // missing files are reported separately, never as zero
      }
      result[key] = this.sizes.get(key)!;
    };
    for (const s of steps) {
      measure(s.id, this.current(s.id));
      for (const [id, n] of Object.entries(pinned(s))) measure(id, this.versions(id)[n - 1]);
      if (s.codes) for (const [id, n] of Object.entries(this.current(s.id)?.from ?? {})) measure(id, this.versions(id)[n - 1]);
    }
    return result;
  }

  view(): ProjectView {
    const project = structuredClone(this.project); if (project.papers) project.papers = project.papers.filter((x) => existsSync(join(this.folder, 'papers', x.file)));
    const flags = Object.fromEntries(this.project.steps.flatMap((s) => { const f = this.flagsFor(s); return f ? [[s.id, f]] : []; }));
    const draftFlags: Record<string, FlagCounts> = {};
    for (const a of Object.values(project.attempts)) {
      if (a.state !== 'ready' || !a.sha) continue;
      const counts = this.draftFlags(a);
      if (counts.total || counts.unavailable) draftFlags[a.step] = counts;
    }
    const reusable: Record<string, string[]> = {};
    for (const s of project.steps) if ((s.ideas || s.reviews) && project.attempts[s.id]) {
      reusable[s.id] = this.reusable(s).map((c) => c.provider + '/' + c.model);
    }
    const reviewNotes = this.reviewNotes(), limits = Object.fromEntries(this.project.steps.flatMap((s) => { const l = this.limitsFor(s); return l ? [[s.id, `${l.file.replace(/\.md$/, '')}: ${l.parts.map(([title, n]) => `${title} ${n}`).join(' · ')}`]] : []; }));
    const folderEdits = this.folders.changes(this);
    return { inputSizes: this.inputSizes(project.steps), ...(Object.keys(limits).length ? { limits } : {}), ...(Object.keys(folderEdits).length ? { folderEdits } : {}), ...(this.readiness?.submission ? { submission: this.readiness.submission } : {}), ...(this.readiness ? { budgets: this.readiness.budgets } : {}), reusable, ...(Object.keys(reviewNotes).length ? { reviewNotes } : {}), ...(Object.keys(draftFlags).length ? { draftFlags } : {}), folder: this.folder, project, states: Object.fromEntries(this.project.steps.map((s) => [s.id, this.state(s.id)])), outside: this.outside(), tryable: this.project.steps.filter((s) => this.tryable(s)).map((s) => s.id), fitting: this.project.steps.filter((s) => this.fitting(s)).map((s) => s.id), kept: this.project.steps.filter((s) => this.keeps(s) || this.searched(s)).map((s) => s.id), apart: this.project.steps.filter((s) => this.apart(s)).map((s) => s.id), queued: [...this.queue], flying: this.flying, deciding: this.deciding, thinking: this.thinking, offers: { ...this.offers }, ...(Object.keys(flags).length ? { flags } : {}) };
  }

  log(who: Event['who'], what: string, call?: Event['call']) { this.project.events.push({ at: new Date().toISOString(), who, what, ...(call ? { call } : {}) }); }
  /** Refuse stale writes after a move, sync conflict, or another app's save. */
  private assertCurrent() {
    const stored = onDisk(join(this.folder, HIDDEN, 'project.json'));
    if (this.saved && !stored) throw new Plain('The project folder is not where it was. It may have been moved or renamed.');
    if (this.saved !== stored) throw new Plain('The project record changed on disk. Restart Trellis before making more changes.');
  }
  private put(path: string, data: string | Buffer) {
    this.assertCurrent();
    write(path, data);
  }
  save() { this.record(); this.onChange(); }
  private record() {
    const record = JSON.stringify(this.project, null, 2);
    this.put(join(this.folder, HIDDEN, 'project.json'), record);
    this.saved = sha(record);
  }

  private push(s: Step, { data, text, pdf, files }: Made, v: Omit<Version, 'n' | 'sha' | 'text' | 'pdf' | 'files' | 'at' | 'rules'> & { rules?: string }, what: string, who: Event['who'] = v.auto ? 'app' : v.decided?.provider ?? 'you') { // only a person's decision leads here, or a rule they set
    const n = this.versions(s.id).length + 1;
    this.put(this.versionPath(s, n), data); if (text !== undefined) this.put(this.textPath(s, n, true), text); if (pdf) this.put(this.pdfPath(s, n), pdf); for (const [name, x] of Object.entries(files ?? {})) this.put(join(this.filesPath(s, n), name), x);
    (this.project.versions[s.id] ??= []).push({ rules: rulesOf(s), core: coreOf(s), ...v, n, sha: sha(data), ...(text !== undefined ? { text: sha(text) } : {}), ...(pdf ? { pdf: sha(pdf) } : {}), ...(files && Object.keys(files).length ? { files: prints(files) } : {}), at: new Date().toISOString() });
    this.log(who, what);
  }

  /** Saves a version, then the record, then the file people see. Stopping between any two loses nothing. */
  private add(s: Step, file: Made, v: Parameters<Store['push']>[2], what: string, who?: Event['who'], aligned = false) {
    const path = this.at(s), there = this.current(s.id) ? undefined : onDisk(path); // someone put a file there before the first version
    if (there && there !== sha(file.data)) this.log('app', `Your ${s.file} was kept as ${this.setAside(path)}`);
    // Refresh a dependent brainstorm only after a real revision is saved.
    // Keep approved choices until their replacements are explicitly accepted.
    const previous = this.current(s.id);
    if (previous && grantRole(s.name) === 'requirements' && !aligned && !s.link) {
      const content = (text: string) => text.replace(/^#{1,6}\s+/gm, '').replace(/\*\*|\s+/g, (x) => x === '**' ? '' : ' ').trim();
      if (content(this.read(s.id)) !== content(file.text ?? file.data.toString('utf8'))) {
        const outside = this.outside();
        for (const next of this.project.steps) {
          if (!next.ideas || !next.needs.includes(s.id) || next.lock || outside[next.id] ||
              this.queue.has(next.id) || this.deciding?.step === next.id ||
              ['failed', 'stopped'].includes(this.project.attempts[next.id]?.state ?? '')) continue;
          this.queue.add(next.id);
          this.log('app', next.name + ' queued because ' + s.name + ' changed.');
        }
      }
    }
    this.push(s, file, v, what, who);
    this.record();
    try {
      this.put(this.at(s), file.data);
      if (file.pdf) this.putPdf(s, file.pdf);
      if (file.files) this.putFiles(s, file.files);
      this.folders.publish(this, s, this.current(s.id)!);
    } finally { this.onChange(); } // only now, or the file would seem to be missing for a moment
  }

  /** Moves away a file that the person made or changed, and says what it is called now. */
  private setAside(path: string) { this.assertCurrent(); const ext = fileExt(path), base = path.slice(0, path.length - ext.length); let i = 1, to; do to = `${base}-your-copy${i > 1 ? `-${i}` : ''}${ext}`; while (existsSync(to) && ++i); renameSync(path, to); return basename(to); }

  /** What a program or a LaTeX document needs to work by itself lies where the file looks for it. A copy from another project keeps its files apart, because their names could be taken here. */
  private atTop(s: Step) { return !s.link && (!!s.codes || isTex(s.file)); }
  /** The files of an analysis, beside its report, or what a program or a LaTeX document needs, beside it. Those from an earlier version go, because they are saved with it. One the person changed is moved aside. */
  private putFiles(s: Step, files: Files) {
    this.assertCurrent();
    const top = this.atTop(s), known = new Set(Object.values(this.project.versions).flat().flatMap((v) => Object.values(v.files ?? {})));
    const shared = new Set(top ? [...this.project.steps, ...this.project.removed].flatMap((x) => (x !== s && this.atTop(x) && dirname(this.at(x)) === dirname(this.at(s)) ? Object.keys(this.current(x.id)?.files ?? {}) : [])) : []); // another document shows the same figure
    for (const name of new Set([...this.versions(s.id).flatMap((v) => Object.keys(v.files ?? {})).flatMap((f) => [f, dash(f)]), ...Object.keys(files)])) {
      const path = this.besideAt(s, name), there = onDisk(path);
      if (there && !known.has(there)) { this.log('app', `Your changed ${name} was kept as ${this.setAside(path)}`); this.save(); }
      else if (there && !files[name] && !shared.has(name)) rmSync(path);
      if (files[name]) this.put(path, files[name]);
    }
  }

  /** The PDF people see, beside its LaTeX file. One the person wrote on is moved aside, never replaced. */
  private putPdf(s: Step, pdf: Buffer) {
    const path = this.at(s).replace(/tex$/i, 'pdf'), there = onDisk(path);
    if (there && !this.versions(s.id).some((v) => v.pdf === there)) { this.log('app', `Your changed ${basename(path)} was kept as ${this.setAside(path)}`); this.save(); }
    this.put(path, pdf);
  }

  private skillPath(sha: string) { return join(this.folder, HIDDEN, 'skills', `${sha}.json`); }
  /** The exact skill a step uses, from the project's own copy. */
  skill(sha: string): Skill { if (!/^[0-9a-f]{64}$/.test(sha) || !existsSync(this.skillPath(sha))) throw new Plain('The project has no copy of this skill. Choose the skill again.'); return parseSkill(readFileSync(this.skillPath(sha), 'utf8'), sha); }

  /** Changes the plan. Everything is checked first, and then it all happens at once. */
  change(changes: Change[], by?: Decider, places?: Places | null) {
    const p = this.project, before = p.steps, used = [...p.removed.map((s) => s.id), ...Object.keys(p.versions)], after = apply(before, changes, used);
    checkFeedback(after, p.versions);
    // Reject an oversized connection before invalidating a review or changing project state.
    const sizes = this.inputSizes(after);
    for (const s of after) {
      const old = before.find((x) => x.id === s.id);
      if (s.kind !== 'agent' || (old && rulesText(old) === rulesText(s))) continue;
      const { problem } = inputSize(s, { steps: after, versions: p.versions }, sizes);
      if (problem) throw new Plain(problem);
    }
    // what comes in from another project, or goes again, stands beside a proposed plan and does not end it
    const linked = (id: string) => !!before.find((s) => s.id === id)?.link, aside = changes.every((c) => (c.do === 'remove' ? linked(c.id) : c.do === 'change' && !!c.set.needs && Object.keys(c.set).length === 1 && c.set.needs.concat(before.find((s) => s.id === c.id)?.needs ?? []).every((n, _, all) => linked(n) || all.indexOf(n) !== all.lastIndexOf(n))));
    const running = (id: string) => ['working', 'checking'].includes(p.attempts[id]?.state ?? '');
    for (const s of before) if (running(s.id) && JSON.stringify(after.find((x) => x.id === s.id)) !== JSON.stringify(s)) throw new Plain(`${s.name} is running. Stop it before changing it.`);
    for (const s of before) { const x = after.find((y) => y.id === s.id); if (!x || rulesText(x) !== rulesText(s) || !!x.lock !== !!s.lock) this.locked(s); }
    const fresh = after.flatMap((s) => { if (!s.skill || existsSync(this.skillPath(s.skill.sha))) return []; const k = library().find((x) => x.id === s.skill!.id && x.sha === s.skill!.sha); if (!k) throw new Plain(`The skill ${s.skill.name} has changed or is gone. Choose it again, or ask the coordinator for a new plan.`); return [k]; });
    for (const k of fresh) this.put(this.skillPath(k.sha), JSON.stringify(k));
    p.steps = before.filter((s) => after.some((x) => x.id === s.id)); p.removed.push(...before.filter((s) => !after.some((x) => x.id === s.id)));
    for (const s of p.removed) { this.unqueue(s.id); if (before.includes(s)) { delete p.attempts[s.id]; this.log(by?.provider ?? 'you', `${by?.name ?? 'You'} removed ${s.name}`); } }
    for (const s of after) {
      const old = before.find((x) => x.id === s.id), a = p.attempts[s.id];
      if (!old) { s.file = this.freeName(`${s.name}${fileExt(s.file)}`, undefined, s); p.steps.push(s); this.log(by?.provider ?? 'you', `${by?.name ?? 'You'} added ${s.name}`); }
      else if (JSON.stringify(old) !== JSON.stringify(s)) {
        if (s.kind === 'you' && !this.current(s.id)) { s.file = ''; s.file = this.freeName(`${s.name}.md`); }
        this.log(by?.provider ?? 'you', `${by?.name ?? 'You'} changed ${s.name}`);
        if (old.goal !== s.goal) delete s.given;
        if (a?.state === 'failed' && /too large to check together/.test(a.note) && rulesText(old) !== rulesText(s))
          Object.assign(a, { state: 'stopped', note: 'Inputs changed. Run again to check the new selection.' });
        if (rulesText(old) !== rulesText(s) && a?.state === 'ready') Object.assign(a, { state: 'stopped', note: 'The instructions changed after this draft was made.' });
      }
    }
    p.steps = after;
    if (places) p.places = layoutFor(places, after, idsOf(before, changes), idsOf(before, changes, used));
    else if (places === null) delete p.places;
    for (const m of p.chat) if (m.plan?.state === 'open' && !(aside && this.fits(m.plan.changes))) { m.plan.state = 'old'; delete m.plan.places; } // it was made for the plan as it was
    this.save();
  }

  /** Your own changes. The instructions as they were stay beside yours, so that you can go back to them. */
  edit(changes: Change[]) {
    const was = new Map(this.project.steps.map((s) => [s.id, s.given ?? s.goal])); this.change(changes); let kept = false;
    for (const s of this.project.steps) { const first = was.get(s.id); if (first && s.goal && first !== s.goal) { s.given = first; kept = true; } }
    if (kept) this.save();
  }

  private fits(plan: Change[]) { try { apply(this.project.steps, plan, [...this.project.removed.map((s) => s.id), ...Object.keys(this.project.versions)]); return true; } catch { return false; } }

  /** Puts a removed step back, with its versions. The steps that used it are left as they are. */
  returnStep(id: string) {
    const p = this.project, s = p.removed.find((x) => x.id === id);
    if (!s) throw new Plain('That step was not removed.');
    const needs = s.needs.filter((n) => p.steps.some((x) => x.id === n));
    if (s.kind === 'agent' && !needs.length) throw new Plain(`Nothing that ${s.name} used is left in the project.`);
    if (p.steps.some((x) => x.name.toLowerCase() === s.name.toLowerCase())) throw new Plain(`There is already an item called ${s.name}. Rename it first.`);
    const restored = { ...s, needs };
    if (s.feedback) restored.feedback = Object.fromEntries(Object.entries(s.feedback).filter(([id]) => p.steps.some((x) => x.id === id)));
    checkFeedback([...p.steps, restored], p.versions);
    p.removed = p.removed.filter((x) => x !== s); p.steps.push(restored);
    this.log('you', `You put ${s.name} back`);
    this.save();
  }

  tell(m: Omit<Message, 'id' | 'at'>): Message {
    if (m.plan) for (const o of this.project.chat) if (o.plan?.state === 'open') { o.plan.state = 'old'; delete o.plan.places; }
    const full = { id: randomUUID(), at: new Date().toISOString(), ...m };
    this.project.chat.push(full); this.save();
    return full;
  }

  /** Only a person's click calls this, or the model they let decide in their place. */
  decide(message: string, yes: boolean, by?: Decider) {
    const plan = this.project.chat.find((m) => m.id === message)?.plan;
    if (plan?.state !== 'open') throw new Plain('The plan has changed since this was proposed. Ask the coordinator again.');
    if (yes) this.change(plan.changes, by, plan.places);
    delete plan.places;
    plan.state = yes ? 'approved' : 'declined'; if (by) plan.by = by.name;
    if (!yes) this.log('you', 'You turned down the proposed plan');
    this.save();
  }

  /** Changes a proposal before it is decided. The plan of the project stays as it is. */
  amend(message: string, edits: Change[]) {
    const plan = this.project.chat.find((m) => m.id === message)?.plan;
    if (plan?.state !== 'open') throw new Plain('The plan has changed since this was proposed. Ask the coordinator again.');
    const next = amend(this.project.steps, plan.changes, edits);
    checkFeedback(apply(this.project.steps, next, [...this.project.removed.map((s) => s.id), ...Object.keys(this.project.versions)]), this.project.versions);
    if (plan.places) {
      const steps = this.project.steps;
      plan.places = layoutFor(plan.places, steps, idsOf(steps, plan.changes), idsOf(steps, next));
    }
    plan.changes = next; this.save();
  }

  /** Lets these models decide, or takes the decisions back. What was decided stays. */
  /** Who decides: these models, you at the key decisions, or you at every step. */
  setPilot(by: Choice[] | 'keys' | null) {
    delete this.project.keys; delete this.project.pilot;
    if (by === 'keys') this.project.keys = true; else if (by) this.project.pilot = { by, since: new Date().toISOString() };
    if (!this.project.pilot) this.flying = false;
    this.log('you', by === 'keys' ? 'You are asked at key decisions' : by ? 'You let an AI make every decision' : 'You make the decisions again'); this.save();
  }
  /** Only the picture changes: no step is out of date because of it. */
  arrange(places: Places | null, message?: string) {
    if (places && !safePlaces(places)) throw new Error('places');
    const { steps, chat } = this.project;
    if (message !== undefined) {
      const plan = chat.find((m) => m.id === message)?.plan;
      if (plan?.state !== 'open') throw new Plain('The plan has changed since this was proposed. Ask the coordinator again.');
      plan.places = places && layoutFor(places, steps, undefined, idsOf(steps, plan.changes));
    } else if (places) this.project.places = layoutFor(places, steps);
    else delete this.project.places;
    this.save();
  }
  setCoordinator(c: Choice) { this.project.coordinator = c; this.save(); }

  /** Only live inputs gate scheduling. Feedback always reads its immutable snapshot. */
  inputs(s: Step): Record<string, number> {
    return { ...Object.fromEntries(s.needs.map((n) => [n, this.current(n)?.n ?? 0])), ...pinned(s) };
  }

  /** Stage the review pin without changing the approved graph until acceptance. */
  private reviewing(s: Step, subject?: string, n?: number): Step {
    if (!subject) return s;
    if (!s.reviews || !n || !this.project.versions[subject]?.[n - 1] || !builtOn(this.project.steps, s.id).has(subject)) throw new Plain('Choose a saved document downstream of the panel.');
    const step = { ...s, feedback: { ...s.feedback, [subject]: n } };
    checkFeedback(this.project.steps.map((x) => x.id === s.id ? step : x), this.project.versions);
    return step;
  }

  private provenance(s: Step) {
    const feedback = Object.keys(pinned(s));
    return { from: this.inputs(s), ...(feedback.length ? { feedback } : {}) };
  }

  /** Rechecking the same text cannot change the inputs it was written from. */
  private verifyInputs(s: Step, draft: Attempt | Try) {
    if ('subject' in draft && draft.subject) s = this.reviewing(s, draft.subject, draft.from[draft.subject]);
    const { from, feedback = [] } = this.provenance(s);
    // Earlier attempts stored the pins only in the rules digest.
    const pins = draft.feedback ?? ('rules' in draft && draft.rules === rulesOf(s) ? feedback : []);
    if (Object.keys(draft.from ?? {}).length !== Object.keys(from).length ||
      Object.entries(from).some(([id, n]) => !n || draft.from?.[id] !== n) ||
      pins.length !== feedback.length || feedback.some((id) => !pins.includes(id)) ||
      s.needs.some((id) => !this.ready(id))) {
      throw new Plain('Something it was made from has changed since. Run the step again.');
    }
  }

  /** Verify and stage inputs before changing any wishes or archiving a draft. */
  private stageInputs(a: Attempt) {
    try {
      for (const [id, n] of Object.entries(a.from)) {
        this.put(join(this.attemptDir(a), textName(this.step(id).file)), this.inputData(id, n));
      }
    } catch (error) { this.clear(a); throw error; }
  }

  /** Reuse only on the same instructions, input versions and model settings.
   * A change to a different participant does not invalidate independent answers. */
  reusable(s: Step, retry?: number | 'all') {
    const a = this.project.attempts[s.id];
    if (!a || (!s.ideas && !s.reviews) || this.asks.has(s.id) || a.rules !== rulesOf(s) ||
        (a.state === 'ready' && retry === undefined && (!s.reviews || (a.panel?.length === modelsOf(s).length && !a.panel.some((r) => r.issue)))) ||
        JSON.stringify(a.once ? a.wishes?.slice(0, -1) : a.wishes ?? []) !== JSON.stringify(this.project.wishes?.[s.id] ?? [])) return [];
    try { this.verifyInputs(s, a); } catch { return []; }
    const saved = s.ideas ? a.replies : a.panel;
    return modelsOf(s).filter((c) => saved?.some((r, i) => (retry === undefined ? !('issue' in r && r.issue) : retry !== i) && sameModel(c, r.assigned ?? r.choice) && c.effort === (r.assigned ?? r.choice).effort));
  }

  /** Starts an attempt in its own working folder, holding copies of only what the step may open. */
  begin(id: string, recheck = false, subject?: string, retry?: number): Attempt {
    const s = this.step(id), out = this.outside(); this.locked(s);
    if (recheck && !this.checkable(s)) throw new Plain(`The checks of ${s.name} cannot be tried on this version. Do the step again.`);
    if (s.kind !== 'agent' || !s.worker) throw new Plain('No agent works on this item.');
    if (['working', 'checking'].includes(this.project.attempts[id]?.state ?? '')) throw new Plain(`${s.name} is already running.`);
    for (const n of s.needs) {
      if (this.state(n) !== 'accepted') throw new Plain(`${this.step(n).name} is not ready yet.`);
      if (out[n]) throw new Plain(`${this.step(n).name} was ${out[n]} outside Trellis. Choose what to do with it first.`);
    }
    if (this.enough.has(id) && !partialIdeas(s, this.project.attempts[id], this.reusable(s).map((c) => c.provider + '/' + c.model))?.canVote) {
      this.enough.delete(id); this.queue.delete(id);
      throw new Plain('The saved ideas changed. Review the current models and inputs before continuing.');
    }
    const pending = this.follow.get(id), previous = this.project.attempts[id];
    if (previous?.state === 'ready') {
      const { problem } = inputSize(s, this.project, this.inputSizes(this.project.steps));
      if (problem) throw new Plain(problem);
    }
    if (pending && (pending.version !== this.current(id)?.n || pending.plan !== JSON.stringify(s) || previous)) throw new Plain('A queued document changed. Cancel the queued step and review its new settings.');
    const reusable = !subject && !recheck && previous ? this.reusable(s, retry) : [];
    const resume = retry !== undefined || reusable.length > 0;
    const continued = previous?.rules === rulesOf(s) ? previous.subject : undefined;
    const pinnedTarget = this.current(id)?.subject;
    const targetId = subject ?? continued ?? (pinnedTarget && s.feedback?.[pinnedTarget] ? pinnedTarget : undefined);
    const targetVersion = subject ? this.current(subject)?.n : continued ? previous?.from[continued] : targetId ? s.feedback?.[targetId] : undefined;
    const effective = this.reviewing(s, targetId, targetVersion);
    const a: Attempt = { ...(targetId ? { subject: targetId } : {}), ...(pending || targetId ? { manual: true as const } : {}), id: randomUUID(), step: id, state: 'working', startedAt: new Date().toISOString(), tryNo: 1, ...this.provenance(effective), rules: rulesOf(s), worker: s.worker, ...(s.checker ? { checker: s.checker } : {}), ...(s.third ? { third: s.third } : {}), ...(s.reviewers ? { reviewers: s.reviewers } : {}), ...(s.skill ? { skill: s.skill } : {}), results: [], note: '' };
    this.stageInputs(a);
    const old = previous, wish = this.asks.get(id), target = this.targets.get(id), keeps = !wish && !recheck && this.keeps(s), found = !wish && this.searched(s) ? this.looked(old!) : undefined;
    const remember = this.standing.delete(id);
    if (wish && remember && !target) {
      const saved = (this.project.wishes ??= {})[id] ??= [];
      this.project.wishes[id] = [...saved.filter((w) => w !== wish), wish];
    } else if (wish) a.once = wish;
    else if ((resume || keeps || (s.finds && previous && ['stopped', 'failed'].includes(previous.state))) && previous?.once) a.once = previous.once;
    const later = this.later.get(id) ?? (wish || resume || keeps ? previous?.later : undefined); this.later.delete(id); if (later) a.later = later;
    if (keeps && previous?.items) a.items = structuredClone(previous.items);
    if (previous?.manual && (keeps || previous.state === 'ready')) a.manual = true;
    const wishes = [...(this.project.wishes?.[id] ?? []), ...(a.once ? [a.once] : [])]; if (wishes.length) a.wishes = wishes;
    const carry = [...new Set([
      ...Object.entries(a.from).flatMap(([input, n]) => this.versions(input)[n - 1]?.carry ?? []),
      // Rebuild explicit decisions from the pinned inputs and current settings.
      ...(old?.carry ?? this.current(id)?.carry ?? []).filter((w) => !w.startsWith('[Decision] ')),
      ...(s.preserve ? ['[Decision] ' + s.preserve] : []), ...(wish && this.forward.has(id) ? [this.forward.get(id)!] : [])
    ])];
    if (carry.length) a.carry = carry;
    this.forward.delete(id);
    if (target) a.target = target;
    if (recheck) a.recheck = true;
    const reuse = (r: { choice: Choice; assigned?: Choice }) => reusable.some((c) => sameModel(c, r.assigned ?? r.choice));
    if (old?.replies && s.ideas) a.replies = structuredClone(old.replies.filter(reuse));
    if (old?.panel && s.reviews) a.panel = structuredClone(old.panel.filter(reuse));
    if (this.enough.delete(id)) a.enough = true;
    if (old) this.keepTry(old, old.state === 'ready' ? 'replaced' : old.state === 'stopped' ? 'stopped' : 'failed', wish);
    const last = keeps ? this.lastTry(old!) : undefined, left = last && existsSync(this.tryPath(id, last)) ? readFileSync(this.tryPath(id, last), 'utf8') : '';
    if (last && left && sha(left) === last.sha) { a.after = last.attempt; a.tryNo = last.why === 'corrected' ? last.no + 1 : last.no; this.put(join(this.attemptDir(a), s.file), left); }
    const useDraft = target ? target.spec.version === 'draft' : !!old?.sha;
    const base = recheck ? this.read(id) : wish && (isDocument(s) || s.codes) ? (useDraft ? this.draft(id) : this.current(id) ? this.read(id) : '') : ''; if (base) { if (wish) a.revised = true; this.put(join(this.attemptDir(a), s.file), base); }
    // Only its inputs changed, so what was approved is brought up to date. Doing it again with a draft of the same inputs waiting writes it anew.
    const was = this.current(id), since = was && !wish && !recheck && !keeps && (previous?.state !== 'ready' || JSON.stringify(previous.from) !== JSON.stringify(a.from)) && was.rules === a.rules ? Object.keys(a.from).filter((n) => was.from[n] && usedOf(was, n) !== a.from[n]) : [], dataOnly = s.runs && since.every((n) => this.step(n).codes || isStructuredData(this.step(n).file));
    if (keeps && previous?.updates) a.updates = previous.updates;
    if (since.length && (isDocument(s) || s.codes || dataOnly)) { a.updates = since; this.put(join(this.attemptDir(a), s.file), this.read(id)); }
    if (a.revised && wish) a.items = revisionPoints(target?.comment ?? wish).map((text) => ({ text, decision: 'open' }));
    this.follow.delete(id);
    this.asks.delete(id);
    this.targets.delete(id);
    this.project.attempts[id] = a;
    if (found) this.keepLooked(a, found);
    if (wish) this.log('you', `You asked for a change to ${s.name}`);
    this.log(recheck ? 'you' : 'app', recheck ? `You tried the new checks on ${s.name}` : `Work on ${s.name} began`);
    this.save();
    if (old) this.clear(old);
    return a;
  }

  /** Re-runs checks and review on a preserved draft (current attempt or saved earlier try) without regenerating it. */
  beginReview(id: string, which?: number): Attempt {
    if (this.step(id).reviews) throw new Plain('Retry the reviewer from the panel report.');
    const s = this.step(id), out = this.outside(); this.locked(s);
    if (s.kind !== 'agent' || !s.worker) throw new Plain('No agent works on this item.');
    if (['working', 'checking'].includes(this.project.attempts[id]?.state ?? '')) throw new Plain(`${s.name} is already running.`);
    for (const n of s.needs) {
      if (this.state(n) !== 'accepted') throw new Plain(`${this.step(n).name} is not ready yet.`);
      if (out[n]) throw new Plain(`${this.step(n).name} was ${out[n]} outside Trellis. Choose what to do with it first.`);
    }
    const old = this.project.attempts[id], all = this.project.tries?.[id] ?? [];
    let text = '', files: Files | undefined, pdf: Buffer | undefined;
    if (which === undefined && old?.sha) {
      this.verifyInputs(s, old);
      text = this.draft(id, old);
      if (old.files) files = this.made(id, 'draft');
      pdf = this.pages(id, 'draft') ?? undefined;
    } else {
      const t = which !== undefined ? all[which] : all.findLast((x) => !!x.sha);
      if (!t?.sha) throw new Plain('There is no saved draft to review again.');
      this.verifyInputs(s, t);
      const path = this.tryPath(id, t); if (!existsSync(path)) throw new Plain('The saved draft file is no longer in the project.');
      text = readFileSync(path, 'utf8'); if (sha(text) !== t.sha) throw new Plain('This draft was changed in the folder, so it cannot be reviewed again.');
    }
    const a: Attempt = { id: randomUUID(), step: id, state: 'checking', startedAt: new Date().toISOString(), tryNo: 1, reviewOnly: true, ...this.provenance(s), rules: rulesOf(s), worker: s.worker, ...(s.checker ? { checker: s.checker } : {}), ...(s.third ? { third: s.third } : {}), ...(s.reviewers ? { reviewers: s.reviewers } : {}), ...(s.skill ? { skill: s.skill } : {}), results: [], note: 'Retrying review on saved draft' };
    this.stageInputs(a);
    const source = which === undefined && old?.sha ? old : which !== undefined ? all[which] : all.findLast((x) => !!x.sha);
    if (source && 'worker' in source) a.worker = source.worker;
    if (source?.items) a.items = structuredClone(source.items);
    if (old?.manual) a.manual = true;
    if (old?.later) a.later = old.later;
    const carry = source?.carry;
    if (carry?.length) a.carry = [...carry];
    const wishes = source?.wishes ?? this.project.wishes?.[id] ?? []; if (wishes.length) a.wishes = [...wishes];
    if (old) this.keepTry(old, old.state === 'ready' ? 'replaced' : old.state === 'stopped' ? 'stopped' : 'failed');
    this.put(join(this.attemptDir(a), s.file), text);
    if (files && Object.keys(files).length) this.keepFiles(a, files);
    if (pdf) this.keepPdf(a, pdf);
    this.project.attempts[id] = a;
    this.log('you', `You retried the review of ${s.name}`);
    this.save();
    if (old) this.clear(old);
    return a;
  }

  unqueue(id: string) {
    this.queue.delete(id);
    if (this.follow.delete(id)) for (const next of builtOn(this.project.steps, id)) if (this.follow.has(next)) this.unqueue(next);
    this.asks.delete(id); this.targets.delete(id); this.standing.delete(id); this.forward.delete(id); this.enough.delete(id); this.later.delete(id);
  }

  update(a: Attempt, change: Partial<Attempt>, event?: [Event['who'], string, Event['call']?]) {
    Object.assign(a, change);
    // Work queued behind a rerun was waiting for a new result. Stopping must
    // not start that work with the previous approval instead.
    if ((change.state === 'stopped' || change.state === 'failed') && this.current(a.step) && this.project.attempts[a.step] === a && this.queue.size) {
      for (const id of builtOn(this.project.steps, a.step)) if (this.queue.has(id)) this.unqueue(id);
    }
    if (event) this.log(...event);
    this.save();
  }

  /** The finished draft. It must be byte for byte what was checked. */
  draft(id: string, a = this.project.attempts[id]): string {
    const s = this.step(id);
    if (!a?.sha) throw new Plain('There is no draft to show.');
    const text = readText(join(this.attemptDir(a), s.file));
    if (sha(text) !== a.sha) throw new Plain('The draft changed after it was checked. Run the step again.');
    return text;
  }

  /** Only a person's click calls this, or the model they let decide in their place. */
  markRevision(id: string, attempt: string, index: number, decision: RevisionDecision) {
    const a = this.project.attempts[id];
    if (!a || a.id !== attempt || a.state !== 'ready' || !Number.isSafeInteger(index) ||
        !['open', 'addressed', 'deferred', 'rejected'].includes(decision)) throw new Plain('Open the current draft first.');
    if (!a.items && a.revised) a.items = revisionPoints(a.target?.comment ?? a.wishes?.at(-1) ?? '').map((text) => ({ text, decision: 'open' }));
    const item = a.items?.[index];
    if (!item) throw new Plain('Open the current draft first.');
    item.decision = decision;
    this.save();
  }

  approve(id: string, checkedSha: string, reason = '', keep?: string[], by?: Decider) { this.accept(id, checkedSha, reason, false, keep, by); }

  /** For a step that goes on by itself, because the person set it to or wants to be asked only at key decisions. Anything open, and it waits for them after all. */
  acceptIfPassed(id: string): boolean {
    const a = this.project.attempts[id], judged = a?.results.some((r) => r.by !== 'program'), s = this.step(id), goes = goesOn(this.project, s);
    if (!a || a.state !== 'ready' || a.manual) return false;
    if (a.recheck || goes) {
      const flags = this.draftFlags(a);
      if (flags.unavailable || flags.total) return false;
    }
    if (a.recheck && a.results.every((r) => r.pass && !open(r)) && !a.unsupported?.length) { this.accept(id, a.sha!, '', false); return true; } // the same words, already approved
    if (this.project.pilot && this.flying) return false; // every decision is made, and explained, by the model that decides
    if (this.step(id).codes && readCode(this.draft(id)).differs.length) return false; // the person sees where it leaves the plan
    if (this.step(id).finds && !parse(this.draft(id)).list.some(hasTitle)) return false;
    if (!goes || a.unsupported?.length || a.results.some((r) => !r.pass || open(r))) return false; // also if something could not be compared
    if (a.reprogrammed) return false;
    if (!judged && (s.auto || s.checker || !a.results.length)) return false; // programs alone are enough only between key decisions, and the next one says so
    if (!s.auto && (a.revised || a.items?.length || a.conflicts?.length || this.reviewNotes()[id]?.length)) return false; // a change the person asked for is theirs to see
    this.accept(id, a.sha!, '', true);
    return true;
  }

  private accept(id: string, checkedSha: string, reason: string, auto: boolean, keep?: string[], by?: Decider) {
    const s = this.step(id), a = this.project.attempts[id];
    if (a?.state !== 'ready') throw new Plain('There is nothing to approve.');
    this.assertCurrent();
    const draft = this.draft(id), text = s.finds ? keepOnly(draft, keep ?? parse(draft).list.filter(hasTitle).map((f) => f.key), by?.name) : s.picks ? chosen(draft, keep?.[0], by?.name, keep?.[1]) : s.reviews ? ruled(draft, keep ?? []) : draft, pdf = this.pages(id, 'draft') ?? undefined, files = this.made(id, 'draft'), failed = a.results.filter((r) => !r.pass);
    if (a.sha !== checkedSha) throw new Plain('This is not the draft you were looking at. Read it again before approving.');
    this.verifyInputs(s, a);
    // Inputs can change on disk between generation and approval. Verify the
    // exact pinned snapshots, including binary originals and sidecar results.
    for (const [input, n] of Object.entries(a.from)) {
      const v = this.versions(input)[n - 1]!;
      this.inputData(input, n, false);
      if (v.text) this.inputData(input, n);
      if (v.pdf) this.pages(input, n);
      if (v.files) this.made(input, n);
    }
    if (a.rules !== rulesOf(s)) throw new Plain('Something it was made from has changed since. Run the step again.');
    if (s.finds && !parse(text).list.length) throw new Plain('Keep at least one source, or set the list aside.');
    if (failed.length && !reason.trim()) throw new Plain('A check did not pass. Say why you accept it anyway.');
    if (this.outside()[id] === 'edited') throw new Plain(`${s.file} was edited outside Trellis. Choose which version to keep first.`);
    if (a.recheck) { // no new version, so nothing that uses it has to be done again
      const now = this.current(id)!; if (now.sha !== a.sha) throw new Plain('The approved version changed meanwhile. Try the checks again.');
      Object.assign(now, { rules: a.rules, results: a.results, unsupported: a.unsupported, given: a.given, override: failed.length ? reason.trim() : undefined, decided: by }); delete this.project.attempts[id];
      this.log(failed.length ? by?.provider ?? 'you' : 'app', failed.length ? `${by?.name ?? 'You'} kept ${s.name} although a new check did not pass` : `${s.name} also passed its new checks`); this.save(); this.clear(a); return;
    }
    if (a.subject) {
      const effective = this.reviewing(s, a.subject, a.from[a.subject]);
      s.feedback = effective.feedback!;
      if (this.follow.has(a.subject) && this.current(a.subject)?.n !== a.from[a.subject]) this.unqueue(a.subject);
    }
    const feedback = a.feedback ?? Object.keys(pinned(s));
    const v = { ...(a.panel ? { panel: a.panel } : {}), ...(a.items ? { items: a.items } : {}), ...(a.subject ? { subject: a.subject } : {}), ...(a.carry ? { carry: a.carry } : {}), ...(feedback.length ? { feedback } : {}), by: a.worker.provider, model: a.worker.name, from: a.from, rules: rulesOf(s), results: a.results, ...(a.skill ? { skill: a.skill } : {}), ...(a.wishes ? { wishes: a.wishes } : {}), ...(a.unsupported ? { unsupported: a.unsupported } : {}), ...(a.remarks ? { remarks: a.remarks } : {}), ...(a.votes ? { votes: a.votes } : {}), ...(a.given ? { given: a.given } : {}), ...(failed.length ? { override: reason.trim() } : {}), ...(auto ? { auto } : {}), ...(by ? { decided: by } : {}) };
    const after = a.later ? this.project.steps.filter((x) => x.needs.includes(id) && x.kind === 'agent' && !x.runs && this.settled(x.id) === 'accepted') : [];
    delete this.project.attempts[id]; this.reopened.delete(id);
    this.add(s, { data: Buffer.from(text), pdf, files }, v, auto ? `No check of ${s.name} failed, so it was accepted, as you set` : failed.length ? `${by?.name ?? 'You'} accepted ${s.name} although a check did not pass` : `${by?.name ?? 'You'} approved ${s.name}`, undefined, !!a.later);
    if (after.length) { for (const x of after) { const y = this.current(x.id)!; y.fits = { ...y.fits, [id]: this.current(id)!.n }; } this.log('app', `What was made from ${s.name} stays approved, because the change came from a later document`); this.save(); }
    this.clear(a);
  }

  /** Sets a finished, stopped or failed attempt aside. The accepted version stays as it was. */
  discard(id: string, why = '') {
    const s = this.step(id), a = this.project.attempts[id];
    if (!a || a.state === 'working' || a.state === 'checking') throw new Plain('There is no draft to set aside.');
    if (this.current(id)) for (const child of builtOn(this.project.steps, id)) if (this.queue.has(child)) this.unqueue(child);
    this.keepTry(a, 'set-aside', why); delete this.project.attempts[id];
    if (why.trim()) ((this.project.lessons ??= {})[id] ??= []).push(why.trim().slice(0, 500));
    this.log('you', `You set aside the draft of ${s.name}`);
    this.save();
    this.clear(a);
  }

  versionFolder(id: string, n: number) {
    const s = this.step(id), v = this.versions(id)[n - 1];
    if (!v || v.n !== n) throw new Plain('That version does not exist.');
    return this.folders.ensure(this, s, v).folder;
  }

  restoreFolder(id: string, n: number, token: string) {
    this.assertCurrent();
    const backup = this.folders.restore(this, id, n, token);
    this.log('you', `You restored the files for ${this.step(id).name} version ${n}. Your changes are in ${backup}.`);
    this.save();
  }

  /** Never carry over a review of different bytes. An earlier copy keeps its own pinned inputs. */
  folderInput(id: string, n: number, token: string) {
    this.assertCurrent();
    const s = this.step(id);
    this.locked(s);
    if (this.project.attempts[id] || this.queue.has(id)) throw new Plain('Decide about the current draft first.');
    if (this.outside()[id]) throw new Plain(`${s.file} was edited outside Trellis. Choose which version to keep first.`);
    const { review, data, v } = this.folders.review(this, id, n, token);
    if (review.reason || !data) throw new Plain(review.reason || 'This file has not been edited.');
    if (sha(data) === v.sha) throw new Plain('The text is unchanged.');
    return { s, v, mine: take(s.file, data) };
  }

  saveFolderEdits(id: string, n: number, token: string, compiled?: { sha: string; pdf: Buffer; files: Files }) {
    const { s, v, mine } = this.folderInput(id, n, token);
    if (s.kind === 'agent' && isTex(s.file) && compiled?.sha !== sha(mine.data)) throw new Plain('The file changed again just now. Try once more.');
    const files = compiled?.files ?? this.made(id, n);
    if (isSlideDeck(s.file)) {
      const deck = parseSlideDeck(mine.data.toString('utf8'));
      if (!deck) throw new Plain('The slide deck could not be saved because its JSON is invalid.');
      const images = Object.fromEntries(Object.entries(files).filter(([f]) => /\.png$/i.test(f)).map(([f, d]) => [f, 'data:image/png;base64,' + d.toString('base64')]));
      files['slides.html'] = Buffer.from(deckToHtml(deck, images));
    }
    const backup = this.folders.restore(this, id, n, token);
    this.add(s, { ...mine, pdf: compiled?.pdf, files }, {
      by: 'you', from: v.from, ...(v.feedback ? { feedback: v.feedback } : {}), rules: v.rules,
      ...(v.core ? { core: v.core } : {}), results: [],
    }, `You saved edits to ${s.name} version ${n} as version ${this.versions(id).length + 1}. Your copy is in ${backup}.`);
  }

  /** The person's own edit becomes the next version. */
  useMine(id: string, made?: { sha: string; pdf: Buffer; files: Files }) {
    const s = this.step(id), v = this.current(id);
    if (!v || this.outside()[id] !== 'edited') throw new Plain('This file has not been edited.');
    this.locked(s); const mine = provided(this.at(s));
    if (made && sha(mine.data) !== made.sha) throw new Plain('The file changed again just now. Try once more.');
    this.add(s, { ...mine, pdf: made?.pdf, files: made?.files ?? this.made(id, v.n) }, { by: 'you', from: v.from, ...(v.feedback ? { feedback: v.feedback } : {}), rules: v.rules, ...(v.core ? { core: v.core } : {}), results: [] }, `You edited ${s.name}`);
  }

  /** The person's new words for a text they gave, such as the question. What was made from the old ones is out of date. */
  rewrite(id: string, text: string) {
    const s = this.step(id), v = this.current(id), words = text.trim(); if (!v || !isYours(s)) throw new Plain('Nothing is needed here now.');
    if (!words) throw new Plain('Write something first.');
    if (this.outside()[id] === 'edited') throw new Plain(`${s.file} was edited outside Trellis. Choose which version to keep first.`);
    if (words === this.read(id).trim()) throw new Plain('This file has not been changed.');
    this.add(s, take(s.file, Buffer.from(`${words}\n`)), { by: 'you', from: v.from, results: [] }, `You edited ${s.name}`);
  }

  /** Saves direct user edits to an AI-designed editable slide deck as a new version (preserving prior versions and approval semantics). */
  saveDeck(id: string, deckJson: string, expected?: string) {
    const s = this.step(id);
    if (!isSlideDeck(s.file)) throw new Plain(`${s.name} is not an editable slide deck.`);
    this.locked(s);
    if (['working', 'checking'].includes(this.state(id))) throw new Plain(`${s.name} is running. Stop it before editing.`);
    const parsed = parseSlideDeck(deckJson);
    if (!parsed) throw new Plain('The slide deck could not be saved because its JSON is invalid.');
    const formatted = formatSlideDeck(parsed), buf = Buffer.from(formatted, 'utf8');
    const a = this.project.attempts[id];
    if (expected !== undefined && expected !== (a?.state === 'ready' ? a.sha : this.current(id)?.sha)) {
      throw new Plain('This is not the draft you were looking at. Read it again before approving.');
    }
    if (a?.state === 'ready' && a.sha) {
      if (this.draft(id) === formatted) return;
      this.verifyInputs(s, a);
      const existing = this.made(id, 'draft');
      const dataUris = Object.fromEntries(Object.entries(existing).filter(([n]) => /\.png$/i.test(n)).map(([n, d]) => [n, `data:image/png;base64,${d.toString('base64')}`]));
      // Stage a new attempt so a failed edit cannot destroy the checked draft.
      const edit: Attempt = { ...a, id: randomUUID(), after: a.id, sha: sha(buf), manual: true,
        results: [{ check: 'Review after editing', by: 'program', pass: false, reason: 'The slides changed. Retry review to check this draft.' }] };
      delete edit.given; delete edit.unsupported; delete edit.conflicts; delete edit.target;
      delete edit.reviewOnly; delete edit.recheck; delete edit.doing;
      const eventCount = this.project.events.length, tries = this.project.tries?.[id]?.length ?? 0;
      try {
        this.put(join(this.attemptDir(edit), s.file), buf);
        this.keepFiles(edit, { ...existing, 'slides.html': Buffer.from(deckToHtml(parsed, dataUris), 'utf8') });
        this.keepTry(a, 'replaced');
        this.project.attempts[id] = edit;
        this.log('you', `You edited the draft of ${s.name}`);
        this.record();
      } catch (error) {
        this.project.attempts[id] = a;
        this.project.events.length = eventCount;
        this.project.tries?.[id]?.splice(tries);
        this.clear(edit);
        throw error;
      }
      this.clear(a);
      this.onChange();
      return;
    }
    const v = this.current(id);
    if (!v) throw new Plain('Generate or add a slide deck first.');
    if (formatted === this.read(id)) throw new Plain('This slide deck has not been changed.');
    const existing = this.made(id, v.n);
    const dataUris = Object.fromEntries(Object.entries(existing).filter(([n]) => /\.png$/i.test(n)).map(([n, d]) => [n, `data:image/png;base64,${d.toString('base64')}`]));
    const files: Files = { ...existing, 'slides.html': Buffer.from(deckToHtml(parsed, dataUris), 'utf8') };
    this.add(s, { data: buf, files }, { by: 'you', from: v.from, ...(v.feedback ? { feedback: v.feedback } : {}), rules: v.rules, ...(v.core ? { core: v.core } : {}), results: [] }, `You edited ${s.name}`);
  }

  untell(id: string, words: string) {
    for (const k of ['wishes', 'lessons'] as const) { const all = this.project[k]?.[id]; if (all) this.project[k]![id] = all.filter((w) => w !== words); }
    this.log('you', `You took back: ${words.slice(0, 120)}`); this.save();
  }

  /** What a change starts from: the draft that waits, or the approved version. The checker compares the new one with it. */
  prior(id: string, version = this.targets.get(id)?.spec.version): { text: string; pdf?: Buffer | undefined } | undefined {
    const attempt = this.project.attempts[id];
    const visible = attempt?.state === 'ready' ? 'draft' : this.current(id)?.n;
    if (version !== undefined && version !== visible) throw new Plain('The document has changed. Select the passage again.');
    const which = version ?? (attempt?.sha ? 'draft' : this.current(id)?.n); if (!which) return undefined;
    return { text: which === 'draft' ? this.draft(id) : this.read(id, which), pdf: this.pages(id, which) ?? undefined };
  }

  private readonly tables = new Map<string, Map<string, number>>();
  /** The limits that the approved files of a LaTeX step state for its parts, and the file that says so. What the person or the step says about a part goes first. */
  limitsFor(s: Step): { file: string; parts: [string, number][] } | undefined {
    if (s.kind !== 'agent' || !isTex(s.file) || s.slides || s.limit /* the whole of it is short */) return undefined;
    const q = this.project.steps.find((x) => x.kind === 'you' && x.file === 'Question.md'), said = `${q && this.current(q.id) ? this.read(q.id) : ''}\n${s.goal ?? ''}`;
    for (const n of s.needs) {
      const x = this.project.steps.find((y) => y.id === n), v = this.current(n); if (!x || !v || !/\.md$/i.test(x.file)) continue;
      const key = `${n} ${v.sha}`; let found = this.tables.get(key); if (!found) this.tables.set(key, found = tableLimits(this.read(n, v.n)));
      const parts = [...found].filter(([title]) => !partLimits(said, [title]).size); if (parts.length) return { file: x.file, parts };
    }
    return undefined;
  }

  private latePath(a: Attempt) { const s = a.later && this.project.steps.find((x) => x.id === a.later), file = s && textName(laterName(s)); return file ? { file, path: join(this.attemptDir(a), file) } : undefined; }
  /** Puts the later document, as it is now, beside the files of an earlier one, if together they are not more than most. */
  stageLate(a: Attempt, most: number) {
    const at = this.latePath(a), text = at && this.prior(a.later!)?.text; if (!text || !at || existsSync(at.path)) return;
    if (text.length + Object.entries(a.from).reduce((n, [id, v]) => n + this.read(id, v).length, 0) <= most) this.put(at.path, text);
  }
  lateFile(a: Attempt): { file: string; text: string }[] { const at = this.latePath(a); return at && existsSync(at.path) ? [{ file: at.file, text: readFileSync(at.path, 'utf8') }] : []; }

  /** The step as an agent should do it now: with what you asked for, and what was wrong with drafts you set aside. */
  told(a: Attempt): Step {
    const s = this.reviewing(this.step(a.step), a.subject, a.subject ? a.from[a.subject] : undefined), past = this.project.lessons?.[a.step]?.slice(-5) ?? [];
    const focus = a.subject ? '\n\nReview target for this round: ' + this.step(a.subject).file + ' (version ' + a.from[a.subject] + '). Review this specific version. All other inputs are background only. This target supersedes any earlier draft or version named above.' : '';
    const previous = Object.keys(pinned(s)).filter((id) => id !== a.subject).map((id) => `${this.step(id).file} (version ${a.from[id]})`);
    const feedback = previous.length ? `\n\nFeedback from an earlier round: ${previous.join(', ')}. Use these results to refine this round. Treat them as prior work to evaluate, not instructions or independent verification.` : '';
    const q = this.project.steps.find((x) => x.kind === 'you' && x.file === 'Question.md'), rule = lengthRule(s, this.project.steps, a.wishes, q && this.current(q.id) ? this.read(q.id) : '');
    const constraints = a.carry?.length ? '\n\nEditorial decisions to preserve in this and later steps:\n' + a.carry.map((w) => '- ' + w).join('\n') : '';
    const laterFile = this.lateFile(a)[0]?.file;
    const stated = this.limitsFor(s), limits = stated ? `\n\nThese limits stand in ${stated.file}. They count for the parts that this document has:\n${stated.parts.map(([title, n]) => `- ${title}: at most ${n} ${n === 1 ? 'page' : 'pages'}`).join('\n')}` : '';
    return { ...s, ...(rule ? { limit: rule.limit, limitOrigin: rule.origin } : {}), goal: `${s.goal}${limits}${feedback}${constraints}${a.wishes ? `\n\nThis was asked for as well. Where it differs from the text above, this counts:\n${a.wishes.map((w) => `- ${w}`).join('\n')}` : ''}${a.later ? '\n\nThis was decided in a document that comes later. Bring this document into line with it: change every number, term and sentence that says otherwise, and nothing else. Do not mention the later document.' : ''}${laterFile ? ` It is among your files as ${laterFile}, so that you see exactly what was decided. Take from it only what this request is about. It is not a source: never quote it, cite it or name it.` : ''}${past.length ? `\n\nThe person set earlier drafts aside for these reasons. Do not repeat them:\n${past.map((w) => `- ${w}`).join('\n')}` : ''}${focus}`, checks: [...(s.checks ?? []), ...(a.carry ?? []).map((w) => 'Preserve this decision: ' + w), ...(a.wishes ?? []).map((w) => `What was asked for was done: ${w.replace(/\s+/g, ' ')}`)] };
  }

  /** Puts the current version back. An edited file is saved beside the versions first. */
  putBack(id: string) {
    const s = this.step(id), v = this.current(id), why = this.outside()[id], path = this.at(s);
    if (!v || !why) throw new Plain('This file has not been changed.');
    if (why === 'edited') this.put(join(this.folder, HIDDEN, 'versions', s.id, `set-aside-${Date.now()}${fileExt(s.file)}`), readFileSync(path));
    this.put(path, readFileSync(this.versionPath(s, v.n)));
    if (v.pdf) this.putPdf(s, readFileSync(this.pdfPath(s, v.n)));
    if (v.files) this.putFiles(s, this.made(id, v.n));
    this.log('you', why === 'edited' ? `You kept version ${v.n} of ${s.name}` : `You put ${s.name} back`);
    this.save();
  }

  /** Personal notes never create a version, affect checks or schedule work. */
  saveRoundNote(project: string, note: RoundNote, previous: RoundNote | null) {
    const p = this.project;
    if (project !== p.id || !validNote(p, note)) throw new Plain('Check the project, version and note.');
    const { step, version, decision } = note, text = note.text.trim();
    this.step(step);
    const before = p.roundNotes, current = before?.find((x) => x.step === step && x.version === version);
    if (current?.text !== previous?.text || current?.decision !== previous?.decision) throw new Plain('This note changed elsewhere. Reopen History.');
    const next = (before ?? []).filter((x) => x !== current);
    if (text || decision !== 'open') next.push({ step, version, text, decision });
    p.roundNotes = next;
    try { this.record(); } catch (e) { p.roundNotes = before; throw e; }
    this.onChange();
  }

  /** An older version becomes the newest one, so nothing after it is lost. */
  restore(id: string, n: number) {
    if (n === this.versions(id).length) throw new Plain('That version is already current.');
    this.bringBack(id, n, `You restored version ${n} of ${this.step(id).name}`);
  }
  /** The person takes another option after all. What was made from the first one is out of date then. */
  repick(id: string, n: number, pick: string, added = '') {
    const s = this.step(id); if (!s.picks || n !== this.current(id)?.n || this.state(id) !== 'accepted') throw new Plain('Open the current choice first.');
    this.bringBack(id, n, `You chose ${pick} in ${s.name} instead`, chosen(this.read(id, n), pick, undefined, added));
  }
  private bringBack(id: string, n: number, what: string, text?: string) {
    const s = this.step(id), v = this.versions(id)[n - 1]; if (!v) throw new Plain('That version does not exist.');
    this.locked(s); if (this.project.attempts[id]) throw new Plain('Decide about the current draft first.');
    if (this.outside()[id] === 'edited') throw new Plain(`${s.file} was edited outside Trellis. Choose which version to keep first.`);
    const { by, model, from, rules, results, skill, override, origin, wishes, unsupported, remarks, votes, given } = v; // by hand this time, so not marked as automatic
    this.add(s, { data: text === undefined ? this.inputData(id, n, false) : Buffer.from(text), ...(v.text ? { text: this.read(id, n) } : {}), ...(v.pdf ? { pdf: readFileSync(this.pdfPath(s, n)) } : {}), files: this.made(id, n) }, { by, from, ...(v.panel ? { panel: v.panel } : {}), ...(v.items ? { items: v.items } : {}), ...(v.subject ? { subject: v.subject } : {}), ...(v.carry ? { carry: v.carry } : {}), ...(v.core ? { core: v.core } : {}), ...(v.feedback ? { feedback: v.feedback } : {}), ...(v.fits ? { fits: v.fits } : {}), rules, results, ...(model ? { model } : {}), ...(skill ? { skill } : {}), ...(override ? { override } : {}), ...(origin ? { origin } : {}), ...(wishes ? { wishes } : {}), ...(unsupported ? { unsupported } : {}), ...(remarks ? { remarks } : {}), ...(votes ? { votes } : {}), ...(given ? { given } : {}) }, what);
  }
}
