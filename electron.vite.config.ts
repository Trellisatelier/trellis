import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import { wordsPlugin } from './build/words.ts';

export default defineConfig({
  main: { build: { rollupOptions: { input: ['src/main/index.ts', 'src/main/voiceHelper.ts'] } }, resolve: { alias: { sharp: resolve('src/main/noSharp.ts') } } },
  // a sandboxed window can only load a CommonJS preload
  preload: { build: { rollupOptions: { input: 'src/main/preload.ts', output: { format: 'cjs', entryFileNames: 'preload.cjs' } } } },
  renderer: { root: 'src/ui', build: { rollupOptions: { input: 'src/ui/index.html' } }, plugins: [wordsPlugin(), react()] },
});
