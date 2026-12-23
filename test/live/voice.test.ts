// From the microphone to the words in the box, with the real speech model. TRELLIS_MODEL is its folder; TRELLIS_APP tests the packaged app.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, symlinkSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { MODEL } from '../../src/main/voice.ts';
import { fakes } from '../fakes.ts';
import { launch } from '../window.ts';

const model = process.env.TRELLIS_MODEL ?? join(homedir(), 'Library/Application Support/Trellis/models', MODEL), exec = promisify(execFile), folder = () => mkdtempSync(join(tmpdir(), 'trellis-voice-'));
for (const [voice, words, want] of [['Samantha', 'Compare the three papers in a table.', /three papers in a table/i], ['Tingting', '请比较这三篇论文，然后写一页总结。', /三篇论文/]] as const)
  test(`${voice} is understood`, { skip: !process.env.TRELLIS_LIVE || !existsSync(model), timeout: 60_000 }, async () => {
    const dir = folder(), data = folder(), a = join(dir, 'a.aiff'), wav = join(dir, 'b.wav'); await exec('/usr/bin/say', ['-v', voice, '-o', a, `${words} [[slnc 1500]]`]); await exec('/usr/bin/afconvert', ['-f', 'WAVE', '-d', 'LEI16@48000', '-c', '1', a, wav]);
    mkdirSync(join(data, 'models')); symlinkSync(model, join(data, 'models', MODEL)); const w = await launch({ ...fakes({ turns: [{}] }).env, TRELLIS_DATA: data, TRELLIS_HOME: folder(), TRELLIS_MIC: 'yes', SOUND: wav });
    try {
      await w.until(`document.querySelector('#question')&&!document.querySelector('.load')`); await w.click('Speak'); await w.until(`document.querySelector('.rec time')?.innerText==='0:05'`); const t = Date.now(); await w.click('Done speaking'); await w.until(`document.querySelector('#question').value||document.querySelector('.heard')`, 30_000);
      const got = await w.run(`return document.querySelector('#question').value||document.querySelector('.heard').innerText`) as string; console.log(`${Date.now() - t} ms: ${got}`); assert.match(got, want); assert.deepEqual(w.problems, []);
    } finally { await w.close(); }
  });
