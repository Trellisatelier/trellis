// Whisper on the graphics card. The settings and the way the language is found are those of Infinitary (MIT License).
import { basename, dirname } from 'node:path';

const HOW = { chunk_length_s: 30, stride_length_s: 5, return_timestamps: true };
type Scores = { data: Float32Array }[];

/** Loads the model from its folder, and gives back what turns sound (16 kHz, one channel) into text. */
export async function whisper(dir: string): Promise<(sound: Float32Array) => Promise<string>> {
  const { env, pipeline } = await import('@huggingface/transformers');
  Object.assign(env, { allowRemoteModels: false, allowLocalModels: true, localModelPath: dirname(dir), useFSCache: false });
  const asr: any = await pipeline('automatic-speech-recognition', basename(dir), { device: 'webgpu', dtype: { encoder_model: 'fp16', decoder_model_merged: 'q4' } });
  const t = asr.model.generation_config, start: number = t.decoder_start_token_id, languages = new Set<number>(Object.values(t.lang_to_id));
  return async (sound) => {
    // The library does not find the language and would translate everything into English. So one step of the model chooses it first.
    const { input_features } = await asr.processor(sound.subarray(0, 30 * 16_000));
    const only = (_ids: unknown, scores: Scores) => { for (const { data } of scores) for (let i = 0; i < data.length; i++) if (!languages.has(i)) data[i] = -Infinity; return scores; };
    const found = await asr.model.generate({ inputs: input_features, decoder_input_ids: [start], max_new_tokens: 1, logits_processor: [only] });
    return String((await asr(sound, { ...HOW, decoder_input_ids: [start, Number(found.tolist()[0].at(-1)), t.task_to_id.transcribe] })).text).trim();
  };
}
