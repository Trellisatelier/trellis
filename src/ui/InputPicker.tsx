import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import type { InputPick } from '../shared/types.ts';
import { app, away, plain } from './bridge.ts';

function Selection({ batch, finish }: { batch: InputPick[]; finish: (files: string[]) => void }) {
  const [files, setFiles] = useState(batch.filter((x) => !x.error).map((x) => x.file));
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
  return <>
    <h2 id="selection-title">Review selected files</h2>
    <p>Only files in the ready list will be added. Page numbers start at 1 in each extracted PDF.</p>
    {batch.filter((x) => x.error).map(({ file, pages, error }) => <div className="why" key={file}>
      <p>{error}</p>
      {pages && <form className="row" onSubmit={async (e) => {
        e.preventDefault();
        const values = new FormData(e.currentTarget);
        setBusy(true); setProblem('');
        try {
          const selected = await app.selectPages(file, Number(values.get('first')), Number(values.get('last')));
          setFiles((all) => [...all, selected]);
        } catch (e) { setProblem(plain(e)); } finally { setBusy(false); }
      }}>
        <label>First page <input name="first" type="number" min="1" max={pages} required defaultValue={1} /></label>
        <label>Last page <input name="last" type="number" min="1" max={pages} required /></label>
        <span>of {pages}</span><button disabled={busy} className="b sm">Keep range</button>
      </form>}
    </div>)}
    {problem && <p className="err" role="alert">{problem}</p>}
    <h3 aria-live="polite">Ready · {files.length}</h3>
    {files.map((file) => <div className="row" key={file}>{file.split('/').at(-1)}
      <button className="lk" disabled={busy} onClick={() => setFiles(files.filter((p) => p !== file))}>Remove</button></div>)}
    <div className="row"><button className="b" onClick={() => finish([])}>Cancel</button>
      <button className="b k" disabled={!files.length || busy} onClick={() => finish(files)}>Add ready files</button></div>
  </>;
}

export async function pickInputs(): Promise<string[]> {
  if (away) return app.pickFiles();
  const batch = await app.pickBatch();
  if (!batch.some((f) => f.error)) return batch.map((f) => f.file);
  return new Promise((resolve) => {
    const popup = document.createElement('dialog');
    popup.className = 'input-picker';
    popup.setAttribute('aria-labelledby', 'selection-title');
    document.body.append(popup);
    const root = createRoot(popup);
    const finish = (files: string[]) => { popup.close(); root.unmount(); popup.remove(); resolve(files); };
    popup.oncancel = (e) => { e.preventDefault(); finish([]); };
    root.render(<Selection batch={batch} finish={finish} />);
    popup.showModal();
  });
}

export async function addInputs() {
  if (away) return app.addFiles();
  const files = await pickInputs();
  return files.length ? app.addFiles(files) : [];
}
