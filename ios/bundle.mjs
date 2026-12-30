import { resolve } from 'node:path';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { wordsPlugin } from '../build/words.ts';

const { TARGET_BUILD_DIR, UNLOCALIZED_RESOURCES_FOLDER_PATH } = process.env;
const outDir = TARGET_BUILD_DIR && UNLOCALIZED_RESOURCES_FOLDER_PATH
  ? resolve(TARGET_BUILD_DIR, UNLOCALIZED_RESOURCES_FOLDER_PATH, 'Web')
  : resolve('dist/ios-webview/Web');

await build({
  configFile: false, root: 'src/ui', base: './', plugins: [wordsPlugin(), react(), {
    name: 'ios-csp',
    transformIndexHtml: (html) => html.replace("connect-src 'self' ws://localhost:*", "connect-src 'self'"),
  }],
  build: { target: 'safari17', outDir, emptyOutDir: true },
});
