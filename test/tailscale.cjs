#!/usr/bin/env node
// Stands in for tailscale/main.go: the person has signed in when the file "signed" is there, and "port" says where other devices come in.
const { createServer, connect } = require('node:net'), fs = require('node:fs'), { join } = require('node:path');
let set, up = false; const say = (x) => console.log(JSON.stringify(x));
const out = () => { up = false; say({ state: 'NeedsLogin', page: 'https://login.tailscale.com/a/stand-in' }); };
require('node:readline').createInterface({ input: process.stdin }).on('line', (l) => {
  if (l === 'sign-out') { fs.rmSync(join(set.dir, 'signed')); return out(); }
  set = JSON.parse(l); fs.mkdirSync(set.dir, { recursive: true }); out();
  const s = createServer((c) => { const to = connect(set.socket); c.pipe(to).pipe(c); for (const x of [c, to]) x.on('error', () => { c.destroy(); to.destroy(); }); }).listen(0, '127.0.0.1', () => {
    fs.writeFileSync(join(set.dir, 'port'), String(s.address().port));
    setInterval(() => { if (!up && fs.existsSync(join(set.dir, 'signed'))) { up = true; say({ state: 'Running', address: '100.99.1.2', name: `${set.hostname}.test.ts.net`, account: 'me@example.org' }); } }, 30);
  });
}).on('close', () => process.exit(0));
