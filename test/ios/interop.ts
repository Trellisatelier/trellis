// Exercise the native app's core with a real TLS server and a temporary project. No model calls.
import { execFile } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import assert from 'node:assert/strict';
import { Devices } from '../../src/main/devices.ts';

test('Swift verifies the Mac, uploads, passes binary data and events, resumes and handles removal', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'trellis-interop-')), executable = join(folder, 'Companion');
  const core = join(import.meta.dirname, '../../ios/Trellis/Core');
  process.env.TRELLIS_NET = '127.0.0.1:' + (41000 + process.pid % 9000);
  const attached = join(folder, 'Étude 1.md');
  writeFileSync(attached, 'Two groups.');
  const calls: unknown[][] = [];
  const host = new Devices({
    folder: join(folder, 'devices'), ui: join(folder, 'ui'), tailscale: '', changed() {},
    open: (tell) => ({
      async call(method, args) {
        calls.push([method, ...args]);
        if (method === 'addFiles') tell('talk', { text: 'Overview' });
        if (method === 'look') setTimeout(() => host.remove(host.view().list[0]!.id), 150);
        return { value: Buffer.from([1, 2]) };
      },
      close() {}, again() { tell('changed', { revision: 2 }); },
      take(name, bytes) {
        assert.equal(name, 'Étude 1.md');
        assert.equal(bytes.toString(), 'Two groups.');
        return 'upload-1';
      },
    }),
  });
  try {
    const files = readdirSync(core).filter((f) => f.endsWith('.swift')).map((f) => join(core, f));
    await promisify(execFile)('swiftc', ['-swift-version', '6', '-D', 'TRELLIS_TEST', '-parse-as-library', ...files, join(import.meta.dirname, 'Companion.swift'), '-o', executable]);
    const url = (await host.add('ios')).link!.invitation!.url;
    const probe = promisify(execFile)(executable, [attached], { timeout: 30_000 });
    probe.child.stdin!.end(url + '\n');
    await probe;
    assert.deepEqual(calls, [['addFiles', ['upload-1']], ['look']]);
    assert.equal(host.view().list.length, 0);
  } finally { host.close(); rmSync(folder, { recursive: true, force: true }); }
});
