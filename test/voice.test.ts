// Speaking instead of typing: the download, the helper, and the model itself where it is already on this computer.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { FILES, MODEL, real, silent, Voice, type ModelFile, type StartHelper } from '../src/main/voice.ts';
import { whisper } from '../src/main/whisper.ts';
import { insert } from '../src/ui/insert.ts';

const folder = () => mkdtempSync(join(tmpdir(), 'trellis-voice-')), exec = promisify(execFile), none: StartHelper = () => { throw new Error('not needed'); };
const data = Buffer.from('0123456789'.repeat(5000)), file = (name: string): ModelFile => [name, data.length, createHash('sha256').update(data).digest('hex')], loud = new Float32Array(16_000).fill(0.2);

test('the model is downloaded once, goes on after an interruption, and a damaged file is not used', async () => {
  const asked: string[] = []; let how: 'cut' | 'bad' | 'good' = 'cut';
  const host = createServer((q, r) => { asked.push(`${q.url} ${q.headers.range ?? ''}`); const from = Number(/=(\d+)/.exec(q.headers.range ?? '')?.[1] ?? 0); r.writeHead(from ? 206 : 200); if (how === 'cut') { r.write(data.subarray(0, 20_000)); setTimeout(() => r.destroy(), 100); } else r.end(how === 'bad' ? Buffer.alloc(data.length) : data.subarray(from)); }); await new Promise<void>((ok) => host.listen(0, '127.0.0.1', ok));
  const dir = join(folder(), 'm'), from = `http://127.0.0.1:${(host.address() as AddressInfo).port}`, v = new Voice(dir, none, from, [file('a.json'), file('onnx/b.onnx')], true), quiet = console.error; console.error = () => {};
  try {
    assert.deepEqual([v.view().state, v.view().bytes], ['missing', 100_000]); await assert.rejects(v.hear(loud), /has to be downloaded/);
    const going = v.download(); assert.equal(v.view().state, 'getting'); await v.download(); await going; assert.equal(asked.length, 1, 'only one download at a time'); assert.equal(v.view().state, 'missing'); assert.match(v.view().problem, /goes on where it stopped/);
    how = 'good'; await v.download(); assert.deepEqual(asked.slice(1), ['/a.json bytes=20000-', '/onnx/b.onnx ']); assert.deepEqual([v.view().state, v.view().problem], ['ready', '']); assert.deepEqual(readFileSync(join(dir, 'a.json')), data);
    how = 'bad'; const w = new Voice(join(folder(), 'm'), none, from, [file('a.json')], true); await w.download(); assert.equal(w.view().state, 'missing'); assert.match(w.view().problem, /did not arrive as it should/);
  } finally { console.error = quiet; host.close(); }
  assert.equal(new Voice(dir, none, from, [], false).view().state, 'cannot');
});

test('a helper that stops is explained, and started again', async () => {
  let started = 0, gone = () => {}; const v = new Voice(folder(), (_d, said, end) => { started++; gone = end; return { send: (m) => { if (started > 1) queueMicrotask(() => said({ id: m.id, text: ' Hello. ' })); }, stop: () => {} }; }, '', [], true), quiet = console.error; console.error = () => {};
  try { const lost = v.hear(loud); gone(); await assert.rejects(lost, /could not be recognized/); assert.equal(await v.hear(loud), 'Hello.'); assert.equal(started, 2); assert.equal(await v.hear(new Float32Array(16_000)), '', 'silence is not sent to it'); await assert.rejects(v.hear('x'), /cannot be used/); } finally { console.error = quiet; v.stop(); }
});

test('silence and noise give no words', () => {
  const late = new Float32Array(160_000); late.fill(0.05, 150_000); assert.deepEqual([silent(late), silent(new Float32Array(99)), silent(new Float32Array())], [false, true, true]);
  assert.deepEqual([real('Thank you.'), real(' [BLANK_AUDIO]'), real('谢谢。'), real('Thank you for the table.')], ['', '', '谢谢。', 'Thank you for the table.']);
});

// The model is 1.6 GB, so it is not downloaded for a test.
const dir = [process.env.TRELLIS_MODEL ?? '', join(homedir(), 'Library/Application Support/Trellis/models', MODEL)].find((d) => d && existsSync(join(d, FILES.at(-1)![0])));
test('spoken words become text on this computer, in the language they were said in', { skip: !dir, timeout: 60_000 }, async () => {
  const at = folder(), hear = await whisper(dir!), say = async (voice: string, words: string) => { const a = join(at, `${voice}.aiff`), b = join(at, `${voice}.wav`); await exec('/usr/bin/say', ['-v', voice, '-o', a, words]); await exec('/usr/bin/afconvert', ['-f', 'WAVE', '-d', 'LEF32@16000', '-c', '1', a, b]); const wav = readFileSync(b), i = wav.indexOf('data') + 8; return hear(new Float32Array(new Uint8Array(wav.subarray(i)).buffer.slice(0, (wav.length - i) & ~3))); };
  assert.match(await say('Samantha', 'Compare the three papers in a table.'), /compare the (three|3) papers in a table/i); assert.match(await say('Tingting', '请帮我比较这三篇论文的研究方法，并做成一个表格。'), /比较这三篇论文的研究方法/);
});

test('dictation replaces only the selected range in the draft', () => {
  assert.deepEqual(insert('Read this.', 5, 'the report', 9), { text: 'Read the report.', at: 15 });
  assert.deepEqual(insert('比较两篇论文', 2, '三篇', 4), { text: '比较三篇论文', at: 4 });
});

test('words go where the cursor is, with the spaces they need', () => {
  assert.deepEqual(insert('', 0, ' Hello. '), { text: 'Hello.', at: 6 });
  assert.deepEqual(insert('Read it. Then stop.', 8, 'Then write.'), { text: 'Read it. Then write. Then stop.', at: 20 });
  assert.deepEqual(insert('Look at (', 9, 'this'), { text: 'Look at (this', at: 13 });
  assert.deepEqual(insert('比较论文', 2, '三篇'), { text: '比较三篇论文', at: 4 });
});
