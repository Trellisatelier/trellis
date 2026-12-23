// Connecting other services with your own key, and choosing which of their models to use.
import { useEffect, useState } from 'react';
import type { AgentInfo, Model, NewConnection, Provider, Signing } from '../shared/types.ts';
import { kindOf, SERVICES, type Kind } from '../shared/who.ts';
import { app, plain } from './bridge.ts';

type Put = (agents: AgentInfo[]) => void;

/** The services that can still be added, and the form for one of them. */
export function Add({ agents, signing, onAgents, onMade }: { agents: AgentInfo[]; signing: Signing | null; onAgents: Put; onMade: (p: Provider) => void }) {
  const [kind, setKind] = useState<Kind | null>(null), [x, setX] = useState({ key: '', name: '', address: '' }), [doing, setDoing] = useState(false), [error, setError] = useState(''), s = kind && SERVICES[kind], signs = signing?.provider === 'openrouter';
  const pick = (k: Kind | null) => { setKind(k); setX({ key: '', name: '', address: '' }); setError(''); };
  const go = async (c: NewConnection | null) => { setDoing(true); setError(''); try { const all = await app.connectService(c), made = all.find((a) => !agents.some((b) => b.provider === a.provider)); onAgents(all); if (made) { pick(null); onMade(made.provider); } } catch (e) { setError(plain(e)); } finally { setDoing(false); } };
  const box = (k: keyof typeof x, label: string, hint: string, secret = false) => <label className="fl"><b>{label}</b><input className="inp" type={secret ? 'password' : 'text'} autoComplete="off" spellCheck={false} placeholder={hint} value={x[k]} onChange={(e) => setX({ ...x, [k]: e.target.value })} /></label>;
  return <section className="cnx"><h2>Connect another service</h2><p className="g">With models from two companies, one can check the work of the other. Your key stays on this computer, in a file only your user account can read.</p>
    <div className="chips" role="group" aria-label="Services">{(Object.keys(SERVICES) as Kind[]).filter((k) => k === 'custom' || !agents.some((a) => a.provider === k)).map((k) => <button type="button" key={k} className="tog" aria-pressed={kind === k} onClick={() => pick(kind === k ? null : k)}><i className="dot" style={{ background: `var(--${k})` }} />{SERVICES[k].name}</button>)}</div>
    {s && <form onSubmit={(e) => { e.preventDefault(); void go({ kind: kind!, ...x }); }}><p>{s.about}</p>
      {signs ? <div role="status"><p>{signing.page ? 'Finish signing in in your browser, then come back here.' : 'Preparing the sign-in page…'}</p><div className="row">{signing.page && <button type="button" className="b sm" onClick={() => void app.signPage()}>Open the page again</button>}<button type="button" className="b sm" onClick={() => void app.signCancel()}>Cancel</button></div></div> : <>
        {kind === 'openrouter' && <div className="row"><button type="button" className="b k" disabled={doing || !!signing} onClick={() => void go(null)}>Sign in to OpenRouter</button><span className="g">or use a key</span></div>}
        {kind === 'custom' && <>{box('name', 'Name', 'Such as University AI')}{box('address', 'Address', 'https://example.org/v1')}</>}{kind === 'bedrock' && box('address', 'Region', 'us-east-1')}
        {box('key', kind === 'custom' ? 'Key, if it needs one' : 'Key', 'Paste the key', true)}
        {kind === 'custom' && <p className="g">Trellis sends your words and files to this address and nowhere else. It cannot tell which company made a model with an unusual name, so check that yourself.</p>}
        {error && <p className="err" role="alert">{error}</p>}
        <div className="row"><button className="b k" disabled={doing || (kind !== 'custom' ? !x.key.trim() : !x.name.trim() || !x.address.trim())}>{doing ? 'Connecting…' : 'Connect'}</button>{s.keys && <button type="button" className="b" onClick={() => void app.keyPage(kind!)}>Where do I get a key?</button>}</div></>}
      {signs && error && <p className="err" role="alert">{error}</p>}</form>}
  </section>;
}

const MOST = 60;
/** Which models of a service can be chosen in steps. New ones are tried once before they are offered. */
export function Models({ a, onAgents, onDone }: { a: AgentInfo; onAgents: Put; onDone: () => void }) {
  const [all, setAll] = useState<Model[] | null>(null), [on, setOn] = useState(() => a.models.map((m) => m.id)), [find, setFind] = useState(''), [error, setError] = useState(''), [failed, setFailed] = useState<string[]>([]), [doing, setDoing] = useState(false);
  useEffect(() => { void app.offered(a.provider).then(setAll, (e) => { setError(plain(e)); setAll([]); }); }, [a.provider]);
  const words = find.trim(), seen = [...on.filter((id) => !all?.some((m) => m.id === id)).map((id): Model => ({ id, name: id, efforts: [], effort: '' })), ...(all ?? [])].filter((m) => `${m.name} ${m.id}`.toLowerCase().includes(words.toLowerCase())).sort((x, y) => Number(on.includes(y.id)) - Number(on.includes(x.id)));
  const put = (id: string) => setOn(on.includes(id) ? on.filter((x) => x !== id) : [...on, id]);
  const save = async () => { setDoing(true); setError(''); setFailed([]); try { const r = await app.chooseModels(a.provider, on); onAgents(r.agents); if (r.failed.length) { setFailed(r.failed); setOn(r.agents.find((x) => x.provider === a.provider)?.models.map((m) => m.id) ?? []); } else onDone(); } catch (e) { setError(plain(e)); } finally { setDoing(false); } };
  return <section className="cnx" aria-label={`Models of ${a.name}`}><h2>Which models of {a.name} do you want to use?</h2><p className="g">Each new one is asked one tiny question first, to see that it works. That uses a very small part of your credit.</p>
    <input className="inp" aria-label="Find a model" placeholder="Find a model by name or company" value={find} onChange={(e) => setFind(e.target.value)} />
    {!all ? <p className="g" role="status">Asking which models there are…</p> : <div className="mls">{seen.slice(0, MOST).map((m) => <label key={m.id}><input type="checkbox" checked={on.includes(m.id)} onChange={() => put(m.id)} /><span><b>{m.name}</b>{m.about && <small>{m.about}</small>}</span></label>)}</div>}
    {seen.length > MOST && <p className="g">{seen.length - MOST} more. Write part of a name to find them.</p>}
    {all && words && !seen.some((m) => m.id === words) && kindOf(a.provider) === 'custom' && <button className="b sm" onClick={() => { setOn([...on, words]); setFind(''); }}>Add “{words}” by its exact name</button>}
    {error && <p className="err" role="alert">{error}</p>}{failed.length > 0 && <div className="err" role="alert"><p>These could not be used, so they were left out:</p><ul>{failed.map((f) => <li key={f}>{f}</li>)}</ul></div>}
    <div className="row"><button className="b k" disabled={doing || !all} onClick={() => void save()}>{doing ? 'Trying the new models…' : `Use ${on.length === 1 ? 'this model' : `these ${on.length} models`}`}</button><button className="b" disabled={doing} onClick={onDone}>Close</button></div>
  </section>;
}
