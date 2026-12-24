import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cells } from '../src/ui/table.ts';
import { claude } from '../src/agents/claude.ts';
import { codex } from '../src/agents/codex.ts';
import { pace, preset, usualOf } from '../src/shared/plan.ts';
import type { AgentInfo } from '../src/shared/types.ts';
import { CHOICES, chosen, colors, contrast, THEMES, USUAL } from '../src/ui/look.ts';
import { fakes } from './fakes.ts';

test('every theme can be read, with every choice of agent colors and pages', () => {
  for (const theme of Object.keys(THEMES)) for (const c of Object.keys(CHOICES.colors[2])) for (const pages of Object.keys(CHOICES.pages[2])) {
    const { stage, page } = colors({ ...USUAL, theme, colors: c, pages }), text = theme === 'contrast' ? 7 : 4.5, shape = theme === 'contrast' ? 4.5 : 3, say = (k: string) => `${theme} ${c} ${pages}: ${k}`;
    for (const [where, s] of [['stage', stage], ['page', page]] as const) {
      for (const k of ['ink', 'mut', 'low', 'ac', 'bad', 'warn', 'ok'] as const) for (const on of ['bg', 'card', 'tint', 'hov'] as const) assert.ok(contrast(s[k], s[on]) >= text, say(`${where} ${k} on ${on}`));
      for (const k of ['claude', 'codex', 'gemini', 'you', 'comp', 'fld', 'openrouter', 'grok', 'kimi', 'opencode', 'bedrock', 'custom'] as ('claude')[]) assert.ok(contrast(s[k], s.bg) >= shape && contrast(s[k], s.card) >= shape, say(`${where} ${k}`)); assert.ok(contrast(s.onac, s.ac) >= 4.5, say(`${where} button`));
    }
    assert.ok(contrast(stage.ring, stage.bg) >= shape && contrast(stage.k1, stage.bg) >= 3, say('outlines')); assert.ok(contrast(stage.faint, stage.bg) >= 2.3, say('strands not started'));
  }
  const { stage, page } = colors({ ...USUAL, theme: 'loom' }); assert.equal(USUAL.theme, 'linen'); assert.deepEqual([stage.bg, stage.mut, stage.card, stage.ac, page.bg, page.ac, page.claude], ['#17122d', '#a8a5b8', '#241f3a', '#b3a8ff', '#ffffff', '#5446c2', '#d8502f']); // the look that was approved
  // Default light themes (Linen, Daylight) and light page surfaces lift metadata contrast comfortably above 6:1
  for (const lightTheme of ['linen', 'daylight'] as const) {
    const res = colors({ ...USUAL, theme: lightTheme });
    for (const on of ['bg', 'card', 'tint', 'hov'] as const) {
      assert.ok(contrast(res.stage.mut, res.stage[on]) >= 6, `${lightTheme} stage.mut on ${on}`);
      assert.ok(contrast(res.page.mut, res.page[on]) >= 6, `${lightTheme} page.mut on ${on}`);
      assert.ok(contrast(res.stage.low, res.stage[on]) >= 5, `${lightTheme} stage.low on ${on}`);
    }
  }
});

test('saved appearance, size, high-contrast, motion, and font preferences are preserved and validated safely', () => {
  const saved = new Map<string, string>();
  const orig = globalThis.localStorage;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => saved.get(k) ?? null,
      setItem: (k: string, v: string) => { saved.set(k, v); },
      removeItem: (k: string) => { saved.delete(k); },
    },
  });
  try {
    saved.set('look', JSON.stringify({ theme: 'contrast', size: 'xl', width: 'wide', pages: 'match', motion: 'off', colors: 'clear', strand: 'solid', info: 'names', app: 'system', font: 'easy', code: 'Menlo' }));
    const got = chosen();
    assert.deepEqual(got, { theme: 'contrast', size: 'xl', width: 'wide', pages: 'match', motion: 'off', colors: 'clear', strand: 'solid', info: 'names', app: 'system', font: 'easy', code: 'Menlo' });

    // Unknown or unsafe saved values fall back to safe defaults without crashing
    saved.set('look', JSON.stringify({ theme: 'unknown', size: 'huge', motion: 'invalid', app: 'bad;body{}' }));
    const fallback = chosen();
    assert.equal(fallback.theme, USUAL.theme);
    assert.equal(fallback.size, USUAL.size);
    assert.equal(fallback.motion, USUAL.motion);
    assert.equal(fallback.app, USUAL.app);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: orig });
  }
});

test('what is left comes from the agents themselves, and nothing breaks without it', async () => {
  const usage = { five_hour: { utilization: 2, resets_at: '2026-12-22T13:10:00Z' }, seven_day: { utilization: 54.6, resets_at: '2026-12-27T16:00:00Z' }, seven_day_opus: null }, f = fakes({ turns: [], usage }, { turns: [], limits: { primary: { usedPercent: 26, windowDurationMins: 10080, resetsAt: 1798322260 }, secondary: { usedPercent: 101, windowDurationMins: 300, resetsAt: null } } }); process.env.PATH = f.env.PATH; process.env.SHELL = f.env.SHELL;
  assert.deepEqual(await Promise.all([claude.allowance!(), codex.allowance!()]), [[{ minutes: 300, left: 98, until: '2026-12-22T13:10:00Z' }, { minutes: 10080, left: 45, until: '2026-12-27T16:00:00Z' }], [{ minutes: 300, left: 0, until: '' }, { minutes: 10080, left: 74, until: '2026-12-26T21:57:40.000Z' }]]);
  f.set({ turns: [] }, { turns: [] }); assert.deepEqual(await Promise.all([claude.allowance!(), codex.allowance!()]), [[], []]);
});

test('an allowance says whether it lasts', () => {
  const now = Date.parse('2026-12-22T10:00:00Z'), at = (left: number, hours: number, minutes = 300) => pace({ minutes, left, until: new Date(now + hours * 3_600_000).toISOString() }, now)?.says ?? null;
  assert.deepEqual([at(50, 2.5), at(49.5, 2.5), at(90, 1), at(20, 2.5), at(0, 2), at(40, 5)], ['On pace', 'On pace', 'On pace', 'Empty in about 38 min at this pace', 'Used up', null]);
  assert.equal(at(39, 5 * 24, 10080), 'Empty in about 1 d 6 h at this pace'); assert.equal(pace({ minutes: 300, left: 40, until: '' }, now), null);
});

test('setting every model at once follows what the agents offer', () => {
  const is = (provider: 'claude' | 'codex') => ({ provider, model: '', name: '', effort: '' });
  const m = (id: string, about: string, efforts = ['low', 'medium', 'high']) => ({ id, name: id, about, efforts, effort: 'medium' }), all: AgentInfo[] = [{ provider: 'claude', ok: true, note: '', models: [m('big', 'For complex work'), m('small', 'Most efficient for simpler tasks')] }, { provider: 'codex', ok: true, note: '', models: [m('only', 'For work', [])] }];
  assert.deepEqual((['best', 'balanced', 'saving'] as const).map((k) => { const c = preset(all, is('claude'), k)!; return [c.model, c.effort]; }), [['big', 'high'], ['big', 'medium'], ['small', 'low']]); assert.equal(preset(all, is('codex'), 'saving')!.model, 'only'); assert.equal(preset(all, is('codex'), 'best')!.effort, 'medium'); assert.equal(preset([], is('codex'), 'best'), undefined);
});

test('the models for new work are your choice as long as they are offered', () => {
  const m = (id: string, efforts: string[] = []) => ({ id, name: id, efforts, effort: efforts[0] ?? '' }), all: AgentInfo[] = [{ provider: 'claude', ok: true, note: '', models: [m('big', ['high', 'medium']), m('small')] }, { provider: 'codex', ok: true, note: '', models: [m('gpt')] }], c = (provider: 'claude' | 'codex', model: string) => ({ provider, model, name: model, effort: 'low' });
  const names = (x: ReturnType<typeof usualOf>) => x && [x.coordinator.model, x.coordinator.effort, x.worker.model, x.checker.model];
  assert.deepEqual(names(usualOf(all, {})), ['big', 'medium', 'big', 'gpt']); assert.deepEqual(names(usualOf(all, { coordinator: c('codex', 'gpt'), worker: c('codex', 'gpt'), checker: c('claude', 'small') })), ['gpt', 'low', 'gpt', 'small']);
  assert.deepEqual(names(usualOf(all, { worker: c('claude', 'gone'), checker: c('codex', 'gpt') })), ['big', 'medium', 'big', 'gpt']); assert.equal(usualOf([all[0]!, { ...all[1]!, ok: false }], {}), null);
});

test('a data file is read as a table, with quoted cells', () => {
  assert.deepEqual(cells('\uFEFFa,b\r\n"x, ""y""\nz",2\n\n3,', ',', 9), [['a', 'b'], ['x, "y"\nz', '2'], ['3', '']]);
  assert.deepEqual(cells('a\tb\n1\t2\n3\t4', '\t', 2), [['a', 'b'], ['1', '2']]);
});
