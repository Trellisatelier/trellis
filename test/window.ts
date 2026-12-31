// Starts the built app and drives its window through Chrome's debugging protocol, so tests need no extra library.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import electron from 'electron';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** SOUND is a WAV file that stands in for the microphone. The sandbox of the audio process would not let it be read. */
export async function launch(env: Record<string, string> = {}, size = (process.env.TRELLIS_SIZE ?? '1440x900').split('x').map(Number), browser = false) {
  const built = browser ? undefined : process.env.TRELLIS_APP; // the packaged app, to test that instead
  const app = spawn(built ?? electron as unknown as string, [...(built ? [] : [browser ? 'test/browser.cjs' : '.']), '--remote-debugging-port=0', '--disable-backgrounding-occluded-windows', ...(env.SOUND ? ['--disable-features=AudioServiceSandbox', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${env.SOUND}`] : [])], {
    env: { ...process.env, TRELLIS_DATA: mkdtempSync(join(tmpdir(), 'trellis-data-')), ...env }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let errors = '';
  app.stderr.on('data', (d) => { errors += d; });
  let page: { webSocketDebuggerUrl: string } | undefined;
  for (let i = 0; i < 100 && !page; i++) {
    await wait(100);
    const mine = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/.exec(errors)?.[1]; if (!mine) continue; // the system gives a free one, so tests that run side by side never meet
    page = await fetch(`http://127.0.0.1:${mine}/json`).then((r) => r.json()).then((l) => l.find((t: { type: string }) => t.type === 'page')).catch(() => undefined);
  }
  if (!page) { app.kill('SIGKILL'); throw new Error(`The window did not open. ${errors}`); }
  const ws = new WebSocket(page.webSocketDebuggerUrl), waiting = new Map<number, (m: any) => void>(), problems: string[] = [];
  let n = 0;
  await new Promise((r) => { ws.onopen = r; });
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data));
    if (m.id) waiting.get(m.id)?.(m);
    if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') problems.push(m.params.entry.text);
  };
  const send = (method: string, params = {}) => new Promise<any>((r) => { waiting.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  await send('Runtime.enable'); await send('Log.enable');
  await send('Emulation.setFocusEmulationEnabled', { enabled: true }); // macOS stops drawing a window that others cover, and then a test would wait forever
  const resize = (width: number, height: number, deviceScaleFactor = 1) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: browser });
  await resize(size[0]!, size[1]!);
  const run = async (js: string) => {
    const { result, error } = await send('Runtime.evaluate', { expression: `(async()=>{${js}})()`, awaitPromise: true, returnByValue: true, userGesture: true });
    if (error) throw new Error(`The page was left: ${error.message}`);
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? 'page error');
    return result.result.value;
  };
  return {
    problems, run, wait, resize,
    text: () => run('return document.body.innerText') as Promise<string>,
    async until(js: string, ms = 10000) {
      for (const end = Date.now() + ms; Date.now() < end; await wait(60)) if (await run(`return !!(${js})`).catch((e) => { if (!/page was left/.test(e.message)) throw e; })) return;
      throw new Error(`Waited ${ms} ms for: ${js}\nThe window shows:\n${await run('return document.body.innerText')}`);
    },
    click: (label: string) => run(`const b=[...document.querySelectorAll('button,summary,label')].filter(b=>(b.getAttribute('aria-label')||b.innerText).trim().startsWith(${JSON.stringify(label)})&&b.getClientRects().length&&!b.disabled)[0];if(!b)throw new Error('No button: '+${JSON.stringify(label)});b.click()`),
    // sets a value the way typing does, so React notices
    type: (selector: string, text: string) => run(`const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw new Error('No box: '+${JSON.stringify(selector)});e.focus();Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e),'value').set.call(e,${JSON.stringify(text)});e.dispatchEvent(new Event('input',{bubbles:true}))`),
    async pressButton(name: string, method: 'pointer' | 'keyboard') {
      const { result } = await send('Accessibility.getFullAXTree');
      const button = result.nodes.find((n: { role: { value: string }; name?: { value: string } }) => n.role?.value === 'button' && n.name?.value === name);
      if (!button) throw new Error('No accessible button named ' + name);
      if (method === 'keyboard') {
        await send('DOM.focus', { backendNodeId: button.backendDOMNodeId });
        await this.key('Enter');
      } else {
        const { result: box } = await send('DOM.getBoxModel', { backendNodeId: button.backendDOMNodeId });
        const [x, y, , , right, bottom] = box.model.border;
        for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: (x + right) / 2, y: (y + bottom) / 2, button: 'left', clickCount: 1 });
      }
    },
    enableTouch: () => send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }),
    async pinch(selector: string, from: number, to: number) {
      const [x, y] = await run(`const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]`);
      const points = (gap: number) => [0, 1].map((id) => ({ id, x: x + (id - 0.5) * gap, y }));
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points(from) });
      for (const t of [0.25, 0.5, 0.75, 1]) await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points(from + t * (to - from)) });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    },
    async hover(selector: string) {
      const [x, y] = await run(`const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]`);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    },
    async key(key: 'Escape' | 'Tab' | 'Enter') {
      const windowsVirtualKeyCode = { Escape: 27, Tab: 9, Enter: 13 }[key];
      for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', {
        type, key, code: key, windowsVirtualKeyCode, text: type === 'keyDown' && key === 'Enter' ? '\r' : '',
      });
    },
    async clickThread(selector: string, fraction = 0.55, button: 'left' | 'right' = 'left') {
      const { x, y } = await run(`const p=document.querySelector(${JSON.stringify(selector)}),q=p.getPointAtLength(p.getTotalLength()*${fraction}).matrixTransform(p.getScreenCTM());return {x:q.x,y:q.y}`);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      await this.until(`document.querySelector(${JSON.stringify(selector)}).matches(':hover')`);
      for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button, buttons: type === 'mousePressed' ? (button === 'right' ? 2 : 1) : 0, clickCount: 1 });
      if (button === 'right') await this.until("document.querySelector('.menu')");
    },
    /** Clicks on it with the right button, so many pixels from its middle. */
    async right(selector: string, dx = 0, dy = 0) { const [x, y] = await run(`const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]`); for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: x + dx, y: y + dy, button: 'right', buttons: type === 'mousePressed' ? 2 : 0, clickCount: 1 }); await this.until(`document.querySelector('.menu')`); },
    /** Presses the mouse on it, moves by so many pixels, and lets go unless told not to. */
    async drag(selector: string, dx: number, dy: number, drop = true) {
      const [x, y] = await run(`const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]`), mouse = (type: string, i: number, buttons: number) => send('Input.dispatchMouseEvent', { type, x: x + dx * i, y: y + dy * i, button: 'left', buttons, clickCount: 1 });
      await mouse('mousePressed', 0, 1); for (const i of [0.25, 0.5, 0.75, 1]) await mouse('mouseMoved', i, 1); if (drop) await mouse('mouseReleased', 1, 0);
    },
    /** Drag across the text in a rendered PDF line using real mouse events. */
    async selectLine(selector: string) {
      const [x, y, width] = await run(`const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return [r.x+1,r.y+r.height/2,r.width-2]`);
      const mouse = (type: string, fraction: number, buttons: number) => send('Input.dispatchMouseEvent', { type, x: x + width * fraction, y, button: 'left', buttons, clickCount: 1 });
      await mouse('mousePressed', 0, 1);
      for (const i of [0.25, 0.5, 0.75, 1]) await mouse('mouseMoved', i, 1);
      await mouse('mouseReleased', 1, 0);
    },
    /** The first page is the one for a new project. This goes on to the project that was open last. */
    async project(ms = 15000) { await this.until(`document.querySelector('.nav:not(.every)')&&!document.querySelector('.load')`, ms); await run(`document.querySelector('.nav:not(.every)').click()`); await this.until(`document.querySelector('.goalrow')`, ms); },
    /** Jumps to the end of every movement that has one. */
    settle: () => run(`document.getAnimations().forEach(a=>{try{a.finish()}catch{}});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`),
    async shot(file: string) { writeFileSync(file, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); },
    close: () => new Promise<void>((r) => { ws.close(); app.once('exit', () => r()); app.kill(); setTimeout(() => app.kill('SIGKILL'), 4000).unref(); }),
  };
}
