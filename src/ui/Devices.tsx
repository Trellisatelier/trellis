// Settings, Devices: the phones, tablets and computers that can use this Trellis.
import { spoken } from '../shared/words.ts';
import { useEffect, useState } from 'react';
import type { DevicesView } from '../shared/types.ts';
import { app, plain } from './bridge.ts';

const ago = (iso: string) => new Date(iso).toLocaleString(spoken(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export function DeviceList({ highlightedId }: { highlightedId?: string | null }) {
  const [d, setD] = useState<DevicesView | null>(null), [how, setHow] = useState(''), [error, setError] = useState(''), [doing, setDoing] = useState(false), [asking, setAsking] = useState(''), [copied, setCopied] = useState(false);
  useEffect(() => { void app.devices().then(setD); return app.onDevices(setD); }, []);
  const act = async (f: () => Promise<unknown>) => { setError(''); setDoing(true); try { await f(); setD(await app.devices()); } catch (e) { setError(plain(e)); } setDoing(false); };
  if (!d) return null; const at = how || (d.link?.ways.some((w) => w.how === 'network') ? 'network' : 'tailscale'), way = d.link?.ways.find((w) => w.how === at);
  return <>
    <div className={`sh${highlightedId === 'devices-add' ? ' setting-hit' : ''}`} data-setting-id="devices-add"><div><h1>Devices</h1><p className="g">Use Trellis on your phone, tablet or another computer, in its browser. The work and the files stay on this computer, which has to be awake with Trellis open.</p></div>{!d.link && <button className="b k" disabled={doing} onClick={() => void act(app.addDevice)}>{doing ? 'One moment…' : 'Add a device'}</button>}</div>
    {(error || d.problem) && <p className="err" role="alert">{error || d.problem}</p>}
    {d.link && <section className="pair" aria-label="Add a device"><div className="seg" role="group" aria-label="How to connect">{([['network', 'Same network'], ['tailscale', 'From anywhere']] as const).map(([k, name]) => <button key={k} aria-pressed={at === k} onClick={() => { setHow(k); setCopied(false); }}>{name}</button>)}</div>
      {!way ? at === 'tailscale' ? <><p>This also works where a network keeps devices apart. Tailscale, a private network for your own devices, has to be on at both ends.</p><Tailscale t={d.tailscale} act={act} /></> : <p>This computer is not on a network that other devices can share. Choose From anywhere.</p>
      : <>{way.qr && <img src={way.qr} alt="Code for the camera of the other device" />}<div>
        <h2>Scan this with the camera of the other device</h2>
        <p>Or open this address there, and write the code <b className="code">{d.link.code.slice(0, 4)} {d.link.code.slice(4)}</b></p>
        <p className="addr">{way.url.replace(/\/#.*/, '')}</p>{way.plain !== way.url && <p className="g">If that is not found: <span className="addr">{way.plain.replace(/\/#.*/, '')}</span></p>}
        <p className={d.link.come === 'no' ? 'why' : 'why come'} role="status">{d.link.come === 'page' ? <><b>A device has opened the page.</b> Press Connect there.</> : d.link.come === 'reached' ? <><b>A device has reached this computer.</b>{way.how === 'network' && ' Its browser now warns about the certificate, because this computer made it itself. On an iPhone press Show Details, then visit this website. In Chrome press Advanced, then Proceed.'}</>
          : <><b>Nothing has arrived from another device yet.</b> {way.how === 'network' ? <>If the page does not open there, this network probably keeps devices apart, as many at work and at universities do. <button className="lk" onClick={() => setHow('tailscale')}>Connect from anywhere instead</button></> : 'If the page does not open there, check that its Tailscale app is on and signed in to the same account.'}</>}</p>
        <p className="g">{way.how === 'network' ? 'Both devices must be on the same network. Continue past a warning only if the address is exactly the one above.' : 'The other device needs the Tailscale app. Tailscale encrypts the connection, although the browser may say “not secure”.'} The code works once, until {new Date(d.link.until).toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' })}. Whoever uses it can do what you can do here, so do not share it.</p>
      </div></>}
      <div className="row">{way && <button className="b sm" onClick={() => void navigator.clipboard.writeText(way.url).then(() => setCopied(true), () => setError('It could not be copied. Select the address instead.'))}>{copied ? 'Copied' : 'Copy the link'}</button>}<button className="b sm" onClick={() => { setCopied(false); void act(app.stopLink); }}>Cancel</button></div></section>}
    {d.list.length ? <table className="devs"><tbody>{d.list.map((x) => <tr key={x.id}><td><b>{x.name}</b></td><td className="g">{x.online ? <><i className="dot" style={{ background: 'var(--codex)' }} /> Connected now</> : `Last seen ${ago(x.seen)}`}<br />Added {ago(x.added)}</td><td>{asking === x.id ? <div className="row"><span>It loses access at once.</span><button className="b sm" onClick={() => setAsking('')}>Keep it</button><button className="b sm bad" onClick={() => { setAsking(''); void act(() => app.removeDevice(x.id)); }}>Remove {x.name}</button></div> : <div className="row"><button className="b sm" aria-label={`Remove ${x.name}…`} onClick={() => setAsking(x.id)}>Remove</button></div>}</td></tr>)}</tbody></table> : !d.link && <p className="g">No other device is connected, and nothing on the network can reach Trellis.</p>}
    {!(d.link && !way && at === 'tailscale') && <Tailscale t={d.tailscale} act={act} highlighted={highlightedId === 'devices-tailscale'} />}
    <h2>What stays here</h2><p className="g">Signing in to agents, keys, folders on this computer, and adding or removing devices can only be done at this computer.</p>
  </>;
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
