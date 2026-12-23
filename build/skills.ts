// Fetches the skills that come with Trellis, as they are on GitHub now: node build/skills.ts
// Read what changed (git diff skills) before you commit it. People can take these out, renew them, and add others.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { look } from '../src/engine/github.ts';
import { get } from '../src/engine/web.ts';

const FROM = ['https://github.com/Artlands/human-writing', 'https://github.com/Adkid-Zephyr/anti-defensive-writing-Skill/tree/HEAD/skills/anti-defensive-writing-en', 'https://github.com/ChenLiu-1996/figures4papers', 'https://github.com/gulucaptain/Best-Paper-Writing-Skill'];
for (const s of (await Promise.all(FROM.map((a) => look(a, AbortSignal.timeout(50_000))))).flat()) {
  writeFileSync(join(import.meta.dirname, '../skills', `${s.id}.json`), `${JSON.stringify(s, null, 1)}\n`);
  // the authors' licenses ask that their text goes along with every copy
  const { repo, sha, path } = s.from!, texts = await Promise.all(['LICENSE', `${path}/LICENSE-base-skill`].map((f) => get(`https://raw.githubusercontent.com/${repo}/${sha}/${f}`, AbortSignal.timeout(20_000)).then((p) => p.data.toString('utf8'), () => ''))); if (!texts[0]) throw new Error(`${repo} has no license`);
  mkdirSync(join(import.meta.dirname, '../skills/licenses'), { recursive: true }); writeFileSync(join(import.meta.dirname, '../skills/licenses', `${s.id}.txt`), `${s.name}, from https://github.com/${repo}\n\n${texts.filter(Boolean).join('\n\n')}`);
  console.log(s.id, '|', s.name, '|', s.from, Object.entries(s.files).map(([f, t]) => `${f} ${t.length}`), 'programs', s.programs.length, 'left', s.left);
}
