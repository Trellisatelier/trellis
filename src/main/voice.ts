// Turns what was said into text on this computer, with Whisper, as Infinitary does. The model is downloaded once. A process
// of its own (voiceHelper.ts) holds it while it is needed, so that the window never waits for it. The sound stays in memory.
import { createHash } from 'node:crypto';
import { createReadStream, statSync } from 'node:fs';
import { mkdir, open, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Plain, type VoiceView } from '../shared/types.ts';

export const MODEL = 'whisper-large-v3-turbo';
export type ModelFile = [name: string, bytes: number, sha256: string];
/** Exactly this version, and exactly the files that whisper.ts opens. */
export const FROM = 'https://huggingface.co/onnx-community/whisper-large-v3-turbo/resolve/360ebcde2559d60bb474678be3c1de9ef347d01a';
export const FILES: ModelFile[] = [
  ['config.json', 1_332, '35cd83669f75bc2867f3b3a4461850392d5e308cd6ea951c3700539883c28df1'],
  ['generation_config.json', 3_897, '16f95291d2f47c944d3c2b19390bba7965666555c1ea2a0bdc850d1fab45612f'],
  ['preprocessor_config.json', 340, '7ccc62c6f2765af1f3b46c00c9b5894426835a05021c8b9c01eecb6dfb542711'],
  ['tokenizer_config.json', 282_843, '844b642c73a91359722f47b35705f7174686df33d252695d8572cf9ac03a6389'],
  ['tokenizer.json', 2_480_617, '6d8cbd7cd0d8d5815e478dac67b85a26bbe77c1f5e0c6d76d1ce2abc0e5f21ca'],
  ['onnx/decoder_model_merged_q4.onnx', 334_147_222, '8b933ac24074a24a1635084d06a4ed37e387ef22d980f184a5fc27418e9ceeb8'],
  ['onnx/encoder_model_fp16.onnx', 1_274_342_603, 'fdadc70836e6b028fd5e580417c312208dad073d2d01e509e2d127c1373399d8'],
];

const RATE = 16_000, MOST = 6 * 60 * RATE; // the window stops after five minutes
const IDLE = 3 * 60_000, SLOW = 3 * 60_000;
const size = (path: string) => { try { return statSync(path).size; } catch { return 0; } };

/** Whether nobody spoke: even the loudest quarter of a second is quiet. Whisper would make up words for it. */
export function silent(sound: Float32Array): boolean {
  for (let i = 0; i < sound.length; i += RATE / 4) { let n = 0; const part = sound.subarray(i, i + RATE / 4); for (const x of part) n += x * x; if (Math.sqrt(n / part.length) >= 0.006) return false; }
  return true;
}
/** What Whisper writes when it hears only noise. */
const NOISE = new Set(['', 'you', 'thank you', 'thank you very much', 'thanks for watching', 'thank you for watching', 'please subscribe', 'music', 'applause', 'blank audio']);
export const real = (text: string) => (NOISE.has(text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()) ? '' : text.trim());

export type Helper = { send: (m: { id: number; sound: Float32Array }) => void; stop: () => void };
export type StartHelper = (dir: string, said: (m: { id: number; text?: string; error?: string }) => void, gone: () => void) => Helper;

export class Voice {
  private got: number | undefined; private problem = '';
  private helper: Helper | undefined; private idle: NodeJS.Timeout | undefined; private n = 0;
  private waiting = new Map<number, { ok: (text: string) => void; no: (e: Error) => void }>();
  private dir: string; private start: StartHelper; private from: string; private files: ModelFile[]; private works: boolean;
  constructor(dir: string, start: StartHelper, from = FROM, files = FILES, works = process.platform !== 'darwin' || process.arch === 'arm64') { this.dir = dir; this.start = start; this.from = from; this.files = files; this.works = works; }

  view(): VoiceView {
    if (!this.works) return { state: 'cannot', part: 0, bytes: 0, problem: 'Speaking works only on a Mac with an Apple chip.' }; // ponytail: no build of the library for Intel; Infinitary runs it in the window there
    const bytes = this.files.reduce((n, f) => n + f[1], 0), ready = this.files.every(([name, n]) => size(join(this.dir, name)) === n);
    return { state: ready ? 'ready' : this.got === undefined ? 'missing' : 'getting', part: (this.got ?? 0) / (bytes || 1), bytes, problem: this.problem };
  }

  /** Downloads what is missing. After an interruption it goes on where it stopped. */
  async download(): Promise<void> {
    if (this.view().state !== 'missing') return;
    this.got = 0; this.problem = ''; let done = 0;
    try { for (const f of this.files) { if (size(join(this.dir, f[0])) !== f[1]) await this.one(f, done); done += f[1]; this.got = done; } }
    catch (e) { const full = (e as NodeJS.ErrnoException).code === 'ENOSPC'; if (!full && !(e instanceof Plain)) console.error(e); this.problem = e instanceof Plain ? e.message : full ? 'There is not enough free space on this Mac for the speech model.' : 'The speech model could not be downloaded. Check the internet connection. It goes on where it stopped.'; }
    finally { this.got = undefined; }
  }
  private async one([name, bytes, sha]: ModelFile, before: number): Promise<void> {
    const to = join(this.dir, name), part = `${to}.part`; await mkdir(dirname(to), { recursive: true });
    let have = size(part); if (have > bytes) have = 0; this.got = before + have;
    if (have < bytes) {
      const r = await fetch(`${this.from}/${name}`, have ? { headers: { range: `bytes=${have}-` } } : {}); if (!r.ok || !r.body) throw new Error(`${name}: ${r.status}`);
      if (r.status !== 206) have = 0;
      const file = await open(part, have ? 'a' : 'w');
      try { for await (const x of r.body) { await file.appendFile(x); have += x.length; this.got = before + Math.min(have, bytes); } } finally { await file.close(); }
    }
    const h = createHash('sha256'); for await (const x of createReadStream(part)) h.update(x as Buffer);
    if (h.digest('hex') !== sha) { await rm(part, { force: true }); throw new Plain('The speech model did not arrive as it should. Download it again.'); }
    await rename(part, to);
  }

  /** Loads the model while the person is still speaking. */
  warm(): void { if (!this.helper) this.ask(new Float32Array(RATE / 2)).catch((e) => console.error(e)); }

  async hear(sound: unknown): Promise<string> {
    if (!(sound instanceof Float32Array) || sound.length > MOST) throw new Plain('This recording cannot be used.');
    if (this.view().state !== 'ready') throw new Plain('The speech model has to be downloaded first.');
    if (sound.length < 0.4 * RATE || silent(sound)) return ''; // a key touched by accident
    return real(await this.ask(sound).catch((e) => { console.error(e); throw new Plain('Your words could not be recognized. Try again.'); }));
  }

  private ask(sound: Float32Array): Promise<string> {
    clearTimeout(this.idle); const id = ++this.n;
    return new Promise<string>((ok, no) => {
      this.waiting.set(id, { ok, no });
      this.helper ??= this.start(this.dir, (m) => { const w = this.waiting.get(m.id); this.waiting.delete(m.id); if (typeof m.text === 'string') w?.ok(m.text); else w?.no(new Error(m.error ?? 'no words')); }, () => { this.helper = undefined; this.fail('The helper stopped.'); });
      this.helper.send({ id, sound }); const late = setTimeout(() => { if (this.waiting.has(id)) this.stop(); }, SLOW); late.unref();
    }).finally(() => { if (!this.waiting.size) { clearTimeout(this.idle); this.idle = setTimeout(() => this.stop(), IDLE); this.idle.unref(); } });
  }
  private fail(why: string) { const all = [...this.waiting.values()]; this.waiting.clear(); for (const w of all) w.no(new Error(why)); }
  stop(): void { const h = this.helper; this.helper = undefined; h?.stop(); this.fail('It took too long.'); }
}
