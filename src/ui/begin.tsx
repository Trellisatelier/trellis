import { createRoot } from 'react-dom/client';
import { away } from './bridge.ts';
import { ios } from './ios.ts';
import { Join } from './Join.tsx';
import { dress } from './look.ts';
import { followKey } from './Voice.tsx';
import './screens.css';
import './base.css';
import './ios.css';
if (ios) document.documentElement.dataset.ios = '';
if (away) document.documentElement.dataset.away = ''; else followKey();
dress();

// A new browser only needs the pairing form. Fetch the project UI after sign-in.
async function start() {
  const root = createRoot(document.getElementById('root')!);
  if (away) root.render(<div className="cen" role="status">Opening it…</div>);
  const status = away && !ios ? await fetch('/me', { signal: AbortSignal.timeout(12_000) }).then((r) => r.status, () => 0) : 200;
  if (status === 401 || (status === 403 && location.hash)) return root.render(<Join />);
  if (status === 403) return root.render(<div className="cen join"><h1>Access paused</h1><p>Resume access in Devices on the Mac, then reload this page.</p><button className="b" onClick={() => location.reload()}>Reload</button></div>);
  if (status === 200) {
    try {
      const { App } = await import('./App.tsx');
      return root.render(<App />);
    } catch (error) { console.error(error); }
  }
  root.render(<div className="cen join"><p role="alert">The computer where Trellis runs cannot be reached.</p><button className="b" onClick={() => location.reload()}>Reload</button></div>);
}
void start();
