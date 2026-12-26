// What a device sees before it is connected.
import { useEffect, useState } from 'react';
import { Knot } from './Logo.tsx';

const kind = () => { const a = navigator.userAgent; return /iPhone/.test(a) ? 'iPhone' : /iPad/.test(a) || (/Macintosh/.test(a) && navigator.maxTouchPoints > 1) ? 'iPad' : /Android/.test(a) ? 'Android phone' : /Mac/.test(a) ? 'Mac' : /Windows/.test(a) ? 'Windows computer' : 'Computer'; };
export function Join() {
  const [code, setCode] = useState(() => location.hash.slice(1).replace(/[^\w]/g, '').slice(0, 8)), [name, setName] = useState(kind), [error, setError] = useState(''), [doing, setDoing] = useState(false);
  useEffect(() => {
    const opened = () => {
      if (document.hidden) return;
      document.removeEventListener('visibilitychange', opened);
      void fetch('/joining', { method: 'POST' }).catch(() => {}); // progress only, never send the code here
    };
    document.addEventListener('visibilitychange', opened);
    opened();
    return () => document.removeEventListener('visibilitychange', opened);
  }, []);
  const device = kind(), type = device === 'iPad' ? 'tablet' : /iPhone|Android/.test(navigator.userAgent) ? 'phone' : 'computer';
  const go = async () => { setDoing(true); setError(''); try { const r = await fetch('/join', { method: 'POST', signal: AbortSignal.timeout(15_000), headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, name, kind: type }) }); if (r.ok) { location.replace('/'); return; } setError((await r.json()).error ?? 'It did not work. Try again.'); } catch { setError('The computer where Trellis runs cannot be reached.'); } setDoing(false); };
  return <div className="app"><main className="page"><div className="cen join"><Knot /><h1>Connect this device to Trellis</h1><p className="g">This device can read projects, message the coordinator, start work and approve results.</p>
    <form onSubmit={(e) => { e.preventDefault(); void go(); }}>
      <label className="fl"><b>Code</b><input className="inp" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="From Settings, Devices, on that computer" value={code} onChange={(e) => setCode(e.target.value)} /></label>
      <label className="fl"><b>Name of this device</b><input className="inp" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></label>
      {error && <p className="err" role="alert">{error}</p>}<button className="b k" disabled={doing || code.replace(/[^a-z0-9]/gi, '').length !== 8 || !name.trim()}>{doing ? 'Connecting…' : 'Connect'}</button></form></div></main></div>;
}
