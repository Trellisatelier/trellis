// The process that holds the speech model. It gets sound and answers with text. It has no use for the network, so it has none.
import { whisper } from './whisper.ts';

globalThis.fetch = () => Promise.reject(new Error('no network here'));
let model: ReturnType<typeof whisper> | undefined, last: Promise<void> = Promise.resolve();
process.parentPort.on('message', ({ data: { id, sound } }: { data: { id: number; sound: Float32Array } }) => {
  last = last.then(async () => {
    try { model ??= whisper(process.argv.at(-1)!); process.parentPort.postMessage({ id, text: await (await model)(sound) }); }
    catch (e) { model = undefined; process.parentPort.postMessage({ id, error: String(e) }); }
  });
});
