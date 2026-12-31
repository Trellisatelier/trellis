import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fakes } from './fakes.ts';
import { make, step } from './make.ts';
import { supportsRounds } from '../src/ui/ios.ts';
import { launch } from './window.ts';

test('paired touch graphs pinch independently, fit the viewport and edit feedback on the Mac', { timeout: 45000 }, async () => {
  const data = mkdtempSync(join(tmpdir(), 'trellis-touch-')), study = make(join(data, 'Study'));
  study.change([{ do: 'add', id: 'review', set: step({ name: 'Review', needs: ['report'] }) }]);
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ last: study.folder }));
  const at = '127.0.0.1:' + (32000 + process.pid % 6000);
  const host = await launch({ ...fakes({ turns: [] }).env, TRELLIS_DATA: data, TRELLIS_NET: at });
  let phone: typeof host | undefined;
  try {
    await host.project();
    assert.equal(await host.run('return (await window.trellis.start()).workflowLoops'), true);
    const page = await host.run(`const link=(await window.trellis.addDevice()).link;return 'https://${at}/#'+link.code`);
    phone = await launch({ TRELLIS_PAGE: page }, [390, 844], true);
    await phone.enableTouch();
    await phone.until("document.querySelector('.join input')?.value.length===8");
    // The initial /me request returns 401 until the browser has paired.
    assert.ok(phone.problems.splice(0).every((error) => error.includes('401 (Unauthorized)')));
    await phone.click('Connect');
    await phone.project();
    await phone.run("document.documentElement.dataset.ios=''");
    await phone.click('Weave');
    await phone.until("document.querySelector('.map.zoomable')");
    for (const [width, height] of [[390, 844], [320, 667], [744, 1133]] as const) {
      await phone.resize(width, height);
      await phone.click('Reset zoom'); await phone.settle();
      await phone.run("document.querySelector('.map').scrollIntoView({block:'center'})");
      const top = await phone.run("return document.querySelector('.graph-zoom').getBoundingClientRect().top");
      assert.ok(await phone.run(`return [...document.querySelectorAll('.graph-zoom button')].every(b=>{
        const r=b.getBoundingClientRect();return r.width>=44 && r.height>=44 && r.left>=0 && r.right<=innerWidth
      })`));
      await phone.pinch('.map', 100, 150);
      await phone.until("document.querySelector('.zoom-level').innerText==='150%'");
      assert.equal(await phone.run('return visualViewport.scale'), 1);
      assert.equal(await phone.run("return document.querySelector('.graph-zoom').getBoundingClientRect().top"), top);
      await phone.pinch('.map', 150, 100);
      await phone.until("document.querySelector('.zoom-level').innerText==='100%'");
      await phone.click('Fit graph to view');
      assert.ok(await phone.run(`const m=document.querySelector('.map');return m.scrollWidth<=m.clientWidth+1 && m.scrollHeight<=m.clientHeight+1`));
    }
    await phone.run("document.querySelector('.connect-mode').click()");
    await phone.until("document.querySelector('.connect-guide')");
    await phone.click('Review'); await phone.click('Report');
    await phone.click('Save feedback');
    await host.until("document.querySelector('.feedback-pin')");
    await phone.until("document.querySelector('.feedback-pin') && !document.querySelector('.connection-dialog')");
    await phone.run("document.querySelector('.feedback-pin').click()");
    await phone.until(`document.querySelector('.connection-dialog[open] option[value="-1"]')`);
    await phone.run(`const s=document.querySelector('[aria-label="Feedback version"]');s.value='-1';s.dispatchEvent(new Event('change',{bubbles:true}))`);
    await phone.until("document.querySelector('.connection-dialog .k:enabled')?.innerText==='Disconnect'", 2000);
    await phone.click('Disconnect');
    await host.until("!document.querySelector('.feedback-pin')");
    assert.ok(await host.run(`return !!document.querySelector('.st[data-from="report"][data-to="review"]')`));
    assert.deepEqual(phone.problems, []);
    assert.deepEqual(host.problems, []);
  } finally {
    await phone?.close(); await host.close(); rmSync(data, { recursive: true, force: true });
  }
});

test('Companion recognizes Mac releases that support feedback before the capability flag', async () => {
  const release = (currentVersion: string) => async () => ({ currentVersion });
  assert.equal(await supportsRounds(undefined, release('0.3.0')), true);
  assert.equal(await supportsRounds(undefined, release('0.2.8')), true);
  assert.equal(await supportsRounds(undefined, release('0.2.7')), false);
  assert.equal(await supportsRounds(undefined, async () => { throw new Error('offline'); }), false);
  assert.equal(await supportsRounds(false, release('0.3.0')), false);
  assert.equal(await supportsRounds(true, release('0.2.7')), true);
});
