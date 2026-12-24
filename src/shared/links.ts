// Shared URL detection helpers used by both the engine and step card UI.

export const MAX_LINKS = 3;
const URL_RE = /https?:\/\/[^\s<>"'`]+/gi;
const TRAILING = /[.,;:!?)\]}>'"]+$/;

function cleanUrl(raw: string): string {
  let u = raw.trim();
  while (TRAILING.test(u)) {
    // Keep balanced closing parentheses in URLs like Wikipedia links
    if (u.endsWith(')') && (u.match(/\(/g)?.length ?? 0) >= (u.match(/\)/g)?.length ?? 0)) break;
    u = u.slice(0, -1);
  }
  try {
    const parsed = new URL(u);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.href;
  } catch {
    return '';
  }
}

/** Unique http/https URLs found in user-provided text, up to MAX_LINKS. */
export function extractUrls(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const m of text.matchAll(URL_RE)) {
    const url = cleanUrl(m[0]);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push(url);
    if (out.length >= MAX_LINKS) break;
  }
  return out;
}

const normHostPath = (url: string) => {
  try {
    const u = new URL(url);
    return `${u.hostname.toLowerCase()}${u.pathname.replace(/\/+$/, '')}${u.search}`;
  } catch {
    return url.toLowerCase();
  }
};

/** URLs already recorded in an auto-fetched "Source: <url> (fetched YYYY-MM-DD)" section. */
export function fetchedUrlsIn(text: string): Set<string> {
  const seen = new Set<string>();
  for (const m of text.matchAll(/^Source:\s*(https?:\/\/\S+)\s+\(fetched\s+\d{4}-\d{2}-\d{2}\)/gmi)) {
    const url = cleanUrl(m[1]!);
    if (url) seen.add(normHostPath(url));
  }
  return seen;
}

/** URLs present in text that do not yet have an auto-fetched section in the document. */
export function unfetchedUrls(text: string): string[] {
  const done = fetchedUrlsIn(text);
  return extractUrls(text).filter((u) => !done.has(normHostPath(u)));
}
