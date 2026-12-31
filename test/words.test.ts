// The words of the window in other languages, and what the build step does to the code.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { gaps, texts, translate } from '../build/words.ts';
import { forReader, writeIn } from '../src/engine/language.ts';
import { LANGUAGES } from '../src/shared/languages.ts';
import { listed, said, speak, t, tx } from '../src/shared/words.ts';
import { fontOf, isFamily } from '../src/ui/look.ts';

const WORDS = join(import.meta.dirname, '../src/words'), load = (tag: string): Record<string, string> => JSON.parse(readFileSync(join(WORDS, `${tag}.json`), 'utf8'));
afterEach(() => speak('en'));

test('every language has the words of the window, with every gap in its place', () => {
  const all = texts(); assert.ok(all.length > 1000); assert.deepEqual(readdirSync(WORDS).sort(), Object.keys(LANGUAGES).filter((x) => x !== 'en').map((x) => `${x}.json`).sort());
  assert.deepEqual(all.filter((k) => /&amp;/i.test(k)), [], 'extracted UI strings must never contain literal &amp;');
  for (const tag of Object.keys(LANGUAGES)) if (tag !== 'en') {
    const w = load(tag), left = all.filter((k) => !w[k]);
    assert.ok(left.length <= all.length * 0.02, `${tag} lacks ${left.length} texts, such as "${left[0]}". Run: npm run words`);
    for (const [k, x] of Object.entries(w)) {
      assert.equal(gaps(x), gaps(k), `${tag}: ${k}`);
      assert.ok(!/&amp;/i.test(k) && !/&amp;/i.test(x), `${tag} must not contain literal &amp;: ${k}`);
    }
  }
});

test('all connection, feedback and graph zoom controls are available in every language', () => {
  const files = ['Connections', 'GraphZoom'].map((name) => join(import.meta.dirname, '../src/ui', name + '.tsx'));
  const keys = new Set(files.flatMap((file) => translate(readFileSync(file, 'utf8'), file).keys));
  for (const key of texts()) if (/feedback|^Choose a (source step|destination for)|^(Connect|Done)$/i.test(key)) keys.add(key);
  for (const tag of Object.keys(LANGUAGES)) if (tag !== 'en') {
    const words = load(tag);
    assert.deepEqual([...keys].filter((key) => !words[key]), [], tag);
  }
});

test('JSX HTML entities such as &amp; are decoded into plain characters during translation', () => {
  const { code, keys } = translate('const a = <h1 title="Approved by &amp; reason">Warnings &amp; exceptions</h1>;', 'a.tsx');
  assert.deepEqual(keys, ['Approved by & reason', 'Warnings & exceptions']);
  assert.ok(!code.includes('&amp;'), code);
  assert.match(code, /_t\("Approved by & reason"\)/);
  assert.match(code, /_x\("Warnings & exceptions"\)/);
});

test('only the texts of the app are looked up, never what stands in a gap, a comparison or the code', () => {
  const { code, keys } = translate('const a = <p className="big text" title="Read it">You have <b>{s.name}</b> and {n} more. {r.reason}</p>, b = x === "On this page" ? `Open ${s.name}` : s.name, c = document.querySelector("Some Tag here"), d = open("checks"), e = ["checks", y ? "writes" : "checks"], f = <Page begin={y ? "look" : "agents"} />;', 'a.tsx');
  assert.deepEqual(keys, ['Read it', 'You have', 'and {0} more. {1}', 'Open {0}', 'writes', 'checks']); assert.match(code, /open\("checks"\), e = \["checks", y \? _t\("writes"\) : _t\("checks"\)\]/, 'an id stays'); assert.match(code, /\? "look" : "agents"/); assert.match(code, /<b>\{s\.name\}<\/b>/); assert.match(code, /_s\(r\.reason\)/); assert.match(code, /className="big text" title=\{_t\("Read it"\)\}/); assert.match(code, /x === "On this page" \? _t\("Open \{0\}", s\.name\) : s\.name/); assert.match(code, /querySelector\("Some Tag here"\)/);
});

test('a text a program wrote is recognized by its form, and other words stay as they are', () => {
  speak('de', load('de')); assert.equal(t('Open {0}', 'Read it'), load('de')['Open {0}']!.replace('{0}', 'Read it'), 'a name is never translated');
  for (const x of ['0 of 2 steps done · 3 of 3 inputs ready', 'All 4 checks passed.', '3 checks passed, 1 was only partially verified, 1 had nothing to check.', 'Claude Test 1 is writing Report', 'At most 2 pages', '1 exception and 2 warnings', 'You approved version 1 of Report']) assert.notEqual(said(x), x, x);
  for (const name of ['My own Report', 'Report']) assert.match(said(`Claude Test 1 is writing ${name}`), new RegExp(`Claude Test 1.*${name}`)); for (const x of ['The bus is late.', 'It compares both groups.', '']) assert.equal(said(x), x);
  assert.equal(listed(['A', 'B', 'C']), 'A, B und C'); assert.equal(said('1 sentence, 2 numbers, 2 assumptions'), '1 Satz, 2 Zahlen, 2 Annahmen'); assert.equal(said('It calculated 2 numbers and made 1 figure, twice with the same result.'), 'Es hat 2 Zahlen berechnet und 1 Abbildung erstellt, zweimal mit demselben Ergebnis.'); assert.equal(typeof tx('Open {0}', 'x'), 'string'); speak('en'); assert.equal(said('All 4 checks passed.'), 'All 4 checks passed.'); assert.equal(t('Open {0}', 'x'), 'Open x');
});

test('agents are told which language you read, and nothing is added in English', () => {
  assert.equal(forReader(), ''); writeIn('ja'); assert.match(forReader(), /The person reads Japanese/); writeIn('en'); assert.equal(forReader(), '');
});

test('a font is a name and nothing else', () => {
  assert.equal(fontOf('app', 'Avenir Next'), `"Avenir Next", 'Schibsted Grotesk Variable', system-ui, sans-serif`); assert.equal(fontOf('font', ''), 'inherit'); assert.match(fontOf('code', 'Menlo'), /^"Menlo", ui-monospace/);
  for (const bad of ['a";}body{display:none', 'x\\', 'a<b', '', 3, 'y'.repeat(101)]) assert.ok(!isFamily(bad)); assert.ok(isFamily('ヒラギノ角ゴ ProN'));
});
