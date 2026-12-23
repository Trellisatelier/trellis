import '@fontsource-variable/schibsted-grotesk';
import '@fontsource/atkinson-hyperlegible/400.css';
import '@fontsource/atkinson-hyperlegible/700.css';
import { begin } from './language.ts';

await begin(); // every other file looks up its words while it is loaded
await import('./begin.tsx');
