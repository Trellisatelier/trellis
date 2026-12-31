import { useEffect, useState } from 'react';
import type { FolderReview } from '../shared/types.ts';
import { textChanges } from '../shared/rounds.ts';
import { app, plain } from './bridge.ts';
import { ChangeLines } from './Rounds.tsx';

type Props = { id: string; n: number; current: number; act: (f: () => Promise<unknown>) => Promise<boolean> };

export function FolderChanges({ id, n, current, act }: Props) {
  const [review, setReview] = useState<FolderReview | null>(null);
  const [error, setError] = useState(''), [working, setWorking] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    let generation = 0;
    const read = () => {
      const mine = ++generation;
      setReview(null); setError('');
      void app.folderReview(id, n).then((r) => { if (mine === generation) setReview(r); },
        (e) => { if (mine === generation) setError(plain(e)); });
    };
    read();
    window.addEventListener('focus', read);
    return () => { generation++; window.removeEventListener('focus', read); };
  }, [open, id, n, current]);
  const decide = async (save: boolean) => {
    if (!review || working) return;
    setWorking(true);
    try {
      await act(() => save ? app.saveFolderEdits(id, n, review.token) : app.restoreFolder(id, n, review.token));
    } finally { setWorking(false); }
  };
  return <section className="pane folder-edits">
    <div className="row"><b>Version files changed</b> · v{n}
      <button className="b sm" onClick={() => act(() => app.show(id, n))}>Show version in Finder</button>
      <button className="b sm" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Close' : 'Compare changes'}</button>
    </div>
    {open && (error ? <p role="alert">{error}</p> : !review ? <progress /> : <>
      {review.files.map((f) => <div key={f.name}>
        <b>{f.name}</b>{f.missing && <span className="err"> · Missing</span>}
        {f.before !== undefined && <ChangeLines result={textChanges(f.before, f.after!)} />}
      </div>)}
      <p className="g">Both actions keep the edited folder beside the restored copy.</p>
      {review.files.some((f) => !f.source) && <p className="g">Only source edits can be imported. Generated files stay in the backup.</p>}
      {review.reason && <p>{review.reason}</p>}
      <div className="row">
        <button className="b sm" disabled={working} onClick={() => decide(false)}>Restore approved files</button>
        {!review.reason && <button className="b k sm" disabled={working} onClick={() => decide(true)}>Save as a new version</button>}
        {!review.reason && <span className="g">v{n} → v{current + 1}</span>}
      </div>
    </>)}
  </section>;
}
