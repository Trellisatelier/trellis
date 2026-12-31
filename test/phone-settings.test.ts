import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { sha } from '../src/engine/project.ts';
import { fakes } from './fakes.ts';
import { make, REPORT } from './make.ts';
import { launch } from './window.ts';

test('mobile navigation keeps drafts and fits long names in Settings, menus and All projects', { timeout: 45000 }, async () => {
  const data = mkdtempSync(join(tmpdir(), 'trellis-settings-'));
  const current = make(join(data, 'Current'), [], {}, 'A comparative study of school start times and student attendance across a large group of districts');
  const attempt = current.begin('report');
  writeFileSync(join(current.attemptDir(attempt), 'Report.md'), REPORT);
  current.update(attempt, { state: 'ready', sha: sha(REPORT), results: [{ check: 'Evidence', by: 'program', pass: true, reason: 'Verified' }] });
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
    await phone.until("document.querySelector('#question') && !document.querySelector('.load')");
    // Use the app's mobile CSS, including its larger native form controls.
    await phone.run("document.documentElement.dataset.ios = ''");
    await phone.type('#question', 'Unfinished project');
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

    await phone.resize(320, 365);
    await phone.run("document.documentElement.style.zoom = '1.25'; document.documentElement.style.setProperty('--zoom', '1.25')");
    await phone.click('Appearance');
    await phone.until("document.querySelector('.opts .fnt')");
    await phone.settle();
    assert.ok(await phone.run("const page = document.querySelector('main.page'); return page.scrollWidth <= page.clientWidth"));
    await phone.click('Settings');
    await phone.until("document.querySelector('#question')?.offsetWidth");
    assert.ok(await phone.run("const page = document.querySelector('main.page'); return page.scrollWidth <= page.clientWidth"));
    assert.equal(await phone.run("return document.querySelector('#question').value"), 'Unfinished project');
    await phone.resize(768, 800);
    await phone.run("document.documentElement.style.zoom = '1'; document.documentElement.style.setProperty('--zoom', '1')");
    await phone.click('All projects');
    await phone.until("document.querySelectorAll('.prow').length === 2");
    await phone.click('Settings');
    await phone.click('Settings');
    await phone.until("document.querySelector('main.every')");
    assert.ok(await phone.run("return [...document.querySelectorAll('.prow')].every(row => row.scrollWidth <= row.clientWidth)"));

    await phone.run("document.querySelector('.switcher').click()");
    await phone.until("document.querySelector('.goalrow')");
    await phone.type('#chat', 'Just for this project');
    await phone.run("document.querySelector('.switcher').click()");
    await phone.until("document.querySelector('.menu')");
    // Supply the system insets that the browser test window lacks, including a landscape cutout.
    for (const [width, height, zoom, top, bottom, side] of [[768, 800, 1, 24, 20, 0], [375, 667, 1.25, 54, 34, 0], [844, 390, 1, 0, 21, 59], [320, 300, 1.25, 0, 0, 0]] as const) {
      await phone.run(`
        const root = document.documentElement.style;
        root.zoom = '${zoom}'; root.setProperty('--zoom', '${zoom}');
        root.setProperty('--safe-top', '${top / zoom}px'); root.setProperty('--safe-bottom', '${bottom / zoom}px');
        root.setProperty('--safe-left', '${side / zoom}px'); root.setProperty('--safe-right', '${side / zoom}px');
      `);
      await phone.resize(width, height);
      await phone.settle();
      assert.ok(await phone.run(`
        const app = document.querySelector('.app').getBoundingClientRect();
        const header = document.querySelector('.top').getBoundingClientRect();
        // On a browser phone the composer scrolls inside the overview. Check its visible viewport.
        const content = document.querySelector('.phone-overview, .foot').getBoundingClientRect();
        const menu = document.querySelector('.menu');
        const r = menu.getBoundingClientRect();
        return app.top === 0 && Math.abs(app.bottom - innerHeight) < 1 &&
          header.top >= ${top} - 1 && content.bottom <= innerHeight - ${bottom} + 1 &&
          r.left >= ${side} && r.right <= innerWidth - ${side} && r.top >= ${top} && r.bottom <= innerHeight - ${bottom} &&
          menu.scrollWidth <= menu.clientWidth && menu.clientHeight > 0;
      `), `Full screen and safe controls at ${width}×${height} with ${zoom}x text`);
    }
    await phone.click('ProjectXXX');
    await phone.until("document.querySelector('.switcher span')?.innerText.startsWith('ProjectXXX')");
    assert.equal(await phone.run("return document.querySelector('#chat').value"), '');
    await phone.run("document.querySelector('.switcher').click()");
    await phone.click('A comparative study');
    await phone.until("document.querySelector('.switcher span')?.innerText.startsWith('A comparative')");
    assert.equal(await phone.run("return document.querySelector('#chat').value"), 'Just for this project');
    await phone.click('Review draft');
    await phone.until("document.querySelector('.flag-nav')");
    assert.ok(await phone.run("const body = document.querySelector('.sheet .scr'); return body.scrollWidth <= body.clientWidth"));

    // The tablet composer should stay attached to this step when opening history.
    await phone.resize(834, 1100);
    await phone.until("document.querySelector('.foot #chat')");
    assert.equal(await phone.run("return document.querySelector('#chat').value"), '');
    await phone.type('#chat', 'Only for the report');
    await phone.click('Conversation');
    await phone.until("document.querySelector('[aria-label=Conversation]')?.getAttribute('aria-pressed') === 'true'");
    assert.equal(await phone.run("return document.querySelector('#chat').value"), 'Only for the report');
    await phone.click('Conversation');
    await phone.until("document.querySelector('.flag-nav')");
    await phone.click('Overview');
    assert.equal(await phone.run("return document.querySelector('#chat').value"), 'Just for this project');
  } finally {
    await phone?.close();
    await host.close();
    rmSync(data, { recursive: true, force: true });
  }
});
