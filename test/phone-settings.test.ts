import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fakes } from './fakes.ts';
import { make } from './make.ts';
import { launch } from './window.ts';

test('phone settings fit long project names and keep the project picker usable', { timeout: 45000 }, async () => {
  const data = mkdtempSync(join(tmpdir(), 'trellis-settings-'));
  const current = make(join(data, 'Current'), [], {}, 'A comparative study of school start times and student attendance across a large group of districts');
  const other = make(join(data, 'Other'), [], {}, 'Project' + 'X'.repeat(90));
  const recent = [current, other].map(({ project, folder }) => ({ id: project.id, folder, name: project.name }));
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: current.folder, recent }));
  const at = '127.0.0.1:' + (24000 + process.pid % 8000);
  const host = await launch({ ...fakes({ turns: [] }).env, TRELLIS_DATA: data, TRELLIS_NET: at });
  let phone: typeof host | undefined;
  try {
    await host.project();
    const page = await host.run(`const link = (await window.trellis.addDevice()).link; return 'https://${at}/#' + link.code`);
    phone = await launch({ TRELLIS_PAGE: page }, [375, 667], true);
    await phone.until(`document.querySelector('.join input')?.value.length===8`);
    await phone.click('Connect');
    await phone.project();
    // Use the app's mobile CSS, including its larger native form controls.
    await phone.run("document.documentElement.dataset.ios = ''");
    await phone.click('Settings');
    await phone.until("document.querySelector('.setn')");
    await phone.click('Agents and models');
    await phone.until("document.querySelector('.proj-pick select')?.options.length === 2");
    for (const [width, zoom] of [[375, 1], [320, 1.25], [768, 1]] as const) {
      await phone.resize(width, 800);
      await phone.run(`document.documentElement.style.zoom = '${zoom}'; document.documentElement.style.setProperty('--zoom', '${zoom}')`);
      for (const { folder, name } of recent) {
        await phone.run(`
          const select = document.querySelector('.proj-pick select');
          select.value = ${JSON.stringify(folder)};
          select.dispatchEvent(new Event('change', { bubbles: true }));
        `);
        await phone.settle();
        assert.equal(await phone.run("return document.querySelector('.override-ctx b').textContent"), name);
        assert.ok(await phone.run(`
          const page = document.querySelector('.page');
          const select = page.querySelector('.proj-pick select');
          const bounds = select.getBoundingClientRect();
          const card = select.closest('.set-card').getBoundingClientRect();
          // WebKit can include the selected option in the page's overflow even when its box fits.
          return getComputedStyle(select).overflowX !== 'visible' &&
            page.scrollWidth <= page.clientWidth && bounds.left >= card.left &&
            bounds.right <= card.right && bounds.width > 0 && bounds.height >= 44;
        `), `Project picker at ${width}px with ${zoom}x text`);
      }
    }
  } finally {
    await phone?.close();
    await host.close();
    rmSync(data, { recursive: true, force: true });
  }
});
