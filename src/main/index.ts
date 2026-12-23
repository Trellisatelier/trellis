import { app, BrowserWindow, dialog, session } from 'electron';
import { join } from 'node:path';
import { answer, busy, quit } from './api.ts';

// tests give each run its own settings folder
if (process.env.TRELLIS_DATA) app.setPath('userData', process.env.TRELLIS_DATA);

let win: BrowserWindow | undefined;

function open() {
  win = new BrowserWindow({
    show: false, // until the first picture is ready, in the colors the person chose
    width: 1440, height: 900, minWidth: 900, minHeight: 640,
    title: 'Trellis', backgroundColor: '#faf6ee', titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 18, y: 21 },
    webPreferences: { preload: join(import.meta.dirname, '../preload/preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, plugins: true /* the PDF viewer that is part of Chromium */ },
  });
  // the window shows only the app's own page
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => { if (e.url !== win?.webContents.getURL()) e.preventDefault(); }); // the page may only start again, as it does in a new language
  win.once('ready-to-show', () => win?.show());
  win.on('closed', () => { win = undefined; });
  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else win.loadFile(join(import.meta.dirname, '../renderer/index.html'));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { win?.show(); win?.focus(); });
  app.whenReady().then(() => {
    // the window may use the microphone and read the names of the installed fonts, and nothing else
    session.defaultSession.setPermissionRequestHandler((w, p, allow, d) => { const kinds = (p === 'media' && 'mediaTypes' in d && d.mediaTypes) || []; allow(w === win?.webContents && ((p as string) === 'local-fonts' || (kinds.length > 0 && kinds.every((k) => k === 'audio')))); });
    answer(() => win);
    open();
    app.on('activate', () => { if (!win) open(); });
  });
  app.on('before-quit', (e) => {
    if (busy() && dialog.showMessageBoxSync({ type: 'question', message: 'A step is still running.', detail: 'Quitting stops it. You can run it again later, and approved work is safe.', buttons: ['Quit and stop it', 'Keep working'], defaultId: 1, cancelId: 1 }) === 1) e.preventDefault();
  });
  app.on('will-quit', quit);
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
