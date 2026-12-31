/** An error whose message is written for the person using the app. */
export class Plain extends Error {}

/** The folder with the programs, figures and results of an analysis, beside its report. */
export const filesOf = (file: string) => `${file.replace(/\.[^.]+$/, '')} files`; // only in projects from before there were folders
/** Names of files and folders have no spaces, so they work in every program and on a command line. */
export const dash = (name: string) => name.trim().replace(/\s+/g, '-');
/** The folders of a project. Things of one kind lie together. */
export const GROUPS = ['steps', 'papers', 'code', 'documents', 'data', 'results'] as const;
export type Group = (typeof GROUPS)[number];
export const homeOf = (s: { file: string; codes?: true; paper?: true }): Group => (s.paper || /\.pdf$/i.test(s.file) ? 'papers' : s.codes || /\.(py|ipynb|r|jl|sh|m|c|cpp|js|ts|java)$/i.test(s.file) ? 'code' : /\.(tex|bib)$|\.slides\.json$/i.test(s.file) ? 'documents' : /\.(md|txt)$/i.test(s.file) ? 'steps' : 'data');
/** A text the person gave, which they can also change here. */
export const isYours = (s: Step) => s.kind === 'you' && !s.link && /\.(md|txt)$/i.test(s.file);
export const isPdf = (file: string) => /\.pdf$/i.test(file);
/** Agents get only the words in it. People see the picture, and LaTeX documents can show it. */
export const isPicture = (file: string) => /\.(png|jpe?g)$/i.test(file);
export const isTex = (file: string) => /\.tex$/i.test(file);
/** An AI-designed editable slide deck stored as structured JSON alongside an optional HTML preview. */
export const isSlideDeck = (file: string) => /\.slides\.json$/i.test(file);

/** A program on this computer that brings its own sign-in. */
export type Program = 'claude' | 'codex' | 'gemini';
export type Provider = Program | 'openrouter' | 'grok' | 'kimi' | 'opencode' | 'bedrock' | `custom-${string}`;
export type Maker = 'you' | Provider;
/** An exact model and how hard it thinks. */
export type Choice = { provider: Provider; model: string; name: string; effort: string };

/** Which skill a step uses, down to its exact text. The project keeps a copy, so a newer skill changes nothing by itself. */
export type SkillRef = { id: string; name: string; sha: string };
/** Instructions for a kind of work. */
export type Skill = SkillRef & { /** What it is for. */ about: string; /** The texts an agent reads. */ files: Record<string, string>; /** Programs in it. They are never run, and agents do not see them. */ programs: string[]; /** Other files agents do not see. */ left: string[]; /** Where on GitHub it is from, at which commit, and its license. */ from?: { repo: string; path: string; sha: string; license: string } };
/** Which skill fits a step, or that none is needed. */
export type Advice = { best: string | null; why: string; others: { id: string; why: string }[]; by: string };

/** Where an item came from, if another project made it. */
export type Link = { project: string; folder: string; name: string; step: string; by: Maker; /** The newest version there that you chose not to take. */ seen?: number };

export type Step = {
  /** Only populated on the effective instructions for a run. */
  limitOrigin?: string;
  id: string;
  name: string;
  /** The file this step's result is saved as, in the project folder. */
  file: string;
  kind: 'you' | 'agent';
  /** Live inputs, always earlier in the plan. */
  needs: string[];
  /** Feedback uses a saved version. Zero means the first pass has no feedback yet. */
  feedback?: Record<string, number>;
  goal?: string;
  preserve?: string;
  /** The instructions before the person changed them. Only while they differ. */
  given?: string;
  /** Checks in plain words, judged by the checker, or by you if the step has none. */
  checks?: string[];
  worker?: Choice;
  /** A second agent that checks it. Usually only where a program is written. */
  checker?: Choice;
  /** Optional per-try deadline in minutes. Zero disables it. */
  minutes?: number;
  tries?: number;
  /** Accepted without waiting for you when every check passes. You turn this on, step by step. */
  auto?: boolean;
  /** It searches for sources, and its result is the list of them. */
  finds?: true;
  /** It analyzes with a program, and its result is a report with the numbers and figures the program made. */
  runs?: true;
  /** It writes a program and does not run it. A step that runs and opens this one runs exactly that program. */
  codes?: true;
  /** It prepares a choice, and you make it. */
  picks?: true;
  /** The options are ideas, proposed by two or three models apart from each other. Always with picks. */
  ideas?: true;
  /** The third model that proposes ideas. */
  third?: Choice;
  /** Several models review what it opens, apart from each other. */
  reviews?: true;
  /** The full text of a paper from a list of sources. */
  paper?: true;
  paperOf?: string;
  reviewers?: Choice[];
  /** What stands in the box already when you are asked for this. */
  starts?: string;
  /** It makes slides: LaTeX with one page for each slide. */
  slides?: true;
  skill?: SkillRef;
  link?: Link;
  limit?: Limit;
  /** Once approved, neither the step nor its result changes until you unlock it. */
  lock?: true;
  page?: Section[];
};
/** One part of the page of a step, made for what this step is about. The document has a heading for each. */
export type Section = { title: string; show: 'text' | 'list' | 'table' | 'cards' | 'timeline'; /** What stands there. */ what: string; /** In the narrower column. */ beside: boolean };
/** A length that a program counts. */
export type Limit = { of: 'words' | 'pages'; most: number; /** The list of references does not count. */ bare?: boolean };

/** What can be set for a step. */
export type StepSettings = { preserve?: string; feedback?: Step['feedback']; name: string; goal: string; checks: string[]; needs: string[]; worker: Choice; /** Null if no second agent checks it. */ checker: Choice | null; minutes: number; tries: number; auto: boolean; /** Null for none. */ skill?: SkillRef | null; /** Text in Markdown, LaTeX that is made into a PDF, a list of sources it searched for, an analysis with code, options to choose from, ideas of two or three models to choose from, reviews by several models, LaTeX slides (deck), AI-designed editable slides (slides), a program that is not run yet, or something you provide. Chosen when the step is added. */ format: 'md' | 'tex' | 'src' | 'run' | 'pick' | 'ideas' | 'review' | 'code' | 'deck' | 'slides' | 'you'; /** Only for ideas. */ third?: Choice | null; /** Only for reviews. */ reviewers?: Choice[] | null; /** Only for something you provide. */ starts?: string; limit?: Limit | null; lock?: boolean; /** The parts of its page. Only for a text document. */ page?: Section[] | null };
/** A step made from the person's own words. Nothing is changed until they add it. note: what was assumed. */
export type Draft = { set: StepSettings; uses: string[]; note: string };
/** One change to the plan. Your own edits and the coordinator's proposals are both made of these. */
export type Change = { do: 'add'; id: string; set: StepSettings } | { do: 'change'; id: string; set: Partial<StepSettings> } | { do: 'remove'; id: string };

/** A suggestion that one project uses a result of another. It changes nothing until you approve it. Folders name the projects. */
export type Share = { from: string; project: string; step: string; name: string; to: string; into: string; /** Steps there that would open it, and their names. */ users: string[]; used: string[]; state: 'open' | 'approved' | 'declined' | 'old' };

export type Message = {
  id: string;
  at: string;
  who: 'you' | 'coordinator' | 'app';
  text: string;
  /** The exact model that answered. */
  model?: string;
  /** A proposal. It changes nothing until you approve it, and only one can be open. */
  plan?: { changes: Change[]; /** Preview layout. Omitted inherits the project, null restores automatic placement. */ places?: Places | null; state: 'open' | 'approved' | 'declined' | 'old'; /** The model that approved it in your place. */ by?: string };
  /** In the conversation about all projects: suggestions, and where to go. */
  shares?: Share[];
  there?: { folder: string; name: string; step?: string; item?: string };
  /** An item the message is about, offered as a button. */
  show?: string;
};

/** pass means that no problem was found. It says nothing about how much was looked at: seen does, for a check that compares things one by one. Only verdict in plan.ts turns both into words. */
/** A part of a finished PDF and its pages. shared: it begins in the middle of a page. */
export type PagePart = { title: string; from: number; to: number; shared?: true };
export type Result = { headings?: { title: string; page: number }[]; parts?: PagePart[]; references?: { key: string; entry: string; scope: 'Title only' | 'Title and year' | 'Title and first author' | 'Title, first author and year' }[]; check: string; by: 'program' | Provider; /** The model that judged it. */ model?: string; pass: boolean; reason: string; quote?: string; seen?: { compared: number; of: number }; /** It did not pass because its checker could not judge it, so its author cannot correct it. */ unseen?: true };

/** A number that a program handed over. Condition, baseline and outcome say what it is about, so that a sentence with the number in it can be compared with them. */
export type Value = { name: string; value: number; meaning: string; metric?: string; unit?: string; condition?: string; baseline?: string; outcome?: string };

/** The model that decided in the person's place, and the reason it claims. */
export type Decider = { name: string; provider: Provider; why: string };
/** One decision that was made in the person's place. exception: approved although a check did not pass. gave: it assumed what the person was to provide. again: a rule of the app, not a model. left: it did not decide, so the person has to. */
export type Decision = { at: string; /** The draft, the message or the item it is about. */ on: string; step?: string; name: string; do: 'plan' | 'approved' | 'exception' | 'chose' | 'kept' | 'gave' | 'change' | 'again' | 'left'; /** What was chosen, or asked for. */ what?: string; by: string; provider: Provider | 'app'; why: string; /** The version it approved. */ n?: number | undefined };

export type RevisionDecision = 'open' | 'addressed' | 'deferred' | 'rejected';
export type RevisionItem = { text: string; decision: RevisionDecision };
export type Version = {
  panel?: PanelReply[];
  items?: RevisionItem[];
  subject?: string;
  carry?: string[];
  n: number;
  sha: string;
  at: string;
  by: Maker;
  model?: string;
  /** Fingerprint of the text taken from a PDF you provided. Agents read that text. */
  text?: string;
  /** Fingerprint of the PDF made from a LaTeX document. */
  pdf?: string;
  /** Fingerprints of the programs, figures and results of an analysis. */
  files?: Record<string, string>;
  /** The version of each input it was made from. */
  from: Record<string, number>;
  /** Newer versions of its inputs that it still fits, as the person decided. from keeps what it was really made from. */
  fits?: Record<string, number>;
  /** Which entries in from were feedback from earlier rounds. */
  feedback?: string[];
  /** Fingerprint of the step's instructions when it was made. */
  rules: string;
  /** The same without its checks, so that new checks can be tried on this version. */
  core?: string;
  results: Result[];
  /** The skill it was made with. */
  skill?: SkillRef;
  /** Why it was accepted although a check failed. */
  override?: string;
  /** An AI approved it in your place. */
  decided?: Decider;
  /** Accepted because no check failed and nothing was left unchecked, as you had set. */
  auto?: boolean;
  /** Instructions applied to this version, including one-time requests. */
  wishes?: string[];
  /** Sentences the checker found no source for. Missing if nobody looked. */
  unsupported?: string[];
  votes?: Vote[];
  given?: Given;
  /** What its author wanted to tell you. It is not part of the document. */
  remarks?: string;
  /** Which version of the other project it is a copy of. */
  origin?: number;
};

/** What one model was asked for in a brainstorm, and what came back. Saved as it arrives, so only what is missing has to be asked for again. */
export type Reply = { assigned?: Choice; choice: Choice; asked: number; state: 'asked' | 'here' | 'failed'; /** Why it did not answer, or not in full. */ problem?: string; question: string; finding: string; ideas: { by?: string; name: string; what: string; good: string; risk: string }[] };

/** Where a program should run, as the person says it. */
export type There = { /** The name they use with ssh. */ host: string; slurm: boolean; /** Settings for Slurm, one on each line. */ options: string; /** What has to be done there first, as lines for a shell. */ setup: string; folder: string };
/** A run on a computer the person reaches with ssh. The id is chosen here, before anything is sent, and never changes. */
export type Job = There & { id: string; /** What exactly was sent. */ order: string; at: string; state: 'sending' | 'waiting' | 'running' | 'ended'; failed?: boolean | undefined; /** Its number in Slurm, or of the process. */ job?: string; note: string; /** When it was last looked at. */ seen?: string; /** The end of what it printed. */ said?: string; missed?: number | undefined };

/** What one model is doing for a step, written down when it is asked and when it has answered. Everything the window says about who does what comes from this. */
export type Doing = { model: string; name: string; provider: Provider; /** For example "writing Report". */ what: string; at: string; lastEvent?: string; /** Why its program has to try again, in its own words. */ trouble?: string; /** Bytes sent and received so far, and when that last grew. */ moved?: { sent: number; got: number; at: string }; end?: 'done' | 'failed' };
/** What a model said it would choose. A preference, not a claim about the subject. */
export type Vote = { model: string; name: string; /** The letter of the option. */ pick: string; why: string; at: string };
/** What the checker was given, so that anyone can see how far its judgment reaches. */
export type Given = { name: string; files: string[]; /** Pages it could see, of all. */ pages: number; of: number; /** It could compare with an earlier version. */ before?: boolean };

/** An earlier try that something else took the place of. Its text, its checks and what was said about it are kept. */
export type Try = { items?: RevisionItem[]; wishes?: string[]; carry?: string[]; panel?: PanelReply[]; replies?: Reply[]; attempt: string; no: number; at: string; model: string; /** The version it was meant to become. */ to: number; why: 'corrected' | 'set-aside' | 'replaced' | 'failed' | 'stopped'; /** Why the person set it aside, or what they asked to change. */ said?: string; sha?: string; from?: Record<string, number>; feedback?: string[]; given?: Given; results: Result[]; unsupported?: string[] };

/** A potential inconsistency detected between a targeted revision and the unchanged rest of the document. */
export type ConsistencyConflict = { kind: 'stale-number' | 'broken-ref' | 'title-mismatch' | 'semantic'; location: string; detail: string; excerpt?: string };

/** Result returned by user-directed Paper/Slides ZIP export. */
export type ExportSummary = { canceled?: boolean; path?: string; included: string[]; missing: string[]; unsupported: string[] };

/** Normalized 0..1 visual box on a rendered slide/page for marked revision. */
export type RegionBox = { x: number; y: number; w: number; h: number };
/** A user-marked passage or visual region for strictly bounded revision. */
export type RevisionTarget = {
  kind: 'passage' | 'region';
  page?: number;
  label?: string;
  quote?: string;
  /** Verbatim source slice (e.g. raw LaTeX block from Evidence) when available for exact matching. */
  rawQuote?: string;
  region?: RegionBox;
  version: number | 'draft';
};

export type PanelInput = { file: string; version: number; bytes: number; sha: string };
export type PanelReply = { assigned?: Choice; inputs?: PanelInput[]; issue?: string; choice: Choice; report: string; attempt: string };
export type Attempt = {
  items?: RevisionItem[];
  manual?: true;
  subject?: string;
  once?: string;
  panel?: PanelReply[];
  /** The user explicitly asked to pass these instructions to subsequent writers. */
  carry?: string[];
  id: string;
  step: string;
  state: 'working' | 'checking' | 'ready' | 'stopped' | 'failed';
  startedAt: string;
  endedAt?: string;
  tryNo: number;
  /** When this try began, and how many minutes it may take. */
  clock?: { at: string; minutes: number };
  /** The attempt whose last finished draft this one goes on from. */
  after?: string;
  from: Record<string, number>;
  feedback?: string[];
  rules: string;
  worker: Choice;
  checker?: Choice;
  third?: Choice;
  reviewers?: Choice[];
  skill?: SkillRef;
  wishes?: string[];
  /** It started from the text that was there, to change only what you asked for. */
  revised?: true;
  /** The later document in which this was decided. What was made from this one stays approved. */
  later?: string;
  /** It started from the approved text, because only these inputs changed since. */
  updates?: string[];
  /** The program that was approved did not fit the new data and was changed. */
  reprogrammed?: boolean;
  /** Strict marked-revision target when the user marked a specific passage or slide region. */
  target?: { spec: RevisionTarget; comment: string };
  /** Potential inconsistencies between a targeted revision and the unchanged rest of the document (never auto-rewritten). */
  conflicts?: ConsistencyConflict[];
  /** Nothing is written: the approved version meets new checks. */
  recheck?: true;
  /** Nothing is written: re-runs checks and review on a preserved draft or set-aside try. */
  reviewOnly?: true;
  unsupported?: string[];
  /** What its author wanted to tell you. It is not part of the document. */
  remarks?: string;
  votes?: Vote[];
  given?: Given;
  /** The latest thing each model did for it. */
  doing?: Doing[];
  results: Result[];
  /** The answers to a brainstorm, one for each model. */
  replies?: Reply[];
  /** Fingerprint of what a search brought, saved before anyone chose from it. */
  looked?: string;
  /** You went on with fewer ideas than were asked for. */
  enough?: true;
  sha?: string;
  /** Fingerprint of the PDF made from the draft. */
  pdf?: string;
  files?: Record<string, string>;
  /** One plain sentence about what is happening or what went wrong. */
  note: string;
};

/** What a claim rests on. These are kinds of evidence, not a ladder. */
export type Mark = { /** Keep different units, entities and percentage bases separate in review. */ scope?: string; /** Zero-based positions among identical numbers in this block. */ occurrences?: number[]; /** A review prompt, never proof of the value. */ reviewAs?: 'Assumption' | 'Allocation'; kind: 'computed' | 'sourced' | 'reviewed' | 'judged' | 'unverified'; /** The number or the words it is about. */ words: string; says: string; /** Where it came from, one step after another, back to the beginning. */ chain: { step: string; says: string }[] };
export type Evidence = { chosen?: string; blocks: { option?: string; text: string; page?: number; /** Exact verbatim source block when directly mappable (e.g. raw LaTeX paragraph or table). */ raw?: string; marks: Mark[] }[]; /** Who looked for claims without a source. */ reader?: string; /** What stands behind it although not everything passed. */ behind: { step: string; says: string }[] };

export type Event = { call?: import('./usage.ts').StepCall; at: string; who: Maker | 'app'; what: string };

/** Where the person put each step on the map, as parts of its width and height from 0 to 1. h: the height of the map in units of the drawing. many: names are small, as they were when the first step was moved. */
export type Places = { h: number; many?: true; at: Record<string, { x: number; y: number }> };
/** An observation about a saved result, kept apart from the agent's inputs. */
export type RoundNote = { step: string; version: number; text: string; decision: 'open' | 'continue' | 'stop' };
export type Project = {
  roundNotes?: RoundNote[];
  /** Missing while Trellis places the steps by itself. */
  places?: Places;
  format: 1;
  /** Its files lie in one folder for each kind. Projects from before that keep theirs side by side until the person moves them. */
  grouped?: true;
  /** Copies of papers from approved lists of sources, in the folder papers. */
  papers?: { of: string; file: string; cautions?: string[] }[];
  id: string;
  name: string;
  createdAt: string;
  steps: Step[];
  versions: Record<string, Version[]>;
  /** The latest attempt of each step. */
  attempts: Record<string, Attempt>;
  /** Earlier tries of each step, the oldest first. */
  tries?: Record<string, Try[]>;
  /** The latest run of each step on another computer. */
  jobs?: Record<string, Job>;
  events: Event[];
  /** Steps taken out of the plan. Their versions are kept, and they can be put back. */
  removed: Step[];
  chat: Message[];
  /** What you asked for beyond a step's description. Every later run is told, until you take it back. */
  wishes?: Record<string, string[]>;
  /** Why you set drafts aside. The next tries are told. */
  lessons?: Record<string, string[]>;
  /** Who coordinates this project. */
  coordinator?: Choice;
  /** You let an AI make every decision. by: the models that can, the first of another company than the author. */
  pilot?: { by: Choice[]; since: string };
  /** You are asked only at the decisions that matter, and wherever something is open. Neither this nor pilot: you approve every step. */
  keys?: true;
  /** Everything that was decided in your place, the oldest first. It stays when you decide yourself again. */
  decisions?: Decision[];
};

export type StepState = 'waiting' | 'working' | 'checking' | 'needs-you' | 'accepted' | 'out-of-date' | 'stopped' | 'failed' | /** You provide it, and it is needed now. */ 'your-turn' | /** Its program runs on another computer of yours. */ 'away';
export type Outside = 'edited' | 'missing';
/** Counts of unverified claims in a finished step, by unit. */
export type FlagCounts = { unavailable?: true; conflicts?: number; assumptions?: number; sentences: number; numbers: number; quotes: number; total: number };
/** What the window shows about one project. */
export type BudgetDetail = { summary: string; verified: number; rows: { line: string; kind: string; group?: string; value?: number; source?: { id: string; version: number; file: string; excerpt: string } }[] };
/** What the approved checklist explicitly reports. Approval never grants permission to submit. */
export type SubmissionReview = {
  step: string;
  version: number;
  blocked: boolean;
  blockers: { issue: string; owner: string; evidence: string }[];
};
export type FolderReview = {
  token: string;
  reason: string;
  files: { name: string; source: boolean; missing: boolean; before?: string; after?: string }[];
};
export type ProjectView = { inputSizes?: Record<string, number>; /** Out of date only because an input has a newer version, so the person can keep them as they are. */ fitting?: string[]; /** For each step, the limits in pages that a table in its files states. */ limits?: Record<string, string>; folderEdits?: Record<string, number[]>; submission?: SubmissionReview; budgets?: Record<string, BudgetDetail>; reusable?: Record<string, string[]>; reviewNotes?: Record<string, string[]>; draftFlags?: Record<string, FlagCounts>; folder: string; project: Project; states: Record<string, StepState>; outside: Record<string, Outside>; /** Approved, but with changed checks that can be tried on it. */ tryable: string[]; /** Stopped, with a finished draft that the next run goes on from. */ kept: string[]; /** Steps whose approved program runs on your own hardware. */ apart: string[]; /** Steps that will start by themselves when what they use is ready. */ queued: string[]; /** The work goes on without you: what waits is decided by an AI. */ flying: boolean; /** What an AI is deciding now. No step means the plan. */ deciding: { step: string | null; name: string } | null; /** What the coordinator is doing now. */ thinking: string | null; /** Items from other projects that have a newer version there, and which one. */ offers: Record<string, number>; /** Unverified claim counts per approved step (sentences, numbers, quotes). */ flags?: Record<string, FlagCounts> };
/** The conversation about all projects. */
export type Talk = { chat: Message[]; thinking: string | null };
/** The models you want for new projects and steps. */
export type Usual = { coordinator: Choice; worker: Choice; checker: Choice };
/** One of your projects. Without a view, the note says why it cannot be shown. */
export type Card = { folder: string; name: string; view: ProjectView | null; note: string };

/** What the person fills in to start a project. */
export type ReviewLevel = 'basic' | 'standard' | 'rigorous';
export type NewProject = { folder: string; name: string; question: string; files: string[]; coordinator: Choice };

export type Model = { id: string; name: string; /** What its maker says it is for. */ about?: string; efforts: string[]; effort: string };
/** How much is left of each allowance, in percent, the longest last. Empty if the agent did not say. minutes is how long it lasts before it starts again. */
export type Allowance = { /** What it is, if its length does not say it. */ of?: string; minutes: number; left: number; until: string }[];
/** Where projects are kept, and the ones opened on this computer. */
export type Folders = { home: string; projects: { folder: string; name: string; there: boolean }[] };
/** Whether an agent can be used now, and the exact models this person's sign-in offers. */
export type AgentInfo = { provider: Provider; /** The name of a connection. */ name?: string; ok: boolean; note: string; models: Model[]; /** The account, in the words of the program. */ who?: string; signedOut?: boolean; /** The program is not installed. */ missing?: boolean; at?: SignedAt; /** While disconnected: the account this computer is signed in to, if any. */ there?: string | null };
/** A service to connect. address: the whole address of your own service, or the AWS region for Bedrock. */
export type NewConnection = { kind: 'openrouter' | 'grok' | 'kimi' | 'opencode' | 'bedrock' | 'custom'; key: string; name?: string; address?: string };
/** The sign-in an agent uses: the one this computer has, one made in Trellis, or none, because it was disconnected. */
export type SignedAt = 'computer' | 'own' | 'off';
/** A sign-in that is open. page: the browser has it. code: a code from the page can be pasted. */
export type Signing = { provider: Provider; page: boolean; code: boolean };

/** The eight things that must be ready, one for each strand of the logo. */
export const PARTS = ['folder', 'claude', 'files', 'codex', 'history', 'limits', 'settings', 'computer'] as const;
export type Part = (typeof PARTS)[number];
export type Ready = { part: Part; ok: boolean; note: string; /** You chose this, so the app opens without asking. */ chosen?: boolean };

// An installed companion can be newer than its Mac host.
export type Start = { workflowLoops?: boolean; view: ProjectView | null; agents: AgentInfo[]; /** The last project's folder, if it is no longer there. */ lost: string | null };

export type DeviceRoute = 'network' | 'tailscale';
export type DeviceKind = 'phone' | 'tablet' | 'computer';
export type DeviceClient = 'browser' | 'ios';
export type DeviceInfo = {
  id: string; name: string; added: string; seen: string; online: boolean; paused: boolean;
  client: DeviceClient; kind: DeviceKind; lastRoute?: DeviceRoute; activeRoutes: DeviceRoute[];
};
export type DeviceLink = {
  client: DeviceClient; code: string; until: number;
  ways: { how: DeviceRoute; url: string; alternatives: string[]; qr: string; opened: boolean }[];
  invitation?: { url: string; qr: string };
};
export type DevicesView = {
  list: DeviceInfo[]; link: DeviceLink | null;
  routes: { how: DeviceRoute; address: string; listening: boolean }[];
  tailscale: { state: 'missing' | 'off' | 'starting' | 'sign-in' | 'approval' | 'on' | 'problem'; /** Its sign-in page can be opened. */ page: boolean; name: string; address: string; account: string; note: string }; problem: string };

/** Everything the window can ask the app to do. */
export type InputPick = { file: string; error?: string; pages?: number };
export type Api = {
  pickBatch(): Promise<InputPick[]>;
  selectPages(file: string, first: number, last: number): Promise<string>;
  start(): Promise<Start>;
  agents(): Promise<AgentInfo[]>;
  /** Signs in with the agent's own page, or uses the sign-in this computer has. Ends when that is done or canceled. */
  connect(provider: Provider, how: 'sign-in' | 'computer'): Promise<AgentInfo[]>;
  /** Stops its work and no longer uses it. A sign-in made in Trellis is signed out, the one of this computer is left alone. */
  disconnect(provider: Provider): Promise<AgentInfo[]>;
  /** Connects a service with your key, or by signing in on its page if there is no key. The key is never given back. */
  connectService(x: NewConnection | null): Promise<AgentInfo[]>;
  /** Every model a connected service offers, and the ones to use. Returns why any of them could not be used. */
  offered(provider: Provider): Promise<Model[]>;
  chooseModels(provider: Provider, ids: string[]): Promise<{ agents: AgentInfo[]; failed: string[] }>;
  /** Opens the page where a service gives you a key. */
  keyPage(kind: string): Promise<void>;
  devices(): Promise<DevicesView>;
  /** Makes a link and a code that add one device. */
  addDevice(client?: DeviceClient): Promise<DevicesView>;
  editDevice(id: string, change: { name: string } | { paused: boolean }): Promise<void>;
  stopLink(): Promise<void>;
  removeDevice(id: string): Promise<void>;
  /** Trellis's own device in the person's Tailscale network. */
  tailscale(what: 'on' | 'off' | 'sign-in' | 'sign-out'): Promise<void>;
  signPage(): Promise<void>;
  signCode(text: string): Promise<void>;
  signCancel(): Promise<void>;
  pickFolder(): Promise<string | null>;
  pickFiles(): Promise<string[]>;
  /** Names the project after your question, and makes its folder unless you chose one. Then the coordinator plans it, or the ready-made plan with this id is proposed. */
  create(input: Omit<NewProject, 'folder' | 'name'> & { folder?: string }, how: string, /** An AI makes every decision, or you make only the key ones. */ pilot?: boolean | 'keys', review?: ReviewLevel): Promise<ProjectView>;
  /** Gives an item you were asked for: a file, or what you wrote. Without text, a window to choose the file opens. For a step that runs a program, the file is the results you bring from your own hardware. */
  give(id: string, text: string | null, file?: string): Promise<void>;
  /** Saves a folder with the approved program and everything it needs to run on another computer. */
  kit(id: string): Promise<void>;
  /** Sends the approved program to a computer you reach with ssh, and starts it there. */
  sendJob(id: string, there: There): Promise<void>;
  /** Looks now how it is doing. */
  lookJob(id: string): Promise<void>;
  stopJob(id: string): Promise<void>;
  /** Sends an approved program that stopped with an error back to its author, and runs the corrected one once you approve it. */
  correct(id: string): Promise<void>;
  /** Goes on with the ideas that are there, although a model proposed fewer than it was asked for, or none. */
  finishVoting(id: string, attempt: string): Promise<void>;
  enough(id: string): Promise<void>;
  /** Gives a step at work 30 more minutes for this try. */
  moreTime(id: string): Promise<void>;
  /** An earlier try, and what took its place. after is null if nothing has yet. */
  tried(id: string, which: number): Promise<{ before: string; after: string | null; by: string }>;
  /** Tries changed checks on the approved version. */
  recheck(id: string): Promise<void>;
  /** Re-runs only checks and model review on the current draft or a saved try without regenerating the draft. */
  retryReview(id: string, which?: number): Promise<void>;
  /** Applies step or coordinator model changes to a named project folder. */
  changeIn(folder: string, changes: Change[], coordinator?: Choice, unstartedOnly?: boolean): Promise<void>;
  unlock(id: string, why: string): Promise<void>;
  openProject(): Promise<ProjectView | null>;
  /** Every project opened on this computer, the newest first. */
  all(): Promise<Card[]>;
  /** The conversation about all projects. It can suggest, and only settle, a click, makes a suggestion real. */
  overall(): Promise<Talk>;
  ask(text: string): Promise<void>;
  quiet(): Promise<void>;
  settle(message: string, which: number, yes: boolean): Promise<void>;
  /** Copies a result of another project into this one, now or when it is ready. */
  bringIn(folder: string, step: string): Promise<void>;
  /** Takes the newer version of such a result, or stays with the one that is here. */
  renew(id: string, n: number): Promise<void>;
  keepLinked(id: string): Promise<void>;
  /** What it was made from has changed, and the approved version stays as it is. */
  stillFits(id: string): Promise<void>;
  /** Puts a decision of this document into documents before it. */
  align(id: string, wish: string, ids: string[]): Promise<void>;
  /** Starts these steps, or everything not finished. Each begins when what it uses is ready. */
  retryPanelist(id: string, attempt: string, index: number): Promise<void>;
  markRevision(id: string, attempt: string, index: number, decision: RevisionDecision): Promise<void>;
  startRound(panel: string, document: string, version: number, follow: string[]): Promise<void>;
  go(ids: string[] | null): Promise<void>;
  /** Stops one step, or everything. */
  stop(id: string | null): Promise<void>;
  /** For a list of sources, keep names the ones you want. */
  approve(id: string, sha: string, reason: string, keep: string[] | null): Promise<void>;
  /** Opens the page of a source in your browser. */
  visit(id: string, which: number | 'draft', key: string): Promise<string | void>;
  /** Tries to add the full text of an approved source to the project. */
  paper(id: string, key: string, readers?: string[], version?: number): Promise<void>;
  correctSource(id: string, version: number | 'draft', key: string, details: { title: string; year: string; authors: string; venue: string; doi: string }): Promise<void>;
  /** Adds a source by its DOI or its address to a list, or to the draft of one. A program looks up the details. */
  addSource(id: string, which: number | 'draft', what: string): Promise<void>;
  /** Looks up volume, issue, pages and authors that an earlier list lacks. */
  completeList(id: string, which: number | 'draft'): Promise<void>;
  /** Takes another option of a choice that is approved already. */
  repick(id: string, version: number, pick: string, added: string): Promise<void>;
  /** The reason may be empty. */
  discard(id: string, why: string): Promise<void>;
  /** Takes back something later runs would be told. */
  untell(id: string, words: string): Promise<void>;
  /** Asks the agent to change what it wrote, optionally strictly bounded to a marked passage or slide region. */
  revise(id: string, wish: string, target?: RevisionTarget, carry?: string, standing?: boolean): Promise<void>;
  /** Saves direct user edits to an AI-designed editable slide deck as a new version (preserving prior versions). */
  saveDeck(id: string, deckJson: string, expected: string): Promise<void>;
  /** Exports available original sources and dependencies for Paper or Slides as a user-directed ZIP archive. */
  exportFiles(id: string, which: number | 'draft', firstReference?: number): Promise<ExportSummary>;
  /** Without names, a window to choose them opens. */
  addFiles(files?: string[]): Promise<string[]>;
  /** Fetches a public document and adds the whole of it to the project, like a file you chose. */
  addPage(url: string): Promise<string[]>;
  change(changes: Change[]): Promise<void>;
  returnStep(id: string): Promise<void>;
  /** Looks for free copies of the papers in an approved list, and keeps them in the project folder. */
  copies(id: string): Promise<void>;
  /** Puts the files of a project from before there were folders into folders. */
  group(): Promise<void>;
  say(text: string, about: string | null): Promise<void>;
  hush(): Promise<void>;
  decide(message: string, answer: 'approve' | 'start' | 'no'): Promise<void>;
  /** Changes a plan that is only proposed. Nothing else happens until you approve it. */
  amend(message: string, changes: Change[]): Promise<void>;
  coordinator(choice: Choice): Promise<void>;
  /** Lets an AI make every decision and starts the work, or takes the decisions back. */
  pilot(on: boolean | 'keys'): Promise<void>;
  useMine(id: string): Promise<void>;
  /** Changes a text you provided, such as the question. It becomes the next version. */
  rewrite(id: string, text: string): Promise<void>;
  /** Pulls relevant details from any website links in draft text for a user-provided step card without saving yet. */
  fetchLinks(id: string, text: string): Promise<{ text: string; count: number; warnings: string[] }>;
  /** Pulls or refreshes relevant details from website links already saved in a user-provided step card and saves a new version. */
  enhanceStep(id: string): Promise<{ count: number; warnings: string[] }>;
  /** Where the steps stand on the map. Null lets Trellis place them again. */
  arrange(places: Places | null, message?: string): Promise<void>;
  /** Does again everything that was made from an older version of this item. With words, the coordinator is first asked whether the plan still fits. */
  restart(id: string, words: string | null): Promise<void>;
  putBack(id: string): Promise<void>;
  restore(id: string, n: number): Promise<void>;
  saveRoundNote(project: string, note: RoundNote, previous: RoundNote | null): Promise<void>;
  /** A saved version, the current draft, or the file as it is in the folder now. */
  read(id: string, which: number | 'draft' | 'folder' | 'newer'): Promise<string>;
  /** The pages, if this item has any. */
  /** What each paragraph rests on. Nothing for a file you provided or a list of sources. */
  evidence(id: string, which: number | 'draft'): Promise<Evidence | null>;
  pages(id: string, which: number | 'draft'): Promise<Uint8Array | null>;
  /** Rendered PNG images of each page of a slide deck for scroll-synchronized viewing. */
  slideImages(id: string, which: number | 'draft'): Promise<Uint8Array[]>;
  /** The programs and figures of an analysis. */
  files(id: string, which: number | 'draft'): Promise<Record<string, Uint8Array>>;
  /** Every skill that can be chosen. */
  skills(): Promise<Skill[]>;
  /** The copy this project keeps. */
  pinned(sha: string): Promise<Skill>;
  /** Adds one from a folder you choose, or renews it. */
  addSkill(): Promise<Skill | null>;
  /** The skills at an address on GitHub, to read before one is added. */
  lookSkills(address: string): Promise<Skill[]>;
  /** Adds one that was just looked at, or puts back one that came with Trellis. */
  keepSkill(id: string): Promise<Skill>;
  /** Gets the newest version from GitHub. Null if it has not changed. */
  renewSkill(id: string): Promise<Skill | null>;
  dropSkill(id: string): Promise<void>;
  /** Skills that came with Trellis and were taken out. */
  spareSkills(): Promise<Skill[]>;
  /** Opens the page on GitHub that a skill is from, at the same version. */
  skillPage(sha: string): Promise<string | void>;
  /** Asks a model which skill fits. It sees the step's description and the list of skills, never your files. */
  advise(name: string, goal: string, format: StepSettings['format']): Promise<Advice>;
  /** What each agent says is left of your allowance. */
  allowance(): Promise<Partial<Record<Provider, Allowance>>>;
  /** The models for new work, as you chose them. What you did not choose is left out. */
  usual(): Promise<Partial<Usual>>;
  setUsual(x: Usual): Promise<void>;
  folders(): Promise<Folders>;
  /** Asks where new projects should be saved. */
  setHome(): Promise<void>;
  /** These three take only a folder from the list of your projects. */
  openAt(folder: string): Promise<ProjectView>;
  renameProject(folder: string, name: string): Promise<string>;
  showProject(folder: string): Promise<void>;
  /** What is in the folder that does not belong to the project, and why it cannot be removed now, if so. */
  leaving(folder: string): Promise<{ there: boolean; others: string[]; problem: string }>;
  /** Takes a project off Trellis. Its folder stays, unless you also want it in the Trash. */
  forget(folder: string, trash?: boolean): Promise<void>;
  /** How large everything in the window is. */
  size(times: number): Promise<void>;
  /** The language that agents write to the person in. */
  language(tag: string): Promise<void>;
  look(): Promise<ProjectView | null>;
  show(id: string | null, version?: number): Promise<void>;
  folderReview(id: string, version: number): Promise<FolderReview>;
  saveFolderEdits(id: string, version: number, token: string): Promise<void>;
  restoreFolder(id: string, version: number, token: string): Promise<void>;
  /** Makes a step from the person's own words, or changes the one that is given. Only a suggestion comes back. id: the step is in the plan already. */
  draft(words: string, now: { id?: string; set: StepSettings; uses: string[] } | null, using?: string): Promise<Draft>;
  /** Asks macOS for the microphone, the first time with its own question. False if the person has turned it off. */
  microphone(): Promise<boolean>;
  microphoneSettings(): Promise<void>;
  /** Whether speech can be turned into text here. get: download the speech model. */
  voice(get?: boolean): Promise<VoiceView>;
  /** What was said, as text. sound: 16 kHz, one channel. It is recognized on this computer and never saved. */
  hear(sound: Float32Array): Promise<string>;
  /** Current Trellis app version and installation method (no network request). */
  updateInfo(): Promise<UpdateInfo>;
  /** User-initiated check against Trellisatelier/trellis GitHub Releases. */
  checkUpdates(): Promise<UpdateCheckResult>;
  /** Downloads the latest signed & notarized update and automatically installs and restarts Trellis. */
  installUpdate(): Promise<UpdateInstallState>;
  /** Current download/install progress for an in-progress automatic update. */
  updateProgress(): Promise<UpdateInstallState>;
  /** Opens a strictly validated Trellisatelier release or Homebrew tap page in the user's browser. */
  openUpdatePage(url: string): Promise<void>;
};

export type InstallMethod = 'homebrew' | 'homebrew-likely' | 'dmg' | 'source';
export type UpdateInstallState = {
  state: 'idle' | 'downloading' | 'installing' | 'error';
  percent: number;
  message: string;
};
export type UpdateInfo = {
  currentVersion: string;
  installMethod: InstallMethod;
  releasesUrl: string;
  homebrewTapUrl: string;
  upgradeCommand: string;
  autoInstallSupported: boolean;
};
export type ReleaseSummary = {
  version: string;
  tag: string;
  name: string;
  publishedAt: string;
  url: string;
  highlights: string[];
  dmgAsset: { name: string; url: string; size: number; sha256?: string } | null;
  adhocNotice: boolean;
};
export type UpdateCheckResult = {
  status: 'up-to-date' | 'update-available' | 'offline' | 'error';
  currentVersion: string;
  installMethod: InstallMethod;
  checkedAt: string;
  latest: ReleaseSummary | null;
  message: string;
  releasesUrl: string;
  homebrewTapUrl: string;
};

/** The speech model. part: how much of it is downloaded, from 0 to 1. */
export type VoiceView = { state: 'ready' | 'missing' | 'getting' | 'cannot'; part: number; bytes: number; problem: string };

/** The other project's name, to use inside a sentence. */
export const origin = (s: Step) => s.link!.name.replace(/[.?!\s]+$/, '');
