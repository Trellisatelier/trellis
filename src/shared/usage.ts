import type { Event } from './types.ts';

export type StepCall = {
  model: string;
  step: string;
  attempt: string;
  tryNo: number;
  elapsedMs?: number;
  tokens?: number;
};

const count = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0;

/** Only use provider-reported totals. Cache reads already included in the
 * input count (Codex) must not be counted twice. */
export function reportedTokens(usage: unknown): number | undefined {
  if (!usage || typeof usage !== 'object') return;
  const u = usage as Record<string, unknown>;
  if (count(u.total_tokens)) return u.total_tokens;
  const input = u.input_tokens ?? u.prompt_tokens, output = u.output_tokens ?? u.completion_tokens;
  const read = u.cache_read_input_tokens ?? 0, write = u.cache_creation_input_tokens ?? 0;
  if (!count(input) || !count(output) || !count(read) || !count(write)) return;
  const total = input + output + read + write;
  return count(total) ? total : undefined;
}

export function usageSummary(events: Event[]) {
  const calls = events.flatMap((e) => e.call && typeof e.call.model === 'string' ? [e.call] : []);
  const totals = new Map<string, { calls: number; timed: number; elapsedMs: number; reported: number; tokens: number }>();
  for (const c of calls) {
    const row = totals.get(c.model) ?? { calls: 0, timed: 0, elapsedMs: 0, reported: 0, tokens: 0 };
    row.calls++;
    if (count(c.elapsedMs)) { row.timed++; row.elapsedMs += c.elapsedMs; }
    if (count(c.tokens)) { row.reported++; row.tokens += c.tokens; }
    totals.set(c.model, row);
  }
  const retries = new Set(calls.filter((c) => c.tryNo > 1).map((c) => c.attempt + '/' + c.tryNo));
  return { calls: calls.length, retries: retries.size, totals };
}
