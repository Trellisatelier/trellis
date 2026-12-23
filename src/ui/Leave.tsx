// Removing a project. The folder stays unless you say otherwise, and then it goes to the Trash.
import { useEffect, useRef, useState } from 'react';
import { app, away, list, place, plain } from './bridge.ts';

export type Leaving = { folder: string; name: string };
export const Bin = () => <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M9.500 7V4.500h5V7M6.500 7l.8 12.500h9.400L17.500 7M10.200 11v5M13.800 11v5" /></svg>;

export function Leave({ folder, name, onClose, onGone }: Leaving & { onClose: () => void; onGone: () => void }) {
  const box = useRef<HTMLDialogElement>(null), [what, setWhat] = useState<{ there: boolean; others: string[]; problem: string } | null>(null), [trash, setTrash] = useState(false), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { box.current?.showModal(); app.leaving(folder).then(setWhat, (e) => setError(plain(e))); }, [folder]);
  const others = what?.others ?? [], go = () => { setBusy(true); setError(''); void app.forget(folder, trash).then(onGone, (e) => { setError(plain(e)); setBusy(false); }); };
  return <dialog ref={box} className="leave" aria-labelledby="leave" onClose={onClose}>
    <h1 id="leave">Remove {name}?</h1>
    {what && !what.problem && <>{what.there && !away ? <div className="keepit">
      <label><input type="radio" name="folder" checked={!trash} onChange={() => setTrash(false)} /><span><b>Keep the folder</b><small>{place(folder)}. The project only leaves Trellis. To bring it back, press the folder at the top and choose this folder.</small></span></label>
      <label><input type="radio" name="folder" checked={trash} onChange={() => setTrash(true)} /><span><b>Also delete the folder</b><small>All its files, versions and conversations go to the Trash. You can take them back from there until you empty it.</small></span></label>
    </div> : <p>{what.there ? 'The project only leaves Trellis. Its folder stays. It can be deleted at the computer where Trellis runs.' : 'Its folder is not where it was, so only the entry in Trellis is removed.'}</p>}
    {trash && others.length > 0 && <p className="why"><b>The folder also holds {others.length === 1 ? 'something' : `${others.length} things`} that {others.length === 1 ? 'does' : 'do'} not belong to the project:</b> {list(others.length > 5 ? [...others.slice(0, 4), `${others.length - 4} more`] : others)}. {others.length === 1 ? 'It goes' : 'They go'} to the Trash too.</p>}
    <p className="g">Other projects keep the results they took from this one.</p></>}
    {(error || what?.problem) && <p className="err" role="alert">{error || what!.problem}</p>}
    <div className="row"><button className="b" onClick={() => box.current?.close()}>Cancel</button>{!what?.problem && <button className="b k" disabled={!what || busy} onClick={go}>{trash ? 'Remove and delete the folder' : 'Remove project'}</button>}</div>
  </dialog>;
}
