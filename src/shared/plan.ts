// The rules for changing a plan. The window uses them to preview a change, and the engine to make it.
import { isSlideDeck, isTex, Plain, type Attempt, type StepState, type Project, type Result, type AgentInfo, type Allowance, type Card, type Change, type Choice, type FlagCounts, type ProjectView, type Limit, type Section, type Share, type Step, type StepSettings, type Try, type Usual } from './types.ts';
import { DECK_VALID } from './slides.ts';
import { leads, maker, single } from './who.ts';

export const QUOTES = 'Every quote matches its source', PDF_MADE = 'The PDF can be made', REFERENCES = 'Every reference is in your files', SOURCES = 'Every source was looked up by a program', RAN = 'The program runs, and gives the same numbers twice', RECOMPUTED = 'A second program gets the same numbers', NUMBERS = 'Every number agrees with what was calculated', MEANT = 'Every number is said of the right thing', PARTS_THERE = 'Every part of its page is there', READS = 'Python can read the program', STAGED = 'Every line of code belongs to a described stage', DESCRIBED = 'Each stage does what its description says', COVERED = 'Every part of the plan is in a stage', PROPOSED = 'Every model proposed its ideas', REVIEWED = 'Every reviewer gave a review', ALLOWED = 'It asks for nothing that a program here may not do', BROUGHT = 'The results come from the program you approved', LOOKS = 'The pages look right', PRIVATE = 'No notes from the review are in the text';
/** What the checker of a program is always asked: the person reads the descriptions in place of the code. */
export const ofStages = (s: Step, steps: Step[]) => (s.codes ? [DESCRIBED, ...(steps.some((x) => x.lock && s.needs.includes(x.id)) ? [COVERED] : [])] : []);
/** What a program checks, whatever else is asked. A document made from an analysis also has its numbers compared. */
export const byProgram = (format: StepSettings['format'], numbers = false, limit?: Limit | null, page?: Section[] | null, /** A second agent checks it. */ second = true) => [...(format === 'you' ? [] : checkedAlways(format, numbers).filter((c) => second || c !== RECOMPUTED)), ...(format === 'md' && page?.length ? [PARTS_THERE] : []), ...(limit ? [atMost(limit)] : [])];
export const atMost = (l: Limit) => `At most ${l.most} ${l.most === 1 ? l.of.slice(0, -1) : l.of}${l.bare ? ', not counting the references' : ''}`;

const WORDS_FOR = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'], N = `(\\d[\\d,]*|single|${WORDS_FOR.join('|')})`;
const LIMITS = [`(?:at most|up to|(?:no|not) (?:more|longer) than|a? ?maximum(?: length)?(?: of)?|max\\.?|under|below|within|(?:less|fewer) than|exactly|limit(?:ed)?(?: \\w+){0,3}? to|in|on|to)(?: only| just)? ${N} (page|word|slide)s?\\b`, `\\b${N}[- ](page|word|slide)\\b(?! (?:number|break))`, `\\b${N} (page|word|slide)s (?:long|max\\b|maximum|at most|or (?:less|fewer)|in total)`].map((r) => new RegExp(r, 'gi'));
/** These words say that only a part of the document is meant. */
const PART = /\b(abstract|introduction|sections?|paragraphs?|captions?|titles?|conclusions?|discussion|methods?|background|related work|appendix|appendices|figures?|tables?|notes?|summary|each|every|per)\b/i;
/** Unless the text begins with it, such as "Write a note of at most one page": then it is the document itself. */
const WHOLE = /^\s*(?:(?:please )?(?:write|draft|make|prepare|create|give)\s+)?(?:(?:me|an?|the)\s+){0,2}(?:[\w-]+\s+){0,2}?(?:notes?|summary)\b/i;
/** A limit on length that a text states, such as "a two-page paper" or "keep it under 500 words", and the words it stands in.
 * ponytail: English only, and one limit for the whole document; a limit in other words is still judged by the checker */
export function limitIn(text: string, kind: 'md' | 'tex' | 'deck', name = ''): { limit: Limit; says: string } | undefined {
  let found: { limit: Limit; says: string } | undefined; const bare = /\b(?:without|excluding|except(?: for)?|plus|not (?:counting|including)|(?:does|do) not (?:count|include))\s+(?:the\s+|any\s+)?(?:list of\s+)?(?:references|bibliography)\b|\breferences (?:do not count|are not counted|excluded)\b/i.test(text);
  for (const [i, says] of text.replace(/\b(max)\./gi, '$1').split(/[.,](?!\d)|[;:()\n]|\bwith\b|\band\b/i).entries()) {
    if (/\b(?:at least|minimum|about|around|roughly|approximately|(?<!no |not )(?:more|longer) than)\b|~\s*\d/i.test(says)) continue;
    const part = PART.exec(i ? says : says.replace(WHOLE, ''))?.[1]; if (part && !name.toLowerCase().includes(part.toLowerCase())) continue;
    for (const m of [...LIMITS, ...(kind === 'deck' ? [new RegExp(`\\b${N} (slide)s\\b`, 'gi')] : [])].flatMap((r) => [...says.matchAll(r)])) {
      const n = m[1]!.toLowerCase() === 'single' ? 1 : WORDS_FOR.indexOf(m[1]!.toLowerCase()) + 1 || Number(m[1]!.replace(/,/g, '')), unit = m[2]!.toLowerCase(), most = /(?:less|fewer) than/i.test(m[0]) ? n - 1 : n;
      if (most > 0 && (unit === 'slide' ? kind === 'deck' : unit === 'word' ? kind !== 'deck' && most >= 20 : kind === 'tex' || (kind === 'deck' && !/\b(?:paper|report|article|document|proposal|manuscript)\b/i.test(says)))) { found = { limit: { of: unit === 'word' ? 'words' : 'pages', most, ...(bare && unit === 'page' ? { bare } : {}) }, says }; break; }
    }
  }
  return found;
}
/** The limit that holds for a step: the last one the person asked for, else the one that was set, else one in what the step should do, else one in the question of the project if it is about this document. */
export function limitOf(s: Step, steps: Step[], wishes: string[] = [], question = ''): Limit | undefined {
  if (s.kind !== 'agent' || s.finds || s.runs || s.codes || s.picks || s.reviews) return s.limit;
  const kind = s.slides ? 'deck' : isTex(s.file) ? 'tex' : 'md', of = (t: string) => limitIn(t, kind, s.name), asked = wishes.toReversed().map(of).find(Boolean)?.limit; if (asked) return asked;
  const goal = of(s.goal ?? ''); if (s.limit) return s.limit.of === 'pages' && /\b(?:without|excluding|not (?:counting|including)) (?:the )?(?:references|bibliography)\b/i.test(s.goal ?? '') ? { ...s.limit, bare: true } : s.limit;
  if (goal) return goal.limit;
  const q = kind === 'md' ? undefined : of(question), papers = steps.filter((x) => x.kind === 'agent' && isTex(x.file) && !x.slides);
  if (!q || q.limit.of === 'words') return undefined;
  return (kind === 'deck' ? /slide/i.test(q.says) : papers.every((x) => x === s || x.needs.includes(s.id) || s.needs.includes(x.id)) /* the only one, or a draft and its revision */ || q.says.toLowerCase().includes(s.name.toLowerCase())) ? q.limit : undefined;
}
const checkedAlways = (format: StepSettings['format'], numbers: boolean) => (format === 'run' ? [RAN, RECOMPUTED, NUMBERS, MEANT, QUOTES] : numbers && format !== 'src' && format !== 'code' && format !== 'review' ? [...always(format), NUMBERS, MEANT] : always(format));
const always = (format: StepSettings['format']) => (format === 'tex' || format === 'deck' ? [PDF_MADE, QUOTES, REFERENCES] : format === 'slides' ? [DECK_VALID, QUOTES] : format === 'src' ? [SOURCES] : format === 'code' ? [READS, STAGED] : format === 'review' ? [REVIEWED, QUOTES] : [QUOTES]);

export type Verdict = 'passed' | 'failed' | 'partly' | 'unchecked';
export const VERDICTS: Record<Verdict, string> = { passed: 'Passed', failed: 'Failed', partly: 'Partially verified', unchecked: 'Not checked' };
/** The one place that says how a check came out. A check that compared nothing never counts as passed. */
export const verdict = (r: Result): Verdict => (!r.pass ? 'failed' : r.seen ? (!r.seen.compared ? 'unchecked' : r.seen.compared < r.seen.of ? 'partly' : 'passed') : /nothing to compare|no number that could be compared/.test(r.reason) ? 'unchecked' : 'passed'); // the words of results saved before there were counts
/** Something was there to compare, and at least a part of it was not. */
export const open = (r: Result) => r.pass && !!r.seen && r.seen.compared < r.seen.of;
/** Whether a review check failed or stayed unchecked because required input context was missing or could not be verified. */
const MISSING_CTX = /\b(?:not provided|not given|missing|lacked|lacks|not supplied|cannot verify|could not verify|unable to verify|no access|without access|not available|unavailable|omitted|not included|not attached|did not receive|wasn['’]t given|weren['’]t given|not shown)\b/i;
export const missingContext = (r: Result): boolean => (open(r) && r.seen!.compared === 0) || (!r.pass && r.by !== 'program' && MISSING_CTX.test(r.reason));
export type ReviewVerdict = Verdict | 'missing';
export const REVIEW_VERDICTS: Record<ReviewVerdict, string> = { ...VERDICTS, missing: 'Could not verify' };
export const reviewVerdict = (r: Result): ReviewVerdict => (missingContext(r) ? 'missing' : verdict(r));
/** Summary of check results that distinguishes "could not verify" from true failures. */
export function reviewSummary(results: Result[]): string {
  const n = (v: ReviewVerdict) => results.filter((r) => reviewVerdict(r) === v).length;
  const missing = n('missing'), failed = n('failed'), passed = n('passed'), partly = n('partly'), idle = n('unchecked');
  if (!results.length) return 'Nothing was checked.';
  if (!missing) return tally(results);
  const parts = [
    missing ? `${missing} could not be verified` : '',
    failed ? `${failed} ${failed === 1 ? 'check failed' : 'checks failed'}` : '',
    passed ? `${passed} passed` : '',
    partly ? `${partly} partially verified` : '',
    idle ? `${idle} had nothing to check` : '',
  ].filter(Boolean);
  return `${parts.join(', ')}.`;
}
/** All results in one sentence, without calling anything passed that was not looked at. */
export function tally(results: Result[]): string {
  const n = (v: Verdict) => results.filter((r) => verdict(r) === v).length, failed = n('failed'), partly = n('partly'), none = results.filter((r) => verdict(r) === 'unchecked' && open(r)).length, idle = n('unchecked') - none, passed = n('passed'), is = (k: number, one: string, more: string) => (k ? [`${k} ${k === 1 ? one : more}`] : []);
  if (!results.length) return 'Nothing was checked.';
  if (passed === results.length) return passed === 1 ? 'The check passed.' : `All ${passed} checks passed.`;
  return `${[...is(failed, 'check failed', 'checks failed'), ...is(passed, 'passed', 'passed'), ...is(partly, 'was only partially verified', 'were only partially verified'), ...is(none, 'could not be checked', 'could not be checked'), ...is(idle, 'had nothing to check', 'had nothing to check')].join(', ')}.`.replace(/^(\d+) passed/, (_, k) => `${k} ${k === '1' ? 'check' : 'checks'} passed`);
}

/** Unified attempt/approval status for a step with prior tries and no active draft or approved version. */
export type DraftHistory = { attempts: number; label: string; summary: string; lastTry: Try; lastIndex: number; setAside: boolean };
export function draftHistory(p: Pick<Project, 'versions' | 'attempts' | 'tries'>, id: string): DraftHistory | null {
  if (p.versions[id]?.length || p.attempts[id]) return null;
  const all = p.tries?.[id] ?? []; if (!all.length) return null;
  const lastIndex = all.length - 1, lastTry = all[lastIndex]!, setAside = lastTry.why === 'set-aside';
  const label = setAside ? 'Draft set aside' : lastTry.why === 'failed' ? 'Last attempt failed' : lastTry.why === 'stopped' ? 'Last attempt stopped' : 'Draft not approved';
  const count = `${all.length} ${all.length === 1 ? 'attempt' : 'attempts'}`;
  return { attempts: all.length, label, summary: `${label} · ${count} · No approved version`, lastTry, lastIndex, setAside };
}

/** How many ideas a brainstorm still lacks, and which models did not give all of theirs. */
export function lacking(a: Pick<Attempt, 'replies'> | undefined) {
  const all = a?.replies ?? [], short = all.filter((r) => r.ideas.length < r.asked);
  return { short, there: all.reduce((n, r) => n + r.ideas.length, 0), asked: all.reduce((n, r) => n + r.asked, 0) };
}

/** Formats unit counts of flagged claims (sentences, numbers, quotes). */
export function flagBreakdown(f: FlagCounts): string {
  const parts = [
    f.sentences ? `${f.sentences} ${f.sentences === 1 ? 'sentence' : 'sentences'}` : '',
    f.numbers ? `${f.numbers} ${f.numbers === 1 ? 'number' : 'numbers'}` : '',
    f.quotes ? `${f.quotes} ${f.quotes === 1 ? 'quote' : 'quotes'}` : '',
  ].filter(Boolean);
  return parts.join(', ');
}

/** What stays open although a step is done: a failed check that an AI accepted in the person's place, and what nobody could verify. What the person accepted is settled; the checks and the history keep it. */
export type Notice = { step: string; name: string; n: number; at: string; kind: 'exception' | 'warning'; says: string; /** The AI that accepted it, and why. */ why?: string; by?: string; /** Breakdown of flagged text claims in the step, when available. */ flags?: FlagCounts; /** Whether this notice has highlighted passages in Evidence view. */ hasFlags?: boolean; /** True when approved by the user rather than an AI. */ byYou?: boolean };
export function notices(p: Pick<Project, 'steps' | 'versions'>, flagsMap?: Record<string, FlagCounts>): Notice[] {
  return p.steps.flatMap((s) => {
    const v = p.versions[s.id]?.at(-1); if (!v) return [];
    const base = { step: s.id, name: s.name, n: v.n, at: v.at }, bad = v.results.filter((r) => !r.pass), left = v.results.filter(open);
    const f = flagsMap?.[s.id] ?? (v.unsupported?.length ? { sentences: v.unsupported.length, numbers: 0, quotes: 0, total: v.unsupported.length } : undefined);
    const flagText = f?.total ? `${flagBreakdown(f)} without a source.` : '';
    const says = [...(flagText ? [flagText] : []), ...left.map((r) => `${r.check}: ${VERDICTS[verdict(r)].toLowerCase()}, ${r.seen!.compared} of ${r.seen!.of}.`)].join(' ');
    return [...(v.override && v.decided ? [{ ...base, kind: 'exception' as const, says: bad.length ? `Did not pass: ${bad.map((r) => r.check).join('; ')}.` : 'A check did not pass.', why: v.override, by: v.decided.name }] : []), ...(says ? [{ ...base, kind: 'warning' as const, says, ...(f?.total ? { flags: f, hasFlags: true } : {}) }] : [])];
  });
}
/** Every approved version where a failed check was accepted with an override reason (both by you and by an AI). */
export function acceptedExceptions(p: Pick<Project, 'steps' | 'versions'>): Notice[] {
  return p.steps.flatMap((s) => {
    const v = p.versions[s.id]?.at(-1); if (!v?.override) return [];
    const bad = v.results.filter((r) => !r.pass);
    return [{ step: s.id, name: s.name, n: v.n, at: v.at, kind: 'exception' as const, says: bad.length ? `Did not pass: ${bad.map((r) => r.check).join('; ')}.` : 'A check did not pass.', why: v.override, by: v.decided ? v.decided.name : 'You', byYou: !v.decided }];
  });
}
/** "1 exception and 2 warnings", or nothing. */
export const counted = (all: Notice[]) => (['exception', 'warning'] as const).flatMap((k) => { const n = all.filter((x) => x.kind === k).length; return n ? [`${n} ${k}${n === 1 ? '' : 's'}`] : []; }).join(' and ');
/** Clarifies that top-level warning counts refer to affected steps rather than individual flags. */
export const warningStepsText = (n: number) => (n === 1 ? '1 step with warnings' : `${n} steps with warnings`);

const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`; // as said in English; build/words.ts lists what comes out
/** How far a project is, counted in the same way everywhere. Steps are done by agents. Inputs are what you provide or bring in. */
export function progress(steps: Step[], states: Record<string, StepState>, proposed?: Step[] | null): string {
  const of = (all: Step[]) => { const made = all.filter((s) => s.kind === 'agent'); return { made, given: all.filter((s) => s.kind !== 'agent') }; }, now = of(steps), done = (x: Step[]) => x.filter((s) => states[s.id] === 'accepted').length;
  const next = proposed && of(proposed), plan = next ? `${many(next.made.length, 'step')} and ${many(next.given.length, 'input')}` : '';
  if (!now.made.length) return next ? `Proposed plan: ${plan}` : 'No steps yet';
  return `${done(now.made)} of ${many(now.made.length, 'step')} done · ${done(now.given)} of ${many(now.given.length, 'input')} ready${next ? ` · with the proposed change: ${plan}` : ''}`;
}
/** An AI was to decide about this, and left it to the person. on: the draft, the message or the item. */
export const leftToYou = (p: Pick<Project, 'decisions' | 'pilot'>, on: string) => p.decisions?.findLast((d) => d.on === on && d.do === 'left' && d.at >= (p.pilot?.since ?? ''));
/** Whether this waits for the person, and not for an AI that decides in their place. */
export const forYou = (v: ProjectView, id: string) => { const st = v.states[id], s = v.project.steps.find((x) => x.id === id); return (st === 'needs-you' || st === 'your-turn') && !(v.flying && !(st === 'your-turn' && s?.kind === 'agent') && !leftToYou(v.project, st === 'needs-you' ? v.project.attempts[id]!.id : id)); };
/** Everything that is made, directly or not, from this item. */
export const builtOn = (steps: Step[], id: string) => { const hit = new Set([id]); for (const s of steps) if (s.needs.some((n) => hit.has(n))) hit.add(s.id); return hit; };
/** The steps after this item that were made from something older than what is there now. A draft and work that is going on count too. */
export function stale(p: Pick<Project, 'steps' | 'versions' | 'attempts'>, id: string): Step[] {
  const old = new Set<string>(), built = builtOn(p.steps, id);
  for (const s of p.steps) { const from = s.kind === 'agent' && (p.attempts[s.id] ?? p.versions[s.id]?.at(-1))?.from; if (from && s.needs.some((n) => old.has(n) || p.versions[n]?.at(-1)?.n !== from[n])) old.add(s.id); }
  return p.steps.filter((s) => s.id !== id && built.has(s.id) && old.has(s.id));
}
/** Everything that is not finished, in the order of the plan. */
export const remaining = (steps: Step[], states: Record<string, StepState>) => steps.filter((s) => states[s.id] !== 'accepted' && (s.kind === 'agent' || s.goal || s.link));

/** Whether two programs mean the same number. */
export const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(1e-9, 1e-3 * Math.max(Math.abs(a), Math.abs(b)));

/** A planned return without an approved result has no effect on the first pass. */
export const pinned = (s: Step) => Object.fromEntries(Object.entries(s.feedback ?? {}).filter(([, n]) => n > 0));
function checkFeedbackMap(value: Step['feedback']) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Plain('Choose a saved version for feedback.');
}
function remapFeedback(feedback: NonNullable<Step['feedback']>, map: (id: string) => string) {
  checkFeedbackMap(feedback);
  return Object.fromEntries(Object.entries(feedback).map(([id, n]) => [map(id), n]));
}
export function checkFeedback(steps: Step[], versions?: Project['versions']) {
  for (const s of steps) {
    if (s.feedback === undefined) continue;
    if (!s.feedback || typeof s.feedback !== 'object' || Array.isArray(s.feedback) || s.kind !== 'agent') throw new Plain('Only an agent step can take feedback.');
    for (const [id, n] of Object.entries(s.feedback)) {
      if (id === s.id || s.needs.includes(id) || !steps.some((x) => x.id === id)) throw new Plain(`Choose another source of feedback for ${s.name}.`);
      if (!Number.isSafeInteger(n) || n < 0 || (versions && n && versions[id]?.[n - 1]?.n !== n)) throw new Plain('Choose a saved version for feedback.');
    }
  }
}

/** Everything that decides whether a result still matches its instructions. A new name, agent, limit or approval rule does not. */
export const rulesText = (s: Step) => JSON.stringify([s.goal ?? '', [...s.needs].sort(), s.checks ?? [], ...(s.skill ? [s.skill.sha] : []), ...(s.limit ? [{ limit: s.limit }] : []), ...(s.page ? [{ page: s.page }] : []), ...Object.entries(pinned(s)).sort().map(([id, n]) => ({ feedback: id, n }))]);
/** The same without what is only checked afterwards. */
export const coreText = (s: Step) => rulesText({ ...s, checks: [], limit: undefined });

export function newId(from: string, used: Iterable<string>): string {
  const taken = new Set(used), base = from.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-|-$/g, '') || 'item';
  let id = base; for (let i = 2; taken.has(id); i++) id = `${base}-${i}`;
  return id;
}

export const settingsOf = (s: Step): StepSettings => ({ name: s.name, goal: s.goal ?? '', checks: s.checks ?? [], needs: s.needs, worker: s.worker!, checker: s.checker ?? null, minutes: s.minutes!, tries: s.tries!, auto: !!s.auto, skill: s.skill ?? null, limit: s.limit ?? null, lock: !!s.lock, page: s.page ?? null, third: s.third ?? null, reviewers: s.reviewers ?? null, ...(s.starts ? { starts: s.starts } : {}), format: s.kind === 'you' ? 'you' : s.ideas ? 'ideas' : s.reviews ? 'review' : s.picks ? 'pick' : s.codes ? 'code' : s.runs ? 'run' : s.finds ? 'src' : isSlideDeck(s.file) ? 'slides' : s.slides ? 'deck' : isTex(s.file) ? 'tex' : 'md' });

const SHOWS = ['text', 'list', 'table', 'cards', 'timeline'], line = (x: unknown, most: number) => String(x ?? '').replace(/[\s#]+/g, ' ').trim().slice(0, most);
/** Headings compare without their formatting. */
export const heading = (s: string) => s.replace(/[*_`#]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
function paged(page: Section[]): Section[] {
  const had = new Set<string>();
  return page.map((p): Section => ({ title: line(p.title, 60), show: SHOWS.includes(p.show) ? p.show : 'text', what: line(p.what, 300), beside: !!p.beside })).filter((p) => { const h = heading(p.title); return h && !had.has(h) && had.add(h); }).slice(0, 8);
}

function checked(c: StepSettings): StepSettings {
  const name = c.name.replace(/\s+/g, ' ').trim().slice(0, 60), checks = c.checks.map((x) => x.trim()).filter(Boolean);
  const between = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(n) || lo));
  if (!name) throw new Plain('Give the step a name.');
  if (!c.goal.trim()) throw new Plain(c.format === 'you' ? `Say what ${name} should be.` : `Say what ${name} should do.`);
  if (c.format === 'you') return { ...c, name, goal: c.goal.trim(), checks: [], needs: [...new Set(c.needs)], auto: false, skill: null, limit: null, lock: false, page: null, third: null, reviewers: null };
  if (!c.needs.length) throw new Plain(`Choose what ${name} can open.`);
  const review = c.format === 'review', reviewers = review ? (c.reviewers?.length ? c.reviewers : [c.worker]).filter((x, i, all) => all.findIndex((y) => sameModel(x, y)) === i).slice(0, MOST_REVIEWERS) : null, checker = review ? null : c.checker ?? null, worker = reviewers?.[0] ?? c.worker;
  if (c.format === 'ideas' && !checker) throw new Plain(`${name} is a brainstorm, so it needs models from two companies.`);
  if (checker && maker(worker) === maker(checker)) throw new Plain(`The checker must be a model from a different company than the one that does the work. Both are from ${maker(worker)}.`);
  if (c.auto && !checks.length) throw new Plain(`${name} has no checks of its own, so it has to wait for your approval.`);
  if (c.auto && !checker) throw new Plain(`No second agent checks ${name}, so it has to wait for your approval.`);
  if (c.auto && c.format === 'src') throw new Plain(`${name} searches for sources. You see every source before it is used, so this step always waits for you.`);
  if (c.auto && (c.format === 'pick' || c.format === 'ideas')) throw new Plain(`${name} is a choice, and only you can make it.`);
  const third = c.format === 'ideas' && c.third ? c.third : null; if (third && [worker, checker].some((x) => x && sameModel(x, third))) throw new Plain(`${third.name} already proposes ideas in ${name}. Choose a different third model.`);
  const limit = c.limit && ['words', 'pages'].includes(c.limit.of) && c.limit.most > 0 && (c.format === 'tex' || c.format === 'deck' || c.format === 'slides' || (c.format === 'md' && c.limit.of === 'words')) ? { of: c.limit.of, most: Math.min(100_000, Math.round(c.limit.most) || 1) } : null;
  const page = c.format === 'md' && c.page ? paged(c.page) : [];
  return { page: page.length ? page : null, name, goal: c.goal.trim(), checks, needs: [...new Set(c.needs)], worker, checker, minutes: between(c.minutes, 1, 120), tries: between(c.tries, 1, 5), auto: c.auto, skill: c.skill ? { id: c.skill.id, name: c.skill.name, sha: c.skill.sha } : null, limit, lock: !!c.lock && !c.auto, third, reviewers, format: ['tex', 'src', 'run', 'pick', 'ideas', 'review', 'code', 'deck', 'slides'].includes(c.format) ? c.format : 'md' };
}

/** A proposed step may temporarily have the display id of a removed step.
 * Its final id is allocated when the proposal is approved. */
export function previewProject(p: Project, steps: Step[]): Project {
  const versions = { ...p.versions }, tries = { ...p.tries }, attempts = { ...p.attempts };
  const active = new Set(p.steps.map((s) => s.id));
  for (const { id } of steps) if (!active.has(id)) {
    delete versions[id];
    delete tries[id];
    delete attempts[id];
  }
  return { ...p, steps, versions, tries, attempts };
}

/** The id each new step will have, by the id it has in the proposal. */
export function idsOf(steps: Step[], changes: Change[], used: string[] = []): Map<string, string> {
  const ids = new Map<string, string>();
  for (const c of changes) if (c.do === 'add') {
    if (ids.has(c.id)) throw new Plain('Two new steps have the same id.');
    ids.set(c.id, newId(c.set.name, [...used, ...steps.map((s) => s.id), ...ids.values()]));
  }
  return ids;
}

/** A proposal with the person's own edits in it. The edits name the steps as the window shows them, as if the proposal were already real. */
export function amend(steps: Step[], plan: Change[], edits: Change[]): Change[] {
  const own = new Map([...idsOf(steps, plan)].map(([a, b]) => [b, a])), back = (id: string) => own.get(id) ?? id; let out = plan;
  for (const e of edits) {
    const id = back(e.id), was = out.find((c) => c.id === id && c.do !== 'remove') as Exclude<Change, { do: 'remove' }> | undefined;
    if (e.do === 'add') throw new Plain('Approve the plan first. Then you can add steps to it.');
    if (e.do === 'change') { const set = { ...e.set, ...(e.set.needs ? { needs: e.set.needs.map(back) } : {}), ...(e.set.feedback ? { feedback: remapFeedback(e.set.feedback, back) } : {}) }; out = was ? out.map((c) => (c === was ? { ...c, set: { ...was.set, ...set } } as Change : c)) : [...out, { do: 'change', id, set }]; }
    else if (was?.do !== 'add') out = [...out, { do: 'remove', id }];
    else out = out.filter((c) => c !== was).map((c) => {
      if (c.do === 'remove' || !c.set.feedback) return c;
      const feedback = { ...c.set.feedback }; delete feedback[id];
      return { ...c, set: { ...c.set, feedback } } as Change;
    }).map((c) => (c.do !== 'remove' && c.set.needs?.includes(id) ? { ...c, set: { ...c.set, needs: [...new Set(c.set.needs.flatMap((n) => (n === id ? was.set.needs : [n])))] } } as Change : c)); // whatever used it opens what it opened
  }
  if (!out.length) throw new Plain('This is the only step of the plan. Turn the plan down instead.');
  return out;
}

/** The plan after these changes, in an order where every step comes after what it uses. Throws, in plain words, if it cannot work. */
export function apply(steps: Step[], changes: Change[], used: string[] = []): Step[] {
  let out = steps.map((s) => ({ ...s }));
  const ids = idsOf(steps, changes, used), real = (id: string) => ids.get(id) ?? id;
  const find = (id: string) => { const s = out.find((x) => x.id === id); if (!s) throw new Plain(`There is no step called ${id}.`); return s; };
  for (const c of changes) {
    if (c.do === 'add' && c.set.format === 'you') { const { name, goal, needs, starts } = checked({ ...c.set, needs: c.set.needs.map(real) }); out.push({ id: real(c.id), kind: 'you', file: `${name}.md`, name, goal, needs, ...(starts ? { starts: String(starts).slice(0, 2000) } : {}) }); }
    else if (c.do === 'add') { const { format, skill, limit, lock, page, third, reviewers, checker, starts: _, ...set } = checked({ ...c.set, needs: c.set.needs.map(real) }); out.push({ id: real(c.id), kind: 'agent', file: `${set.name}.${format === 'tex' || format === 'deck' ? 'tex' : format === 'slides' ? 'slides.json' : format === 'code' ? 'py' : 'md'}`, ...set, ...(format === 'src' ? { finds: true as const } : format === 'run' ? { runs: true as const } : format === 'code' ? { codes: true as const } : format === 'pick' ? { picks: true as const } : format === 'ideas' ? { picks: true as const, ideas: true as const, ...(third ? { third } : {}) } : format === 'review' ? { reviews: true as const, reviewers: reviewers! } : format === 'deck' || format === 'slides' ? { slides: true as const } : {}), ...(checker ? { checker } : {}), ...(limit ? { limit } : {}), ...(lock ? { lock: true as const } : {}), ...(page ? { page } : {}), ...(skill ? { skill } : {}) }); }
    if (c.do !== 'remove' && c.set.feedback !== undefined) {
      const s = find(c.do === 'add' || !steps.some((x) => x.id === c.id) ? real(c.id) : c.id);
      checkFeedbackMap(c.set.feedback);
      if (Object.keys(c.set.feedback).length) s.feedback = remapFeedback(c.set.feedback, real);
      else delete s.feedback;
    }
    if (c.do === 'change') {
      const s = find(steps.some((x) => x.id === c.id) ? c.id : real(c.id));
      if (s.kind !== 'agent' && !s.goal && Object.keys(c.set).join() === 'name') { s.name = c.set.name!.replace(/\s+/g, ' ').trim().slice(0, 60); if (!s.name) throw new Plain('Give the step a name.'); continue; }
      if (s.kind !== 'agent' && !s.goal) throw new Plain(`You provide ${s.name}, so there is nothing to set.`);
      const was = settingsOf(s), { format, skill, limit, lock, page, third, reviewers, checker, starts: _, ...set } = checked({ ...was, ...c.set, needs: (c.set.needs ?? s.needs).map((n) => (c.set.needs ? real(n) : n)) });
      if (format !== was.format) throw new Plain(`${s.name} already makes ${{ tex: 'a LaTeX document', md: 'a text document', src: 'a list of sources', run: 'an analysis', pick: 'a choice between options', ideas: 'a choice between ideas', review: 'reviews by several models', code: 'a program', deck: 'LaTeX slides', slides: 'editable slides', you: 'something you provide' }[was.format]}. Add another step for the other kind.`);
      if (format === 'you') { Object.assign(s, { name: set.name, goal: set.goal, needs: set.needs }); continue; }
      Object.assign(s, set); if (checker) s.checker = checker; else delete s.checker; if (reviewers) s.reviewers = reviewers; if (limit) s.limit = limit; else delete s.limit; if (lock) s.lock = true; else delete s.lock; if (third) s.third = third; else delete s.third; if (page) s.page = page; else delete s.page; if (skill) s.skill = skill; else delete s.skill;
    }
  }
  for (const c of changes) if (c.do === 'remove') { // whatever used it now opens what it opened
    const gone = find(c.id); out = out.filter((s) => s !== gone);
    for (const s of out) if (s.feedback && Object.hasOwn(s.feedback, gone.id)) {
      s.feedback = { ...s.feedback }; delete s.feedback[gone.id];
      if (!Object.keys(s.feedback).length) delete s.feedback;
    }
    for (const s of out) if (s.needs.includes(gone.id)) { s.needs = [...new Set(s.needs.flatMap((n) => (n === gone.id ? gone.needs : [n])))]; if (!s.needs.length && s.kind === 'agent') throw new Plain(`${s.name} would have nothing left to open. Change what it opens first.`); }
  }
  checkFeedback(out);
  const names = new Set<string>();
  for (const s of out) {
    if (names.has(s.name.toLowerCase())) throw new Plain(`There is already an item called ${s.name}.`);
    names.add(s.name.toLowerCase());
    for (const n of s.needs) if (!out.some((x) => x.id === n)) throw new Plain(`${s.name} opens something that is not in the project.`);
    if (s.runs && out.filter((x) => x.codes && s.needs.includes(x.id)).length > 1) throw new Plain(`${s.name} can run only one program. Make a step for each.`);
  }
  const done: Step[] = [], placed = new Set<string>();
  while (out.length) {
    const next = out.find((s) => s.needs.every((n) => placed.has(n)));
    if (!next) throw new Plain('That would make the work go in a circle. A step can open only what is made before it.');
    done.push(next); placed.add(next.id); out = out.filter((s) => s !== next);
  }
  return done;
}

/** The changes that make exactly these steps open an item. */
export const using = (steps: Step[], id: string, uses: string[]): Change[] => steps.filter((s) => s.kind === 'agent' && s.id !== id && uses.includes(s.id) !== s.needs.includes(id)).map((s) => ({ do: 'change', id: s.id, set: { needs: uses.includes(s.id) ? [...s.needs, id] : s.needs.filter((n) => n !== id) } }));

/** Finished steps that would have to be done again: those with new instructions, and everything built on them. */
export function redone(before: Step[], after: Step[], finished: (id: string) => boolean): Step[] {
  const hit = new Set<string>();
  for (const s of after) { if (s.kind === 'you') continue; const old = before.find((x) => x.id === s.id); if (!old || rulesText(old) !== rulesText(s) || s.needs.some((n) => hit.has(n))) hit.add(s.id); }
  return after.filter((s) => hit.has(s.id) && finished(s.id));
}

/** Ways to set every model at once. They follow what each agent reports, so there is no list of models here to grow old. */
export const PRESETS = {
  best: { name: 'Best quality', says: 'The model each company recommends first, thinking hard.', effort: 'high' },
  balanced: { name: 'Balanced', says: 'The model each company recommends first, thinking normally.', effort: 'medium' },
  saving: { name: 'Saving allowance', says: 'The model each company calls efficient or fast, thinking briefly.', effort: 'low' },
};
export type Preset = keyof typeof PRESETS;
export function preset(agents: AgentInfo[], { provider, model }: Choice, kind: Preset): Choice | undefined {
  const all = agents.find((a) => a.provider === provider)?.models ?? [], m = !single(provider) ? all.find((x) => x.id === model) : (kind === 'saving' && all.find((x) => /efficient|fast|affordable/i.test(x.about ?? ''))) || all[0];
  return m && { provider, model: m.id, name: m.name, effort: m.efforts.includes(PRESETS[kind].effort) ? PRESETS[kind].effort : m.effort };
}

/** Names an allowance by its length. */
export const span = (minutes: number) => (minutes === 10080 ? 'This week' : minutes === 300 ? 'This session, 5 hours' : minutes % 1440 ? `${Math.round(minutes / 60)} hours` : `${minutes / 1440} days`);
export const long = (time: number) => { const min = Math.max(1, Math.round(time)), d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60; return d ? `${d} d ${h} h` : h && m ? `${h} h ${m} min` : h ? `${h} h` : `${m} min`; };
/** How many minutes one try may take, unless you say otherwise. A program takes longer than a text. */
export const usualTime = (format: StepSettings['format']) => (format === 'code' ? 60 : 30);
/** Whether an allowance lasts until it starts again if you go on as you have. Nothing if that cannot be known. */
export function pace({ minutes, left, until }: Allowance[number], now = Date.now()): { ok: boolean; says: string } | null {
  if (left <= 0) return { ok: false, says: 'Used up' };
  const rest = (Date.parse(until) - now) / 60_000, gone = minutes - rest; if (!(rest > 0 && gone > 0)) return null;
  if (left >= (100 * rest) / minutes - 1) return { ok: true, says: 'On pace' };
  return { ok: false, says: `Empty in about ${long((left * gone) / (100 - left))} at this pace` };
}

/** Why a project needs the person, in two words, or nothing. */
export function need(v: ProjectView): string {
  const states = Object.entries(v.states), ready = states.find(([id, s]) => s === 'needs-you' && forYou(v, id))?.[0], away = Object.values(v.outside)[0];
  return away ? (away === 'edited' ? 'Your edit' : 'File missing') : (v.project.chat.some((m) => m.plan?.state === 'open') && !(v.deciding && !v.deciding.step)) || (ready && v.project.attempts[ready]!.results.some((r) => !r.pass)) ? 'Your decision' : ready ? (v.project.steps.find((s) => s.id === ready)?.picks ? 'Your decision' : 'Your approval') : states.some(([id, s]) => s === 'your-turn' && forYou(v, id)) ? 'Your turn' : Object.keys(v.offers).length ? 'Newer version' : states.some(([, s]) => s === 'failed') ? 'Not finished' : '';
}

/** The project a result came from: the same folder if possible, or the same project somewhere else. */
export const sourceOf = (all: Card[], s: Step) => { const same = all.filter((c) => c.view?.project.id === s.link?.project); return same.find((c) => c.folder === s.link!.folder) ?? same[0]; };

/** All projects as they would be if this result were shared, what would have to be done again, and why it cannot be done, if so. */
export function sharing(all: Card[], s: Share): { all: Card[]; again: string[]; problem: string } {
  const no = (problem: string) => ({ all, again: [], problem }), from = all.find((c) => c.folder === s.from), to = all.find((c) => c.folder === s.to), item = from?.view?.project.steps.find((x) => x.id === s.step);
  if (!from?.view || !to?.view) return no(`${from?.view ? s.into : s.project} is not where it was, or cannot be opened now.`);
  if (!item) return no(`${s.name} is no longer in ${s.project}.`);
  if (from.view.project.id === to.view.project.id) return no(`${s.name} is already in ${s.into}.`);
  const p = to.view.project, same = (x: Step) => x.link?.project === from.view!.project.id && x.link.step === s.step, there = p.steps.find(same), id = there?.id ?? `coming ${all.indexOf(from)} ${s.step}`;
  if (p.removed.some(same)) return no(`${s.name} was removed from ${s.into}. Put it back there, under Add a step.`);
  for (const [i, u] of s.users.entries()) { const x = p.steps.find((o) => o.id === u); if (!x) return no(`${s.used[i] ?? u} is no longer in ${s.into}.`); if (x.kind !== 'agent') return no(`${x.name} is not made by a step, so it cannot use ${s.name}.`); }
  if (there && s.users.every((u) => p.steps.find((x) => x.id === u)!.needs.includes(id))) return no(`${s.name} is already in ${s.into}${s.users.length ? ', and is used there' : ''}.`);
  // nothing that the result is made from may use it
  const seen = new Set<string>(), left: [Card, Step][] = [[from, item]];
  for (let next = left.pop(); next; next = left.pop()) {
    const [c, x] = next, k = `${c.folder} ${x.id}`; if (seen.has(k)) continue; seen.add(k);
    if (c === to && s.users.includes(x.id)) return no(`${s.name} is itself made from ${x.name}, so the work would go in a circle.`);
    const back = x.link && sourceOf(all, x), up = back?.view?.project.steps.find((o) => o.id === x.link!.step); if (up) left.push([back!, up]);
    for (const n of x.needs) left.push([c, c.view!.project.steps.find((o) => o.id === n)!]);
  }
  const coming: Step = { id, name: s.name, file: item.file, kind: 'you', needs: [], link: { project: from.view.project.id, folder: s.from, name: s.project, step: s.step, by: item.link?.by ?? item.worker?.provider ?? 'you' } };
  const steps = [...(there ? [] : [coming]), ...p.steps.map((x) => (s.users.includes(x.id) ? { ...x, needs: [...new Set([...x.needs, id])] } : x))];
  return { all: all.map((c) => (c === to ? { ...c, view: { ...to.view!, project: { ...p, steps } } } : c)), again: redone(p.steps, steps, (x) => !!p.versions[x]?.length).map((x) => x.name), problem: '' };
}

/** The models of an agent that come from another company than this one. */
export const other = (a: AgentInfo, not?: Choice) => (not ? a.models.filter((m) => maker({ provider: a.provider, model: m.id }) !== maker(not)) : a.models);
export const sameModel = (a: { provider: string; model: string }, b: { provider: string; model: string }) => a.provider === b.provider && a.model === b.model;
/** A third model for a brainstorm: the one there was if it is still another one, else of a third company, else any other. */
export function thirdOf(agents: AgentInfo[], worker: Choice, checker: Choice | null, had?: Choice | null): Choice | null {
  if (had && ![worker, checker].some((x) => x && sameModel(x, had))) return had;
  const all = agents.filter((a) => a.ok).flatMap((a) => a.models.map((m): Choice => ({ provider: a.provider, model: m.id, name: m.name, effort: m.effort }))).filter((c) => ![worker, checker].some((x) => x && sameModel(x, c)));
  return all.find((c) => maker(c) !== maker(worker) && (!checker || maker(c) !== maker(checker))) ?? all[0] ?? null;
}
/** The models of a step. */
export const modelsOf = (s: { worker?: Choice | undefined; checker?: Choice | null | undefined; third?: Choice | null | undefined; reviewers?: Choice[] | null | undefined }): Choice[] => (s.reviewers?.length ? s.reviewers : [s.worker, s.checker, s.third].flatMap((c) => c ?? []));

export const MOST_REVIEWERS = 5;
/** Whether a second agent checks a new step of this kind, if nobody says otherwise: only where a program is written. A brainstorm needs two models anyway. codes: it runs a program that was written, and checked, in a step before it. */
export const wantsChecker = (format: StepSettings['format'], codes = false) => format === 'code' || format === 'ideas' || (format === 'run' && !codes);
/** Who reviews, if nobody says otherwise: one model of each company, up to three, beginning with the one that does the work. */
export function reviewersOf(agents: AgentInfo[], worker: Choice, checker?: Choice | null): Choice[] {
  const out = [worker, ...(checker ? [checker] : [])]; for (const c of agents.filter((a) => a.ok).flatMap((a) => a.models.map((m): Choice => ({ provider: a.provider, model: m.id, name: m.name, effort: m.effort })))) if (out.length < 3 && !out.some((x) => maker(x) === maker(c))) out.push(c);
  return out;
}

/** The models for new work: what you chose in Settings, as long as it is offered, and else what the companies list first. */
export function usualOf(agents: AgentInfo[], kept: Partial<Usual>): Usual | null {
  const pick = (want: (Choice | undefined)[], not?: Choice, may = (_: string) => true): Choice | undefined => {
    const all = agents.filter((a) => a.ok && may(a.provider)).map((a) => ({ ...a, models: other(a, not) })), had = want.find((c) => c && all.some((a) => a.provider === c.provider && a.models.some((m) => m.id === c.model))); if (had) return had;
    const a = all.find((x) => x.models.length), m = a?.models[0]; return m && { provider: a!.provider, model: m.id, name: m.name, effort: m.effort };
  };
  const worker = pick([kept.worker]), checker = worker && pick([kept.checker, kept.worker], worker), lead = pick([kept.coordinator], undefined, leads);
  const calm = lead && !kept.coordinator && agents.some((a) => a.models.some((m) => m.id === lead.model && m.efforts.includes('medium'))) ? { ...lead, effort: 'medium' } : lead;
  return worker && checker && calm ? { coordinator: calm, worker, checker } : null;
}
