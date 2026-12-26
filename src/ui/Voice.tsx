// Speaking instead of typing. The words are put where the cursor is, for you to read before anything is sent.
import { useEffect, useRef, useState } from 'react';
import type { VoiceView } from '../shared/types.ts';
import { app, plain } from './bridge.ts';
import { ios } from './ios.ts';
import { insert } from './insert.ts';

const Mic = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><rect x="9" y="2.5" width="6" height="12" rx="3" /><path d="M5 11.5a7 7 0 0 0 14 0M12 18.5v3" /></svg>;
const LONGEST = 5 * 60, BARS = [0.55, 0.85, 1, 0.75, 0.5];

type Note = { text: string; settings?: true; get?: string; /** The model is on its way. */ busy?: true };
type Recording = { finish: () => void; drop: () => void };
let current: Recording | undefined; // there is one microphone

type Box = { state: '' | 'asking' | 'on' | 'reading'; start: () => void; stop: (keep: boolean) => void };
const boxes = new Map<string, { current: Box }>(), HOLD = 250;
/** The right Option key, as in Infinitary: hold it to talk, or tap it to start and again to stop. The words go to the box you are in, or else to the main one. */
export function followKey() {
  let press: { at: number; box?: { current: Box } } | null = null;
  const drop = () => { const b = press?.box; press = null; b?.current.stop(false); };
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && current) {
      e.preventDefault(); e.stopImmediatePropagation(); press = null; current.drop(); return;
    }
    if (e.code !== 'AltRight') return drop(); // it was held to type a letter such as é
    if (e.repeat || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault(); const running = [...boxes.values()].find((b) => b.current.state === 'asking' || b.current.state === 'on');
    if (running) { press = null; running.current.stop(true); return; }
    const box = boxes.get(document.activeElement?.id ?? '') ?? ['wish-step', 'chat', 'question'].map((id) => boxes.get(id)).find(Boolean); if (!box || box.current.state === 'reading') return;
    press = { at: performance.now(), box }; box.current.start();
  }, true);
  window.addEventListener('keyup', (e) => { if (e.code !== 'AltRight') return; const p = press; press = null; if (p && performance.now() - p.at >= HOLD) p.box?.current.stop(true); }, true);
  window.addEventListener('blur', drop);
}

async function record(onLevel: (level: number) => void, onEnd: (sound: Float32Array | null) => void): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true }), rec = new MediaRecorder(stream), parts: Blob[] = [], live = new AudioContext(), ear = live.createAnalyser(), wave = new Float32Array(ear.fftSize);
  live.createMediaStreamSource(stream).connect(ear); let keep = true, frame = 0;
  const watch = () => { ear.getFloatTimeDomainData(wave); onLevel(Math.min(1, Math.sqrt(wave.reduce((n, x) => n + x * x, 0) / wave.length) * 7)); frame = requestAnimationFrame(watch); }; watch();
  rec.ondataavailable = (e) => parts.push(e.data);
  rec.onstop = () => {
    cancelAnimationFrame(frame); stream.getTracks().forEach((t) => t.stop()); void live.close();
    if (!keep) return onEnd(null);
    void new Blob(parts).arrayBuffer().then((b) => new OfflineAudioContext(1, 1, 16_000).decodeAudioData(b)).then((d) => onEnd(d.getChannelData(0)), () => onEnd(new Float32Array())); // also brings it to 16 kHz
  };
  rec.start();
  const end = (k: boolean) => { if (rec.state !== 'inactive') { keep = k; rec.stop(); } };
  stream.getTracks()[0]!.onended = () => end(true); // the microphone was unplugged
  return { finish: () => end(true), drop: () => end(false) };
}

type SpeechProps = { id: string; value: string; onChange: (text: string) => void; onHeard?: (text: string) => void };

/** Only the Mac uses the desktop speech model and its keyboard shortcut. */
export function Speak(props: SpeechProps) {
  if (ios) return <Dictate {...props} bridge={ios} />;
  return <DesktopSpeak {...props} />;
}

let sequence = 0;
function Dictate({ id, onChange, bridge }: SpeechProps & { bridge: NonNullable<typeof ios> }) {
  const pending = useRef<string | null>(null);
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
  useEffect(() => () => {
    if (pending.current) void bridge.cancelDictation(pending.current).catch(() => {});
    pending.current = null;
  }, [id, bridge]);

  const start = async () => {
    const field = document.getElementById(id);
    if (!(field instanceof HTMLTextAreaElement) || field.disabled || field.readOnly || pending.current) return;
    const token = String(++sequence), { value, selectionStart, selectionEnd } = field;
    pending.current = token;
    setBusy(true); setProblem('');
    try {
      const words = await bridge.dictate(token);
      if (pending.current !== token || !words.trim() || document.getElementById(id) !== field || field.readOnly || field.disabled) return;
      if (field.value !== value) { setProblem('The text changed while you were speaking. Try again.'); return; }
      const got = insert(value, selectionStart, words, selectionEnd);
      onChange(got.text);
      requestAnimationFrame(() => {
        if (field.isConnected) { field.focus(); field.setSelectionRange(got.at, got.at); }
      });
    } catch (error) {
      if (pending.current === token) setProblem(plain(error));
    } finally {
      if (pending.current === token) { pending.current = null; setBusy(false); }
    }
  };
  return <>
    <button type="button" className="mic dictate" aria-label="Speak instead of typing" aria-controls={id} title="Speak instead of typing" disabled={busy} onClick={() => void start()}><Mic /></button>
    {problem && <p className="heard" role="status">{problem}</p>}
  </>;
}

function DesktopSpeak({ id, value, onChange, onHeard }: SpeechProps) {
  const [state, setState] = useState<Box['state']>(''), [level, setLevel] = useState(0), [since, setSince] = useState(0), [note, setNote] = useState<Note | null>(null);
  const mine = useRef<Recording>(undefined), gone = useRef(false), early = useRef(false), key = useRef<Box>(null!), now = useRef({ value, onChange, onHeard }); now.current = { value, onChange, onHeard };
  useEffect(() => { gone.current = false; boxes.set(id, key); return () => { gone.current = true; if (boxes.get(id) === key) boxes.delete(id); mine.current?.drop(); }; }, [id]);
  useEffect(() => { if (state !== 'on') return; const t = setInterval(() => setSince((n) => n + 1), 1000); return () => clearInterval(t); }, [state]);
  useEffect(() => { if (since >= LONGEST) mine.current?.finish(); }, [since]);
  useEffect(() => { if (!note?.busy) return; const t = setTimeout(() => void app.voice().then(model), 700); return () => clearTimeout(t); }, [note]);
  /** Says what is known about the speech model. True if it can be used. */
  const model = (v: VoiceView) => {
    if (v.state === 'ready') setNote((n) => (n?.busy ? { text: 'The speech model is ready. Press the microphone, or hold the right ⌥ key, and speak.' } : null));
    else if (v.state === 'getting') setNote({ text: `Downloading the speech model, ${Math.floor(v.part * 100)}%. You can go on working.`, busy: true });
    else if (v.state === 'cannot') setNote({ text: v.problem });
    else setNote({ text: v.problem || `Trellis turns speech into text on this Mac. For this it needs a speech model, which is downloaded once (${(v.bytes / 1e9).toFixed(1)} GB).`, get: v.problem ? 'Try again' : 'Download it' });
    return v.state === 'ready';
  };
  const box = () => document.getElementById(id) as HTMLTextAreaElement | null;
  const heard = async (sound: Float32Array | null) => {
    if (current === mine.current) current = undefined; mine.current = undefined; if (gone.current) return;
    if (!sound) { setState(''); box()?.focus(); return; }
    setState('reading');
    try {
      const words = await app.hear(sound); if (gone.current) return;
      if (!words) { setNote({ text: 'No words were heard. Check that the right microphone is chosen, and speak a little closer.' }); return; }
      const e = box(), { value: was, onChange: put, onHeard: then } = now.current, got = insert(was, e && e.selectionStart !== null ? e.selectionStart : was.length, words); put(got.text);
      requestAnimationFrame(() => { const b = box(); b?.focus(); b?.setSelectionRange(got.at, got.at); }); then?.(got.text);
    } catch (e) { if (!gone.current) setNote({ text: plain(e) }); } finally { if (!gone.current) setState(''); }
  };
  const start = async () => {
    setNote(null); setState('asking'); current?.drop(); early.current = false;
    try {
      if (!model(await app.voice())) { setState(''); return; }
      if (!await app.microphone()) { setState(''); setNote({ text: 'macOS does not let Trellis use the microphone.', settings: true }); return; }
      const r = await record(setLevel, (s) => void heard(s)); if (gone.current || early.current) return r.drop(); // the box was closed or the key let go meanwhile
      current = mine.current = r; setSince(0); setState('on');
    } catch { setState(''); setNote({ text: 'No microphone could be used. Connect one, or type instead.' }); }
  };
  key.current = { state, start: () => void start(), stop: (keep) => { if (!mine.current) early.current = true; else if (keep) mine.current.finish(); else mine.current.drop(); } };
  return <>
    {state === 'on' ? <span className="rec" role="group" aria-label="Recording"><button type="button" className="ib" aria-label="Throw the recording away" title="Throw it away (Esc)" onClick={() => mine.current?.drop()}>×</button>
        <span className="lvl" aria-hidden="true">{BARS.map((b, i) => <i key={i} style={{ transform: `scaleY(${0.16 + 0.84 * level * b})` }} />)}</span><time>{Math.floor(since / 60)}:{String(since % 60).padStart(2, '0')}</time>
        <button type="button" className="b sm" onClick={() => mine.current?.finish()}>Done speaking</button></span>
      : state === 'reading' ? <span className="rec g" role="status">Writing it down…</span>
      : <button type="button" className="mic here" aria-label="Speak instead of typing" title="Speak instead of typing (hold the right ⌥ key, or tap it)" disabled={state === 'asking'} onClick={() => void start()}><Mic /></button>}
    {note && <p className="heard" role="status">{note.text} {note.settings && <button type="button" className="lk" onClick={() => void app.microphoneSettings()}>Open System Settings</button>}{note.get && <button type="button" className="lk" onClick={() => void app.voice(true).then(model)}>{note.get}</button>}</p>}
  </>;
}
