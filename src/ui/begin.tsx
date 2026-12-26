import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { away } from './bridge.ts';
import { Join } from './Join.tsx';
import { dress } from './look.ts';
import { followKey } from './Voice.tsx';
import './base.css';
if (away) document.documentElement.dataset.away = ''; else followKey();
dress();
const status = away ? await fetch('/me').then((r) => r.status, () => 0) : 200; // a device shows itself first
createRoot(document.getElementById('root')!).render(status === 200 ? <App /> : status === 403 && !location.hash
  ? <div className="cen join"><h1>Access paused</h1><p>Resume access in Devices on the Mac, then reload this page.</p><button className="b" onClick={() => location.reload()}>Reload</button></div>
  : <Join />);
