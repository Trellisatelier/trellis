// The browser of another device in the tests: a plain window without anything of Trellis in it.
const { app, BrowserWindow } = require('electron');
if (process.env.TRELLIS_DATA) app.setPath('userData', process.env.TRELLIS_DATA);
app.on('certificate-error', (e, _w, url, _x, _c, done) => { e.preventDefault(); done(new URL(url).hostname === '127.0.0.1'); }); // the person presses Continue
app.whenReady().then(() => new BrowserWindow({ show: false, width: 390, height: 844 }).loadURL(process.env.TRELLIS_PAGE));
