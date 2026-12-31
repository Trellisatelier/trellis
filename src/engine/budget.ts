import type { BudgetDetail } from '../shared/types.ts';

const amount = (cell: string) => {
  const m = cell.replace(/[*_,]/g, '').trim().match(/^(?:USD\s*)?\$?\s*(\d+(?:\.\d+)?)\s*(?:USD)?$/i);
  return m ? Number(m[1]) : undefined;
};

type Document = { id: string; file: string; version: number; text: string };
const scenario = /\b(?:hypothetical|illustrative|assumption|estimate[ds]?|example|scenario|sample|placeholder|sensitivity|what.if|simulation|unverified|not a quote)\b/i;
const limit = /\b(?:ceiling|cap|floor|threshold|limit|maximum|minimum|solicitation|range)\b/i;
const outside = /\b(?:outside|excluded from|not included in|not part of)\s+(?:the\s+)?(?:funding\s+)?request\b/i;
const money = /\$\s*[\d,]+(?:\.\d+)?|\bUSD\s*[\d,]+(?:\.\d+)?/gi;
const clean = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// Match a named input and a single supporting line. A number in the brief,
// a model's assertion of verification or a link alone cannot verify a price.
function support(item: string, value: number, row: string, docs: Document[]) {
  for (const doc of docs) {
    if (!row.includes(doc.file) || scenario.test(doc.text.slice(0, 300)) || !/\b(?:quot(?:e|ation)|official rates?|rate (?:sheet|schedule)|vendor pricing)\b/i.test(doc.text.slice(0, 600))) continue;
    const excerpt = doc.text.split('\n').find((line) => !scenario.test(line) && !limit.test(line) &&
      (' ' + clean(line) + ' ').includes(' ' + clean(item) + ' ') &&
      line.match(money)?.some((x) => amount(x) === value));
    if (excerpt) return { id: doc.id, file: doc.file, version: doc.version, excerpt: excerpt.trim().slice(0, 500) };
  }
}

export function budgetReport(text: string, docs: Document[] = []): BudgetDetail {
  let column = -1, label = 0, phase = -1, example = false, exampleTable = false, request: number | undefined;
  let outsideTable = false, summaryTable = false, caption = '';
  const rows: BudgetDetail['rows'] = [], totals = new Map<string, number>(), issues: string[] = [];
  const headings: string[] = [];
  let rollup = false, scenarios = false;
  const seen = new Map<string, number>();
  let intro = '', phaseHeading = '';
  for (const raw of text.split('\n')) {
    const line = raw.replaceAll('*', '').trim();
    if (!line.includes('|')) {
      column = -1; rollup = false; scenarios = false;
      const h = /^(#+)\s+(.+)/.exec(line);
      if (h) { headings.length = h[1]!.length - 1; headings.push(h[2]!); example = headings.some((x) => scenario.test(x)); phaseHeading = headings.findLast((x) => /^phase\s+[\w-]+/i.test(x))?.match(/^phase\s+[\w-]+/i)?.[0] ?? ''; intro = ''; caption = ''; }
      else if (/^table\s+\d+[.:]/i.test(line)) { caption = line; intro = ''; }
      else if (line) intro = line;
      if (line.match(money) && (example || scenario.test(line) || limit.test(line))) rows.push({ line, kind: 'Scenario or limit' });
      else if (/^(?:actual |total |NSF )*request(?:ed)?\s*[:=]/i.test(line)) request = amount(line.split(/[:=]/)[1] ?? '');
      continue;
    }
    const cells = line.replace(/^\||\|$/g, '').split('|').map((x) => x.trim());
    // Some budgets have a second table that restates the same lines by year.
    if (/^(item|category|description)$/i.test(cells[0] ?? '') && cells.some((x) => /^year \d+$/i.test(x)) &&
        cells.some((x) => /^(?:\w+ years|total|overall|all years)$/i.test(x))) {
      rollup = true; scenarios = false; column = -1; continue;
    }
    if (rollup) {
      if (!line.match(money) && cells[0]) scenarios = /\b(?:scenarios?|single changes|sensitivity|what.if|hypothetical)\b/i.test(cells[0]);
      if (line.match(money)) rows.push({ line, kind: scenarios || limit.test(line) || scenario.test(line) ? 'Scenario or limit' : 'Summary' });
      continue;
    }
    const header = cells.findIndex((x) => /^(?:(?:estimated|illustrative) )?(?:amount|total cost|extended cost|cost|price|request)(?:\s*\(.*\))?$/i.test(x));
    if (header >= 0 && cells.some((x) => /item|category|description|quantity|line|rate/i.test(x))) {
      column = header; label = Math.max(0, cells.findIndex((x) => /item|category|description|line/i.test(x)));
      phase = cells.findIndex((x) => /^phase$/i.test(x));
      exampleTable = example || scenario.test(line) || scenario.test(caption) || scenario.test(intro);
      // A note about a single excluded item need not describe the next table.
      outsideTable = headings.some((x) => outside.test(x)) || outside.test(caption);
      // A reconciliation table repeats the request in different groupings.
      // Its rows must not become a second set of purchases.
      const itemized = cells.some((c) => /\b(?:quantity|qty|effort|rate|unit price|source|quote)\b/i.test(c));
      summaryTable = !itemized && (cells.some((c) => /^formula or rule$/i.test(c)) ||
        /\brequest totals\b/i.test(caption || headings.at(-1) || ''));
      intro = caption = ''; continue;
    }
    const item = cells[label] ?? '';
    if (column < 0) { intro = caption = ''; continue; }
    if (!item && /\b(?:subtotal|total)\b/i.test(cells[0] ?? '')) rows.push({ line, kind: 'Summary' });
    if (!item || /^[-:]+$/.test(item)) continue;
    const value = amount(cells[column] ?? ''), group = cells[phase] || phaseHeading;
    if (outsideTable || outside.test(cells[column] ?? '')) { rows.push({ line, kind: 'Outside request' }); continue; }
    if (exampleTable || scenario.test(line) || limit.test(line)) { rows.push({ line, kind: 'Scenario or limit' }); continue; }
    if (summaryTable) {
      if (/^(?:total request|request total|total requested|total)$/i.test(item) && value !== undefined) request = value;
      rows.push({ line, kind: 'Summary' }); continue;
    }
    if (/\b(?:subtotal|total|request)\b/i.test(item)) {
      if (value !== undefined) {
        const part = group || item.match(/phase\s+[\w-]+/i)?.[0] || '';
        if (part) totals.set(part.toLowerCase().replace(/^phase\s+/, ''), value);
        else if (!/subtotal/i.test(item)) request = value;
      }
      rows.push({ line, kind: 'Summary' }); continue;
    }
    const source = value !== undefined && support(item, value, line, docs);
    const prior = seen.get(line);
    if (prior === undefined) seen.set(line, rows.length + 1);
    else issues.push('Row ' + (rows.length + 1) + ' repeats row ' + prior + '. Both count until reviewed');
    rows.push({ line, group, ...(value !== undefined ? { value } : {}), ...(source ? { source } : {}),
      kind: source ? 'Verified price' : value === undefined ? 'Missing amount' : 'Amount without supporting quote or rate' });
  }
  const items = rows.filter((r) => r.group !== undefined), priced = items.filter((r) => r.value !== undefined).length;
  const verified = items.filter((r) => r.source).length, missing = items.length - priced;
  const capText = /(?:ceiling|cap|maximum request)\D{0,22}\$\s*([\d,]+(?:\.\d+)?)|\$\s*([\d,]+(?:\.\d+)?)\s+(?:total\s+)?(?:ceiling|cap)/i.exec(text);
  const cap = capText && amount(capText[1] ?? capText[2]!);
  if (priced && !missing) {
    const total = items.reduce((sum, r) => sum + r.value!, 0);
    if (cap != null && total > cap) issues.push('listed costs exceed the ceiling');
    if (request !== undefined) issues.push(Math.abs(total - request) >= 0.005 ? 'line amounts disagree with the request' : 'line amounts match the request');
    for (const [key, expected] of totals) {
      const lines = items.filter((r) => r.group?.toLowerCase().replace(/^phase\s+/, '') === key);
      if (!lines.length) issues.push('cannot identify lines for ' + key);
      else if (Math.abs(lines.reduce((sum, r) => sum + r.value!, 0) - expected) >= 0.005) issues.push(key + ' subtotal disagrees with line amounts');
    }
  }
  const status = !priced ? 'Unpriced' : missing ? 'Partially priced' : 'Line amounts present';
  const counts = priced + ' priced, ' + missing + (missing === 1 ? ' missing amount' : ' missing amounts');
  const summary = [status, counts, verified + ' verified prices', ...issues].join(' · ') + '. Verify quotes, rates and totals.';
  return { summary, verified, rows };
}

export const budgetStatus = (text: string) => budgetReport(text).summary;
