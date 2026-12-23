// Skills from GitHub: the address of a repository, or of a folder in it. Only the texts of the skills are fetched, at one exact commit.
import { basename, dirname } from 'node:path/posix';
import { Plain, type Skill } from '../shared/types.ts';
import { build, isText, MAIN, MOST, SKIP } from './skills.ts';
import { get } from './web.ts';

type Entry = { path: string; type: string; mode: string; sha: string; size?: number };
const API = 'https://api.github.com/repos', MANY = 12, FILES = 60;

/** Which repository an address names, and which folder and version in it, if it says so. */
export function placeOf(address: string): { repo: string; ref?: string; path: string } {
  const [, owner, name, ref, path = ''] = /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/)?([\w-]{1,39})\/([\w.-]{1,100}?)(?:\.git)?(?:\/(?:tree|blob)\/([^/\s?#]+)(?:\/([^\s?#]*?))?)?\/?(?:[?#]\S*)?$/.exec(address.trim()) ?? [];
  if (!owner || !name || /^\.+$/.test(name)) throw new Plain('Paste the address of a repository on GitHub, such as https://github.com/owner/name.');
  let at = path; try { at = decodeURIComponent(path); } catch { /* it is meant as it stands */ }
  return { repo: `${owner}/${name}`, ...(ref ? { ref } : {}), path: at.replace(/(^|\/)SKILL\.md$/, '').replace(/\/$/, '') };
}

const ask = async (url: string, signal: AbortSignal) => {
  try { return JSON.parse((await get(url, signal, 10_000_000)).data.toString('utf8')); } catch (e) {
    signal.throwIfAborted(); const status = e instanceof Plain ? /\((\d{3})\)/.exec(e.message)?.[1] : '';
    throw new Plain(status === '404' || status === '422' ? 'GitHub does not have this, or it is private. Check the address.' : status === '403' || status === '429' ? 'GitHub answers only so many questions an hour. Try again later.' : 'GitHub could not be reached. Check your internet connection and try again.');
  }
};

/** Every skill at this address, as it is there now. Nothing is kept yet. */
export async function look(address: string, signal: AbortSignal): Promise<Skill[]> {
  const { repo: asked, ref, path } = placeOf(address), info = await ask(`${API}/${asked}`, signal), repo: string = info.full_name;
  const sha: string = (await ask(`${API}/${repo}/commits?sha=${encodeURIComponent(ref ?? info.default_branch)}&per_page=1`, signal))[0]?.sha; if (!sha) throw new Plain('This repository is empty.');
  const { tree, truncated } = await ask(`${API}/${repo}/git/trees/${sha}?recursive=1`, signal) as { tree: Entry[]; truncated: boolean };
  if (truncated) throw new Plain('This repository is too large to look through.');
  const files = tree.filter((e) => e.type === 'blob' && e.mode !== '120000'), raw = async (p: string) => (await get(`https://raw.githubusercontent.com/${repo}/${sha}/${p.split('/').map(encodeURIComponent).join('/')}`, signal)).data; // links are not followed
  const hidden = (p: string) => Number(/(^|\/)\./.test(p)), seen = new Set<string>();
  const mains = files.filter((e) => basename(e.path) === MAIN && (!path || e.path.startsWith(`${path}/`)) && !dirname(e.path).split('/').some((d) => SKIP.test(d))).sort((a, b) => hidden(a.path) - hidden(b.path) || (a.path < b.path ? -1 : 1)).filter((e) => !seen.has(e.sha) && seen.add(e.sha)); // some keep one more copy for each program
  if (!mains.length) throw new Plain(`There is no skill at this address. A skill is a folder with a file called ${MAIN}.`);
  if (mains.length > MANY) throw new Plain(`There are ${mains.length} skills here. Open the folder of the one you want on GitHub, and paste its address.`);
  const named = files.find((e) => /^licen[sc]e(\.\w+)?$/i.test(e.path)), said = info.license?.spdx_id, license: string = said && said !== 'NOASSERTION' ? said : named ? (await raw(named.path)).toString('utf8').split('\n').find((l) => l.trim())?.trim().slice(0, 80) ?? '' : '';
  const read = await Promise.all(mains.map(async (m) => {
    const dir = dirname(m.path) === '.' ? '' : dirname(m.path), mine = files.filter((e) => !dir || e.path.startsWith(`${dir}/`)).map((e) => ({ ...e, path: dir ? e.path.slice(dir.length + 1) : e.path }));
    const texts = new Map<string, Buffer>(), wanted = mine.filter((e) => e.path === MAIN || (isText(e.path) && (e.size ?? 0) <= MOST * 4 && !e.path.split('/').slice(0, -1).some((d) => SKIP.test(d) || d.startsWith('.')))).sort((a, b) => Number(b.path === MAIN) - Number(a.path === MAIN)).slice(0, FILES);
    await Promise.all(wanted.map(async (e) => { texts.set(e.path, await raw(dir ? `${dir}/${e.path}` : e.path)); }));
    return build({ name: dir ? basename(dir) : repo.split('/')[1]!, all: mine.map((e) => e.path).filter((p) => !p.split('/').some((d) => d.startsWith('.'))), read: (f) => texts.get(f) ?? null }, { repo, path: dir, sha, license });
  }).map((x) => x.catch((e) => { signal.throwIfAborted(); if (mains.length === 1 || !(e instanceof Plain)) throw e; return null; }))); // one that is not made well does not hide the others
  const good = read.filter((s) => s !== null); if (!good.length) throw new Plain('The skills at this address cannot be read.');
  return good;
}
