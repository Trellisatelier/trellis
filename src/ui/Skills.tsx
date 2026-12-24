import { useEffect, useState } from 'react';
import type { Advice, Change, ProjectView, Skill, SkillRef, StepSettings } from '../shared/types.ts';
import { app, list, plain } from './bridge.ts';
import { again, outcome } from './Editor.tsx';

/** One plain picture for each skill that comes with Trellis. The others share a bookmark. */
export const ICONS: Record<string, string> = {
  'adkid-zephyr-anti-defensive-writing-en': 'M4 10v4h3l8 4.5v-13L7 10zM18 9.500a3.5 3.500 0 0 1 0 5M7 14v4.500h3V15.700',
  'artlands-human-writing': 'M4 20l1-4L16 5l3 3L8 19zM13.5 7.5l3 3M13 20h7',
  'chenliu-1996-scientific-figure-making': 'M4 4v16h16M8 16.500v-4M12 16.500v-9M16 16.500v-6',
  'gulucaptain-bestpaper-writing': 'M14 3H6v18h12V7zM14 3v4h4M12 10.300l1 2.100 2.300.3-1.700 1.600.4 2.300-2-1.100-2 1.100.4-2.300-1.700-1.600 2.300-.3z',
};
export const SkillIcon = ({ id }: { id: string }) => <svg className="ski" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={id ? ICONS[id] ?? 'M7 3h10v18l-5-4-5 4z' : 'M7 12h10'} /></svg>;

const source = (s: Skill, kept?: boolean) => (kept ? 'The copy this project keeps' : s.from ? `From ${s.from.repo} on GitHub` : 'From a folder of yours');
/** What it tells the agent: its numbered steps, or its headings if it has none. */
const outline = (s: Skill) => { const main = (s.files['SKILL.md'] ?? '').replace(/^---\n[\s\S]*?\n---\n/, '').replace(/^```[\s\S]*?^```/gm, ''), steps = [...main.matchAll(/^\d+\.\s+(.+)$/gm)].map((m) => m[1]!), found = steps.length > 1 ? steps : [...main.matchAll(/^##\s+(.+)$/gm)].map((m) => m[1]!); return found.slice(0, 8).map((x) => { const t = x.replace(/[*_`]/g, ''), one = /^.{20,}?[.?](?=\s|$)/.exec(t)?.[0] ?? t; return one.length > 170 ? `${one.slice(0, 170)}…` : one; }); };
const lines = (s: Skill) => Object.values(s.files).flatMap((t) => t.split('\n')).map((l) => l.trim()).filter((l) => l && !/^[-=#\s]*$/.test(l));
/** Lines that only one of the two versions has. */
const differ = (was: Skill, now: Skill) => { const a = lines(was), b = lines(now); return { fresh: b.filter((l) => !a.includes(l)), gone: a.filter((l) => !b.includes(l)) }; };

function Detail({ skill: s, why, users, kept }: { skill: Skill; why?: string; users: string[]; kept?: boolean }) {
  const [open, setOpen] = useState(false), more = Object.keys(s.files).filter((f) => f !== 'SKILL.md');
  useEffect(() => setOpen(false), [s.sha]);
  return (
    <div className="skd"><div className="skh"><SkillIcon id={s.id} /><div><h2>{s.name}</h2><p className="g">{source(s, kept)}</p></div></div>
      {why && <p className="why">{why}</p>}<p>{s.about}</p>
      {outline(s).length > 0 && <><h3>What it tells the agent to do</h3><ol>{outline(s).map((x, i) => <li key={i}>{x}</li>)}</ol></>}
      <table><tbody>
        {s.from && <tr><td>Source</td><td><button type="button" className="lk" onClick={() => void app.skillPage(s.sha)}>github.com/{s.from.repo}</button><br />Version {s.from.sha.slice(0, 7)}. {s.from.license ? `License: ${s.from.license}` : 'It names no license'}</td></tr>}
        <tr><td>Can open</td><td>Only what its step can open</td></tr>
        {more.length > 0 && <tr><td>Also contains</td><td>{list(more)}</td></tr>}
        {s.programs.length > 0 && <tr><td>Programs</td><td>{s.programs.length === 1 ? 'One program' : `${s.programs.length} programs`} in it. Trellis does not run {s.programs.length === 1 ? 'it' : 'them'}, and agents do not see {s.programs.length === 1 ? 'it' : 'them'}.</td></tr>}
        {s.left.length > 0 && <tr><td>Left out</td><td>{s.left.length > 6 ? `${list(s.left.slice(0, 5))}, and ${s.left.length - 5} more` : list(s.left)}</td></tr>}
        <tr><td>Used by</td><td>{list(users) || 'No step in this project'}</td></tr>
      </tbody></table>
      <button type="button" className="b sm" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide the instructions' : 'Read the full instructions'}</button>
      {open && Object.entries(s.files).map(([f, t]) => <section key={f}>{more.length > 0 && <h3>{f}</h3>}<pre>{t}</pre></section>)}
    </div>
  );
}
const Row = ({ id, name, about, tag, on, onClick }: { id: string; name: string; about: string; tag?: string; on: boolean; onClick: () => void }) => (
  <button type="button" className="skr" aria-pressed={on} onClick={onClick}><SkillIcon id={id} /><span><b>{name}</b>{tag && <em>{tag}</em>}<small>{about}</small></span></button>
);

type Props = { value: SkillRef | null; step: Pick<StepSettings, 'name' | 'goal' | 'format'>; users: (id: string) => string[]; onPick: (s: SkillRef | null) => void; onBack: () => void };

/** Choosing the skill of one step. */
export function Chooser({ value, step, users, onPick, onBack }: Props) {
  const [all, setAll] = useState<Skill[] | null>(null), [kept, setKept] = useState<Skill | null>(null), [at, setAt] = useState(value?.id ?? ''), [advice, setAdvice] = useState<Advice | null>(null), [note, setNote] = useState(step.goal.trim() ? 'Finding a skill that fits…' : 'Say what the step should do, and one can be recommended.');
  useEffect(() => { let live = true; void app.skills().then((s) => live && setAll(s), (e) => live && setNote(plain(e)));
    if (value) void app.pinned(value.sha).then((s) => live && setKept(s), () => {}); // not in the project yet when it was only just chosen
    if (step.goal.trim()) void app.advise(step.name, step.goal, step.format).then((a) => { if (!live) return; setAdvice(a); setNote(`Recommended by ${a.by}. You decide.`); if (!value) setAt((now) => now || (a.best ?? '')); }, (e) => live && setNote(plain(e)));
    return () => { live = false; }; }, []);
  const same = !!value && all?.some((s) => s.id === value.id && s.sha === value.sha), old = !!value && !!all && !same && kept, why = (id: string) => (advice && (advice.best ?? '') === id ? advice.why : advice?.others.find((o) => o.id === id)?.why);
  const tag = (id: string) => (value?.id === id || (!value && !id) ? 'Chosen now' : advice && (advice.best ?? '') === id ? 'Recommended' : advice?.others.some((o) => o.id === id) ? 'Could also fit' : undefined);
  const rank = (id: string) => (advice?.best === id ? 0 : value?.id === id ? 1 : advice?.others.some((o) => o.id === id) ? 2 : 3), shown = (all ?? []).toSorted((a, b) => rank(a.id) - rank(b.id)), s = all?.find((x) => x.id === at), gone = old && !s && at === value.id ? kept : null, renewed = old && s?.id === value.id ? differ(kept, s) : null, current = at ? value?.id === at && (same || !!gone) : !value;
  return (<>
    <div className="scr"><div className="bd skills"><div>
      <p className="g" role="status">{note}</p>
      {advice && !advice.best && <Row id="" name="No skill needed" about={advice.why} tag="Recommended" on={!at} onClick={() => setAt('')} />}
      {gone && <Row id={gone.id} name={gone.name} about="No longer in your library. This project keeps its copy." tag="Chosen now" on onClick={() => setAt(gone.id)} />}
      {shown.map((x) => <Row key={x.id} id={x.id} name={x.name} about={x.about} tag={tag(x.id)} on={at === x.id} onClick={() => setAt(x.id)} />)}
      {(!advice || advice.best) && all && <Row id="" name="No skill" about="The agent follows only your description of the step." tag={tag('')} on={!at} onClick={() => setAt('')} />}
    </div><div>
      {renewed && <Renewed {...renewed} />}
      {s || gone ? <Detail skill={(s ?? gone)!} why={why(at)} users={users(at)} kept={!!gone} /> : all && <div className="skd"><h2>No skill</h2>{why('') && <p className="why">{why('')}</p>}<p>The agent follows only your description of the step. The same checks apply.</p></div>}
    </div></div></div>
    <div className="ft"><p className="g">{current ? 'This is the current choice.' : 'A skill never lets a step open more, and never skips a check.'}</p><button className="b" onClick={onBack}>Back</button><button className="b k" disabled={!all || current} onClick={() => onPick(s ? { id: s.id, name: s.name, sha: s.sha } : null)}>{renewed ? 'Use the new version' : s ? 'Use this skill' : 'Use no skill'}</button></div>
  </>);
}
const Renewed = ({ fresh, gone }: { fresh: string[]; gone: string[] }) => <div className="upd"><b>A newer version is in your library</b>{fresh.length > 0 && <Some what="New" of={fresh} />}{gone.length > 0 && <Some what="Gone" of={gone} />}<p className="g">Finished work keeps the version that made it.</p></div>;
const Some = ({ what, of }: { what: string; of: string[] }) => <div><b>{what}:</b><ul>{of.slice(0, 5).map((l, i) => <li key={i}>{l.length > 200 ? `${l.slice(0, 200)}…` : l}</li>)}</ul>{of.length > 5 && <p className="g">And {of.length - 5} more {of.length === 6 ? 'line' : 'lines'}.</p>}</div>;

/** Settings: every skill, and the steps that use it. */
export function Library({ view, act, highlightedId }: { view: ProjectView | null; act: (f: () => Promise<unknown>) => Promise<boolean>; highlightedId?: string | null }) {
  const [all, setAll] = useState<Skill[] | null>(null), [spare, setSpare] = useState<Skill[]>([]), [found, setFound] = useState<Skill[] | null>(null), [form, setForm] = useState(false), [address, setAddress] = useState(''), [doing, setDoing] = useState(''), [note, setNote] = useState(''), [at, setAt] = useState(''), [kept, setKept] = useState<Skill | null>(null), [asking, setAsking] = useState(false), steps = view?.project.steps ?? [];
  const load = async () => { const [a, b] = await Promise.all([app.skills(), app.spareSkills()]); setAll(a); setSpare(b); }; useEffect(() => { void act(load); }, []);
  const shown = found ?? all ?? [], s = shown.find((x) => x.id === at) ?? shown[0], users = (id: string) => steps.filter((x) => x.skill?.id === id), behind = s && !found ? users(s.id).filter((x) => x.skill!.sha !== s.sha) : [], was = behind[0]?.skill!.sha, have = found && s ? all?.find((x) => x.id === s.id) : undefined;
  useEffect(() => { let live = true; setKept(null); if (was) void app.pinned(was).then((k) => live && setKept(k), () => {}); return () => { live = false; }; }, [s?.id, was]); useEffect(() => setAsking(false), [s?.id]);
  const changes: Change[] = s ? behind.map((x) => ({ do: 'change', id: x.id, set: { skill: { id: s.id, name: s.name, sha: s.sha } } })) : [], then = view && changes.length ? outcome(view, changes) : null;
  const go = (what: string, f: () => Promise<void>) => { setDoing(what); setNote(''); void act(f).finally(() => setDoing('')); }, close = () => { setForm(false); setFound(null); setAddress(''); };
  const folder = () => go('folder', async () => { const k = await app.addSkill(); if (k) { close(); await load(); setAt(k.id); } }), keep = (id: string) => go('keep', async () => { const k = await app.keepSkill(id); close(); await load(); setAt(k.id); });
  return (<>
      <div className={`sh skills-sh${highlightedId === 'skills-library' ? ' setting-hit' : ''}`} data-setting-id="skills-library"><div><h1>Skills</h1><p className="g">A skill is a set of instructions for one kind of work. You choose one for a step, or the coordinator suggests it.</p></div><div className="row here"><button className="b" disabled={!!doing} onClick={folder}>Add from a folder</button><button className="b" aria-expanded={form} onClick={() => (form ? close() : setForm(true))}>Add from GitHub</button></div></div>
      {form && <section className="cnx here"><form onSubmit={(e) => { e.preventDefault(); go('look', async () => { const f = await app.lookSkills(address); setFound(f); setAt(f[0]!.id); }); }}>
        <label className="fl"><b>Address on GitHub</b><input className="inp" autoFocus spellCheck={false} autoComplete="off" placeholder="https://github.com/owner/name" value={address} onChange={(e) => { setAddress(e.target.value); setFound(null); }} /></label>
        <p className="g">Of a repository, or of one folder in it. You can read everything before you add it.</p>
        <div className="row"><button className="b k" disabled={!address.trim() || !!doing}>{doing === 'look' ? 'Looking…' : 'Look at it'}</button><button type="button" className="b" onClick={close}>Cancel</button></div></form></section>}
      {found && <h2 className="fnd">{found.length === 1 ? 'One skill is there' : `${found.length} skills are there`}</h2>}
      <div className="skills"><div>{shown.map((x) => <Row key={x.id} id={x.id} name={x.name} about={x.about} tag={found ? undefined : users(x.id).some((u) => u.skill!.sha !== x.sha) ? 'Newer version' : users(x.id).length ? `Used by ${list(users(x.id).map((u) => u.name))}` : undefined} on={s === x} onClick={() => { setAt(x.id); setNote(''); }} />)}
          {all && !shown.length && <p className="g">No skills. Steps work without one, from your description.</p>}
          {!found && spare.length > 0 && <div className="spare here"><p className="g">Taken out. They came with Trellis.</p>{spare.map((x) => <p key={x.id} className="row"><SkillIcon id={x.id} /><span>{x.name}</span><button className="b sm" disabled={!!doing} onClick={() => keep(x.id)}>Put back</button></p>)}</div>}</div>
        {s && <div>{kept && then && <><Renewed {...differ(kept, s)} /><p className="row renew"><span className="g">{then.problem || again(then.again)}</span><button className="b k" disabled={!!then.problem} onClick={() => void act(() => app.change(changes))}>Use it for {list(behind.map((x) => x.name))}</button></p></>}
          {found && have && have.sha !== s.sha && <Renewed {...differ(have, s)} />}
          {found && <p className="row renew"><span className="g">{have?.sha === s.sha ? 'This is already in your library.' : 'Trellis has not reviewed it. Read the instructions first: the agent of a step will follow them.'}</span><button className="b k" disabled={!!doing || have?.sha === s.sha} onClick={() => keep(s.id)}>{have && have.sha !== s.sha ? 'Use this version' : 'Add this skill'}</button></p>}
          <Detail skill={s} users={users(s.id).map((u) => u.name)} />
          {!found && <div className="row own here">{asking ? <><span>Take it out of your library? Steps that use it keep their copy.{s.from ? '' : ' Your folder stays.'}</span><button className="b sm" onClick={() => setAsking(false)}>Keep it</button><button className="b sm" onClick={() => go('drop', async () => { await app.dropSkill(s.id); setAt(''); await load(); })}>Take it out</button></> : <>{s.from ? <button className="b sm" disabled={!!doing} onClick={() => go('renew', async () => { const k = await app.renewSkill(s.id); await load(); setNote(k ? 'This is now the newest version.' : 'You have the newest version.'); })}>{doing === 'renew' ? 'Looking…' : 'Get the newest version'}</button> : <button className="b sm" disabled={!!doing} onClick={folder}>Add it again to renew it</button>}<button className="b sm" onClick={() => setAsking(true)}>Take it out</button>{note && <span className="g" role="status">{note}</span>}</>}</div>}</div>}
      </div>
  </>);
}
