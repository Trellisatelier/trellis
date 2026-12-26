// Settings, Devices. The host owns every project and controls access.
import { useEffect, useState } from 'react';
import type { DeviceInfo, DeviceKind, DeviceLink, DeviceRoute, DevicesView } from '../shared/types.ts';
import { spoken } from '../shared/words.ts';
import { app, plain } from './bridge.ts';
import { Logo } from './Logo.tsx';
import './devices.css';

const ago = (iso: string) => new Date(iso).toLocaleString(spoken(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const routeName = (how: DeviceRoute) => how === 'network' ? 'Local network' : 'Tailscale';
type Act = (f: () => Promise<unknown>) => Promise<void>;

export function DeviceList({ highlightedId }: { highlightedId?: string | null }) {
  const [d, setD] = useState<DevicesView | null>(null), [error, setError] = useState(''), [doing, setDoing] = useState(false);
  const [route, setRoute] = useState<DeviceRoute | null>(null);
  useEffect(() => { void app.devices().then(setD, (e) => setError(plain(e))); return app.onDevices(setD); }, []);
  const act: Act = async (f) => {
    setError(''); setDoing(true);
    try { await f(); setD(await app.devices()); } catch (e) { setError(plain(e)); } finally { setDoing(false); }
  };
  if (!d) return error ? <p className="err" role="alert">{error}</p> : null;
  const how = route ?? (d.link?.ways.some((w) => w.how === 'network') ? 'network' : 'tailscale');
  const setup = d.link?.client === 'browser' && how === 'tailscale' && !d.link.ways.some((w) => w.how === 'tailscale');
  return <>
    <div className={`sh${highlightedId === 'devices-add' ? ' setting-hit' : ''}`} data-setting-id="devices-add">
      <div><h1>Devices</h1><p className="g">Use Trellis from a phone, tablet or computer. Projects run on this Mac. Keep it awake with Trellis open.</p></div>
      {!d.link && <button className="b k" disabled={doing} onClick={() => { setRoute(null); void act(app.addDevice); }}>{doing ? 'One moment…' : 'Add a device'}</button>}
    </div>
    {(error || d.problem) && <p className="err" role="alert">{error || d.problem}</p>}
    {d.link && <Pair how={how} setHow={setRoute} key={d.link.code} link={d.link} t={d.tailscale} act={act} doing={doing} highlighted={highlightedId === 'devices-tailscale'} />}
    {(!d.link || !!d.list.length) && <Connections d={d} act={act} doing={doing} />}
    {!setup && <Tailscale t={d.tailscale} act={act} highlighted={highlightedId === 'devices-tailscale'} />}
    <h2>What stays here</h2><p className="g">Signing in to agents, keys, folders on this computer, and adding or removing devices can only be done at this computer.</p>
  </>;
}

function DeviceIcon({ kind }: { kind: DeviceKind }) {
  const width = kind === 'phone' ? 12 : 16;
  return <svg aria-hidden="true" width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
    {kind === 'computer' ? <><rect x="2" y="3" width="20" height="14" rx="2" /><path d="M12 17v4m-5 0h10" /></>
      : <><rect x={12 - width / 2} y="2" width={width} height="20" rx="2.5" /><path d="M10.5 19h3" /></>}
  </svg>;
}

function Connections({ d, act, doing }: { d: DevicesView; act: Act; doing: boolean }) {
  const [map, setMap] = useState(true), [selected, setSelected] = useState('');
  const current = d.list.find((x) => x.id === selected) ?? d.list.at(-1);
  const local = d.routes.filter((r) => r.how === 'network');
  const listening = d.routes.some((r) => r.listening);
  return <section className={current ? 'device-panel devs' : 'device-panel'} aria-label="Your devices">
    {current && <div className="device-strip">
      <b role="status">{d.list.filter((x) => x.online).length} of {d.list.length} connected</b>
      <div className="seg" role="group" aria-label="Device layout">
        <button aria-pressed={map} onClick={() => setMap(true)}>Map</button>
        <button aria-pressed={!map} onClick={() => setMap(false)}>List</button>
      </div>
    </div>}
    <div className={current && map ? 'device-map' : 'device-list'}>
      <div className="device-host">
        <Logo /><div><b>This Mac</b><p className="g">{d.list.some((x) => x.online) ? 'Keeping awake' : listening ? 'Listening' : 'Not listening'}</p></div>
      </div>
      {current ? <div className="device-peers">{d.list.map((x) =>
        <button key={x.id} className="device-node" data-live={x.online} aria-pressed={current.id === x.id} onClick={() => setSelected(x.id)}>
          <DeviceIcon kind={x.kind} /><span><b>{x.name}</b>
            <span className="g">{x.paused ? 'Access paused' : x.online ? 'Connected now' : 'Offline'}</span>
          </span>
        </button>)}</div>
        : <p className="g">No other device is connected. Add one to open Trellis in its browser.</p>}
    </div>
    {current && <Details key={current.id} x={current} act={act} doing={doing} />}
    <div className="device-routes">
      <span><b>Local network</b> {local.map((r) => <code key={r.address}>{r.address}</code>)}{!local.length && 'Unavailable'}</span>
      <span><b>Tailscale</b> {d.tailscale.address || (d.tailscale.state === 'off' ? 'Off' : 'Not connected')}</span>
    </div>
  </section>;
}

function Details({ x, act, doing }: { x: DeviceInfo; act: Act; doing: boolean }) {
  const [mode, setMode] = useState(''), [name, setName] = useState(x.name);
  const route = x.activeRoutes.map(routeName).join(' + ') || (x.lastRoute && `Last via ${routeName(x.lastRoute)}`);
  return <div className="device-detail">
    <div><h2>{x.name}</h2><p className="g">{x.client === 'ios' ? 'iOS' : 'Browser'}{route && ` · ${route}`} · <span>Added {ago(x.added)}</span>{!x.online && <> · <span>Last seen {ago(x.seen)}</span></>}</p></div>
    {mode === 'rename' ? <form className="row" onSubmit={(e) => {
      e.preventDefault(); void act(async () => { await app.editDevice(x.id, { name }); setMode(''); });
    }}>
      <input autoFocus className="inp" aria-label="Device name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
      <button className="b sm k" disabled={doing || !name.trim()}>Save</button><button type="button" className="b sm" onClick={() => setMode('')}>Cancel</button>
    </form> : mode === 'remove' ? <div className="row"><span>Access ends immediately. Reconnecting will require a new code.</span>
      <button className="b sm" onClick={() => setMode('')}>Keep it</button>
      <button className="b sm bad" disabled={doing} aria-label={`Remove ${x.name}`} onClick={() => void act(() => app.removeDevice(x.id))}>Remove</button>
    </div> : <div className="row">
      <button className="b sm" disabled={doing} onClick={() => void act(() => app.editDevice(x.id, { paused: !x.paused }))}>{x.paused ? 'Resume access' : 'Pause access'}</button>
      <button className="b sm" onClick={() => { setName(x.name); setMode('rename'); }}>Rename</button>
      <button className="b sm" aria-label={`Remove ${x.name}…`} onClick={() => setMode('remove')}>Remove</button>
    </div>}
    <p className="g">{x.paused ? 'Access is paused. Resume here, then reopen Trellis on the device.' : 'This device can read projects, message the coordinator, start work and approve results.'}</p>
  </div>;
}

function Countdown({ until }: { until: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  return <span className="pair-time" role="timer">Expires in {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span>;
}

function Pair({ how, setHow, link, t, act, doing, highlighted }: { how: DeviceRoute; setHow: (how: DeviceRoute) => void; link: DeviceLink; t: DevicesView['tailscale']; act: Act; doing: boolean; highlighted: boolean }) {
  const [copied, setCopied] = useState(''), [failed, setFailed] = useState(false);
  const native = link.client === 'ios', way = link.ways.find((w) => w.how === how), target = native ? link.invitation : way;
  const choose = (route: DeviceRoute | 'ios') => {
    setFailed(false); setCopied('');
    if (route === 'ios' || native) void act(() => app.addDevice(route === 'ios' ? 'ios' : 'browser'));
    if (route !== 'ios') setHow(route);
  };
  return <section className="pair" aria-label="Add a device">
    <div className="row pair-top">
      <div className="seg" role="group" aria-label="How to connect">
        {([['network', 'Same network'], ['tailscale', 'From anywhere'], ['ios', 'iOS app (preview)']] as const).map(([k, name]) =>
          <button key={k} disabled={doing} aria-pressed={(native ? 'ios' : how) === k} onClick={() => { if ((native ? 'ios' : how) !== k) choose(k); }}>{name}</button>)}
      </div>
      <Countdown until={link.until} />
    </div>
    {target?.qr && <img className={native ? 'companion-qr' : undefined} src={target.qr} alt="Code for the camera of the other device" />}
    {native ? <div>
      <h2>Pair an iPhone or iPad test build</h2>
      <p>{target ? 'Open Trellis on your iPhone or iPad and scan the QR code or paste the link.' : 'Waiting for a private network…'}</p>
      <p className="g">The iOS app is in development. To connect with Safari today, choose Same network or From anywhere.</p>
    </div> : !way ? how === 'tailscale' ? <><p>This also works where a network keeps devices apart. Tailscale, a private network for your own devices, has to be on at both ends.</p><Tailscale t={t} act={act} highlighted={highlighted} /></> : <p>This computer is not on a network that other devices can share. Choose From anywhere.</p>
    : <div>
      <h2>{way.qr ? 'Scan this with the camera of the other device' : 'Enter the code in your browser'}</h2>
      <p>{way.qr ? 'Or open this address there, and write the code' : 'Open this address and enter the code'} <b className="code">{link.code.slice(0, 4)} {link.code.slice(4)}</b></p>
      <p className="addr">{way.url.replace(/\/#.*/, '')}</p>
      {way.plain !== way.url && <p className="g">Alternate address <span className="addr">{way.plain.replace(/\/#.*/, '')}</span></p>}
      <p className={link.come === 'no' ? 'why' : 'why come'} role="status">{link.come === 'page' ? <><b>A device has opened the page.</b> Press Connect there.</> : link.come === 'reached' ? <><b>A device has reached this computer.</b> {how === 'network' && ' Its browser now warns about the certificate, because this computer made it itself. On an iPhone press Show Details, then visit this website. In Chrome press Advanced, then Proceed.'}</>
        : <><b>Nothing has arrived from another device yet.</b> {how === 'network' ? <>Some networks keep devices apart. <button className="lk" onClick={() => choose('tailscale')}>Connect from anywhere instead</button></> : 'If the page does not open there, check that its Tailscale app is on and signed in to the same account.'}</>}</p>
      <p className="g">{how === 'network' ? 'Both devices must be on the same network. Continue past a warning only if the address is exactly the one above.' : 'The other device needs the Tailscale app. Tailscale encrypts the connection, although the browser may say “not secure”.'}</p>
    </div>}
    {target && <p className="g">This private link works once. Anyone who uses it can read projects, start work and approve results.</p>}
    {failed && <p role="alert" className="err">The link could not be copied.</p>}
    <div className="row">{target && <button className="b sm" disabled={doing} onClick={() => void navigator.clipboard.writeText(target.url).then(() => { setCopied(target.url); setFailed(false); }, () => setFailed(true))}>{copied === target.url ? 'Copied' : 'Copy the link'}</button>}
      <button className="b sm" disabled={doing} onClick={() => void act(app.stopLink)}>Cancel</button></div>
  </section>;
}

/** Trellis's own device in the person's Tailscale network. */
function Tailscale({ t, act, highlighted }: { t: DevicesView['tailscale']; act: (f: () => Promise<unknown>) => Promise<void>; highlighted?: boolean }) {
  const go = (what: Parameters<typeof app.tailscale>[0], name: string, main = false) => <button key={what} className={`b sm${main ? ' k' : ''}`} onClick={() => void act(() => app.tailscale(what))}>{name}</button>, off = go('off', 'Turn off');
  const [says, ...buttons] = { missing: ['This copy of Trellis was built without Tailscale.'], off: ['Off. Tailscale is a private network for your own devices. Trellis can join yours by itself, without the Tailscale app on this computer.', go('on', 'Turn on', true)], starting: ['Starting…', off],
    'sign-in': t.page ? ['Sign in on Tailscale’s page to add Trellis to your network.', off, go('sign-in', 'Open the sign-in page', true)] : [t.note ? `Tailscale’s sign-in cannot be reached now. It said: ${t.note}` : 'Waiting for Tailscale’s sign-in page…', off],
    approval: ['Someone who manages your Tailscale network has to approve this computer there.', off], on: [`On${t.account && `, signed in as ${t.account}`}. Your devices find Trellis at ${t.name || t.address}.`, go('sign-out', 'Sign out'), off], problem: ['Tailscale stopped. Trellis tries again by itself.', off] }[t.state];
  return <div className={`tailscale-sec${highlighted ? ' setting-hit' : ''}`} data-setting-id="devices-tailscale"><h2>From anywhere, with Tailscale</h2><div className="dfl"><div role="status"><b>Tailscale in Trellis</b><p className="g">{says}</p></div>{buttons.length > 0 && <div className="row">{buttons}</div>}</div>
    <p className="g after">The other device needs the Tailscale app, signed in to the same network. This also helps where a network keeps devices apart, as many at universities do.</p></div>;
}
