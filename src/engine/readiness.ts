// Advisory findings are deliberately separate from pass/fail checks. An unpriced
// planning document is useful and should never be auto-rewritten to invent prices.
import { bylineHint, parse } from '../shared/sources.ts';
import type { Step, SubmissionReview } from '../shared/types.ts';
import { expand } from './checks.ts';

import { budgetReport } from './budget.ts';
export { budgetStatus } from './budget.ts';

export function referenceGaps(tex: string, sources = ''): string[] {
  const { list } = parse(sources);
  const words = (s: string): string[] => s.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').match(/[\p{L}\p{N}]+/gu) ?? [];
  const source = tex.replace(/(?<!\\)%.*$/gm, '');
  const items = [...source.matchAll(/\\bibitem\s*(?:\[[^\]]*\])?\s*\{([^}]+)\}([\s\S]*?)(?=\\bibitem|\\end\{thebibliography\}|$)/g)];
  const issues: string[] = [];
  for (const [, key, entry] of items) {
    const title = /\\(?:emph|textit)\s*\{((?:[^{}]|\{[^{}]*\})+)\}/.exec(entry!);
    const authors = entry!.slice(0, title?.index ?? 0), details = title && entry!.slice(title.index + title[0].length);
    const record = (title && list.find((x) => words(x.title).join(' ') === words(title[1]!).join(' '))) || list.find((x) => x.key === key); // two lists can use one key for different works
    const why = [];
    if (!authors.trim() || /et\s*[\s~]al\b|and others/i.test(authors)) why.push('complete author list');
    else if (record?.kind === 'page') {
      // Only trust a corporate author when the record supplies it independently.
      const actual = words(authors).join(' ');
      const byline = bylineHint(record);
      if (record.authors.length) {
        if (!record.authors.every((name) => actual.includes(words(name).join(' ')))) why.push('verify corporate author or individual byline against the source record');
      } else if (byline) {
        const name = words(byline.name).join(' ');
        if (!name || !actual.includes(name)) why.push('verify page byline');
      } else why.push('verify corporate author or individual byline');
    }
    else if (record?.authors.length) {
      const names = words(authors);
      let at = 0;
      for (const name of record.authors) {
        const surname = words(name.split(',')[0]!).at(-1);
        if (!surname) continue;
        const i = names.indexOf(surname, at);
        if (i < 0) { why.push('all authors in catalog order'); break; }
        at = i + 1;
      }
    }
    if (!/\b(?:19|20)\d{2}\b/.test(entry!)) why.push('year');
    if (!details?.replace(/\\url\{[^}]+\}|\b(?:19|20)\d{2}\b/g, '').match(/\p{L}{2}/u) && !details?.includes('\\url{')) why.push('publication details');
    if (/conference|symposium|workshop|journal|transactions|proceedings|letters|HotNets/i.test(details ?? '') && !/\d+\s*[-–—]+\s*\d+|article\s+\d+/i.test((details ?? '').replace(/\\url\{[^}]+\}/g, ''))) why.push('pages or article ID');
    if (why.length) issues.push(key + ' needs ' + why.join(', '));
  }
  const outside = source.replace(/\\begin\{thebibliography\}[\s\S]*?\\end\{thebibliography\}/g, '').replace(/^[\s\S]*?\\begin\{document\}/, '');
  const urls = new Set(outside.match(/https?:\/\/[^\s}]+/gi));
  if (urls.size) issues.push(urls.size + (urls.size === 1 ? ' web link' : ' web links') + ' outside References Cited');
  if (!items.length) issues.push('check the separate bibliography');
  return issues;
}

const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const values = (s: string) => new Set((s.replace(/\\%/g, '%').match(/(?:\$|[+-])?\b(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?%?/g) ?? []).map((v) => v.replace(/,/g, '')));

// Scope these hints to visible prose. They request a check, never certify the math.
export function revisionWarnings(text: string, decisions: string[] = []) {
  const source = text.includes('\\begin{document}') ? text.replace(/(?<!\\)%.*$/gm, '').replace(/^[\s\S]*?\\begin\{document\}/, '') : text;
  const body = source.split('\\begin{thebibliography}')[0]!.replace(/\\%/g, '%');
  const notes = new Set<string>();
  const present = values(body);
  for (const decision of decisions) {
    for (const clause of decision.split(/[;!\n]|[.](?=\s|$)/)) {
      const omit = /\b(?:omit|remove|exclude|do not (?:report|use|include)|avoid)\b(.{0,100})/i.exec(clause);
      if (omit) for (const v of values(omit[1]!.split(/\b(?:instead|but|keep|retain|use|replace|with)\b/i)[0]!)) if (present.has(v))
        notes.add('Review a possible reversal. ' + v + ' appears despite the decision “' + clause.trim().slice(0, 200) + '”.');
    }
  }
  for (const sentence of body.split(/(?<=[.!?])\s+|\n\s*\n/)) {
    if (/\bexact(?:ly)?\b/i.test(sentence) && /\d+\.\d{4,}/.test(sentence) && !/\b(?:approximate\w*|round(?:ed|ing)?|inexact)\b|≈|\\approx/.test(sentence))
      notes.add('Check exactness and rounding in “' + sentence.trim().slice(0, 220) + '”.');
    if (/\b(?:survey|respondents?|responses?|answered)\b/i.test(sentence) && /\d\s*%/.test(sentence) &&
      !/\b\d[\d,]*\s*(?:of|out of|\/)\s*\d|\b(?:denominator|item n)\s*[:=]?\s*\d/i.test(sentence))
      notes.add('Confirm the item denominator for “' + sentence.trim().slice(0, 220) + '”.');
    if (notes.size >= 6) break;
  }
  return [...notes];
}

/** Compare related lines conservatively. These are review tasks, never automatic edits. */
export function reconcile(current: string, prior: string, compareItems = false, showPassages = false): string[] {
  const lines = (s: string) => s.split(/\n|(?<=[.!?])\s+/).map((x) => x.trim()).filter((x) => x.length > 8);
  const before = lines(prior), changes = new Set<string>();
  // A proposal often condenses many purchases into one row, while the budget
  // has an individual line for each. Compare the item, not every number in the row.
  const items = current.split(/[\n;&]/).map((s) => s.trim()).filter((x) => /^\d+\s+[a-z]/i.test(x) && x.length <= 100);
  const catalogue = normalize(prior);
  for (const item of compareItems ? items : []) {
    const name = normalize(item.replace(/^\d+\s+/, '').split(/\s+(?:and|with|or)\s+|,/i)[0]!);
    if (name.length < 4 || name.split(' ').length > 5) continue;
    const rows = before.filter((line) => normalize(line).includes(name));
    if (/\bspare\b/i.test(item) && rows.length && !rows.some((line) => /\bspare\b/i.test(line))) changes.add(name + ' spare');
    if (items.length >= 3 && name.includes(' ') && !catalogue.includes(name) && !catalogue.includes(name.split(' ').at(-1)!)) changes.add(name);
    if (changes.size >= 4) return [...changes];
  }
  const terms = (line: string) => new Set(normalize(line).split(' ').filter((x) => x.length >= 4 && /[a-z]/.test(x) && !/^(?:will|with|from|have|this|that|each|when|than|year|item|cost|price|pending|textbf|section|months|amount|total)$/.test(x)));
  const indexed = before.slice(0, 600).map((line) => ({ line, words: terms(line), nums: values(line) }));
  for (const line of lines(current).slice(0, 600)) {
    if (line.includes(';') && line.includes('&')) continue;
    const words = terms(line), nums = values(line);
    if (words.size < 2 || (!nums.size && !/baseline|spare|lead|manager|operator/i.test(line))) continue;
    let best = 0, match: typeof indexed[number] | undefined;
    for (const row of indexed) {
      const common = [...words].filter((word) => row.words.has(word)).length;
      const score = common / Math.max(1, words.size, row.words.size);
      if (common >= 2 && score > best) { best = score; match = row; }
    }
    if (match && best >= 0.65 && ((match.nums.size && nums.size && [...nums].some((n) => !match!.nums.has(n))) ||
      (/\bspare\b/i.test(line) && !/\bspare\b/i.test(match.line)) ||
      (/baseline|lead|manager|operator/i.test(line) && best >= 0.8 && [...words].some((word) => !match!.words.has(word))))) {
      const excerpt = (s: string) => s.length > 230 ? s.slice(0, 227) + '…' : s;
      changes.add(showPassages ? 'Current “' + excerpt(line) + '” compared with earlier “' + excerpt(match.line) + '”' :
        [...words].filter((word) => match!.words.has(word)).slice(0, 4).join(' '));
    }
    if (changes.size >= 5) break;
  }
  return [...changes];
}

// A template can suffix a generated name when an uploaded file has the same name.
export const grantRole = (name: string) => name.toLowerCase().replace(/ \d+$/, '');

/** Only read an explicit decision near the start. Later contingency plans may
 * mention a hold even when the checklist recommends applicant review. */
export function submissionBlocked(text: string) {
  const start = text.slice(0, 1500).replace(/[*_#]/g, '').trim();
  const lines = start.split('\n').map((s) => s.trim()).filter(Boolean);
  const heading = lines.findIndex((s) => /^(?:\d+[.)]\s*)?(?:decision|readiness|recommendation):?$/i.test(s));
  const decision = lines.slice(0, heading >= 0 ? heading + 2 : 2).find((s) => /^(?:(?:submission|readiness) )?(?:status|recommendation|decision|readiness)\s*[:–—-]\s*\S/i.test(s));
  const first = lines.find((s) => !/^submission checklist$/i.test(s));
  const verdict = (decision ?? (heading >= 0 ? lines[heading + 1] : first) ?? '')
    .replace(/^(?:(?:submission|readiness) )?(?:status|recommendation|decision|readiness)\s*[:–—-]\s*/i, '')
    .replace(/\b(?:not|no longer)\s+(?:blocked|on hold|a no.go)\b/gi, '');
  if (/^(?:ready for (?:applicant )?review|needs clarification|ready to submit)\b/i.test(verdict)) return false;
  return /^(?:(?:the )?(?:submission|application|proposal)(?: is| remains)?\s+)?(?:blocked|not ready|do not submit|no[- ]go|on hold)\b|(?:^|:\s*)hold(?=$|[.:,;!]|[\s-]+(?:pending|until|submission|the application)\b|\s*[—–-])/im.test(verdict);
}

export function submissionReview(step: string, version: number, text: string): SubmissionReview {
  const blocked = submissionBlocked(text);
  const blockers: SubmissionReview['blockers'] = [];
  const result = { step, version, blocked, blockers };
  if (!blocked) return result;
  let issue = -1, owner = -1, evidence = -1, status = -1;
  for (const raw of text.split('\n')) {
    if (!raw.includes('|')) { issue = -1; continue; }
    const cells = raw.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((x) => x.trim().replace(/\*\*/g, '').replace(/\\\|/g, '|'));
    const header = cells.findIndex((x) => /^(?:open )?blocker$/i.test(x));
    if (header !== -1) {
      owner = cells.findIndex((x) => /^(?:(?:required|proposed) )?owner$/i.test(x));
      evidence = cells.findIndex((x) => /^(?:evidence(?: needed| that closes it)?|next action|what closes it)$/i.test(x));
      status = cells.findIndex((x) => /^status$/i.test(x));
      issue = owner >= 0 && evidence >= 0 ? header : -1;
      continue;
    }
    const title = cells[issue];
    if (!title || /^[-: ]+$/.test(title) || /^(?:closed|resolved|done|complete)$/i.test(cells[status] ?? '')) continue;
    blockers.push({ issue: title, owner: cells[owner] ?? '', evidence: cells[evidence] ?? '' });
  }
  return result;
}

export function grantNotes(step: Pick<Step, 'name' | 'finds'>, text: string, peers: Map<string, string>, nsf: boolean, budget?: ReturnType<typeof budgetReport>, decisions: string[] = []): string[] {
  const notes: string[] = [];
  const name = grantRole(step.name);
  if (name === 'budget justification') {
    const report = budget ?? budgetReport(text);
    notes.push(report.verified + (report.verified === 1 ? ' verified price. ' : ' verified prices. ') + report.summary.replace(/ · \d+ verified prices/, '').replace(/([1-9]\d*) priced,/, '$1 with amounts,'));
  }
  if (name === 'submission checklist') {
    notes.push(submissionBlocked(text) ? 'Submission blocked by the checklist findings.' : 'Submission requires applicant review.');
  }
  if (['draft', 'proposal', 'summary'].includes(name)) notes.push(...revisionWarnings(text, decisions));
  if (['draft', 'proposal'].includes(name)) {
    if (nsf) {
      const gaps = referenceGaps(text, [...peers].filter(([name, body]) => name === 'evidence of need' || body.startsWith('# Sources\n')).map(([, body]) => body).join('\n'));
      if (gaps.length) notes.push('NSF references need review. ' + gaps.join('. '));
    }
    if (/applicant to supply|\[missing[:\]]|\\blank\{/i.test(expand(text))) notes.push('Applicant information is missing.');
  }
  if (name === 'proposal' || name === 'summary') {
    const body = expand(text).split('\\begin{thebibliography}')[0]!.replace(/^[\s\S]*?\\begin\{document\}/, '');
    const compare = name === 'summary' ? ['proposal'] : ['draft', 'budget justification', 'work plan', 'evaluation and impact'];
    for (const key of compare) {
      const prior = peers.get(key);
      if (!prior) continue;
      const changes = reconcile(body, prior, key === 'budget justification', true);
      if (changes.length) notes.push('Reconcile with ' + key + ' before submission. Check ' + changes.join(', ') + '.');
    }
    if (name === 'summary') {
      const proposal = peers.get('proposal') ?? '';
      const absent = [...new Set((peers.get('question') ?? '').match(/\b[A-Z]{4,}\b/g))].filter((word) => proposal.includes(word) && !text.includes(word));
      if (absent.length) notes.push('Optional terminology review. Check omitted project terms. ' + absent.join(', '));
    }
  }
  if (step.finds) {
    const { list } = parse(text);
    const titles = normalize(list.map((x) => x.title).join(' '));
    const requested = [...new Set([...(peers.get('outline') ?? '').matchAll(/\[([^\]\n]{5,140})\]\(https?:/g)].map((m) => m[1]!))];
    const absent = requested.filter((x) => !titles.includes(normalize(x)));
    if (absent.length) notes.push('Outline links without a matching title in the results. ' + absent.slice(0, 6).join(', '));
  }
  return notes;
}
