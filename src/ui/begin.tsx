import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { away } from './bridge.ts';
import { Join } from './Join.tsx';
import { dress } from './look.ts';
import { followKey } from './Voice.tsx';
import './base.css';
if (away) document.documentElement.dataset.away = ''; else followKey();
dress();
const known = !away || (await fetch('/me').then((r) => r.ok, () => false)); // a device shows itself first
createRoot(document.getElementById('root')!).render(known ? <App /> : <Join />);
