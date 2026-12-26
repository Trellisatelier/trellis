// User-initiated Trellis app update check against the fixed Trellisatelier/trellis GitHub Releases endpoint.
// Pure logic (injectable fetch, no Electron/shell execution) so every version, prerelease, security, and failure path is unit-testable.
import type { InstallMethod, ReleaseSummary, UpdateCheckResult, UpdateInfo } from './types.ts';

export const UPSTREAM_REPO = 'Trellisatelier/trellis';
export const UPSTREAM_RELEASES_API = 'https://api.github.com/repos/Trellisatelier/trellis/releases?per_page=15';
export const UPSTREAM_RELEASES_URL = 'https://github.com/Trellisatelier/trellis/releases';
export const HOMEBREW_TAP_URL = 'https://github.com/Trellisatelier/homebrew-trellis';
export const HOMEBREW_UPGRADE_CMD = 'brew upgrade --cask trellisatelier/trellis/trellis';
export const HOMEBREW_INSTALL_CMD = 'brew install --cask trellisatelier/trellis/trellis';

const STABLE_SEMVER = /^v?(\d+)\.(\d+)\.(\d+)$/;
const SHA256_DIGEST = /^sha256:([0-9a-f]{64})$/i;

/** Parses a strictly stable MAJOR.MINOR.PATCH version (with optional leading `v`). Rejects prereleases and build metadata. */
export function parseStableSemver(raw: unknown): [number, number, number] | null {
  if (typeof raw !== 'string') return null;
  const m = STABLE_SEMVER.exec(raw.trim());
  if (!m) return null;
  const nums = [Number(m[1]), Number(m[2]), Number(m[3])] as [number, number, number];
  return nums.every((n) => Number.isSafeInteger(n) && n >= 0) ? nums : null;
}

/** Compares two parsed semver tuples: -1 if a < b, 0 if equal, 1 if a > b. */
export function compareSemver(a: readonly [number, number, number], b: readonly [number, number, number]): -1 | 0 | 1 {
  for (let i = 0; i < 3; i++) {
    if (a[i]! < b[i]!) return -1;
    if (a[i]! > b[i]!) return 1;
  }
  return 0;
}

/** Validates that a URL is an HTTPS link strictly under Trellisatelier/trellis releases or Trellisatelier/homebrew-trellis. */
export function isTrustedReleaseUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string' || !raw.trim() || /[\p{Cc}\s]/u.test(raw)) return false;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || u.hostname !== 'github.com' || u.username || u.password || u.port) return false;
  return (
    u.pathname === '/Trellisatelier/trellis/releases' ||
    u.pathname.startsWith('/Trellisatelier/trellis/releases/') ||
    u.pathname === '/Trellisatelier/homebrew-trellis' ||
    u.pathname.startsWith('/Trellisatelier/homebrew-trellis/')
  );
}

/** Detects how this copy of Trellis was installed so update instructions match the user's setup. */
export function detectInstallMethod(opts: {
  isPackaged: boolean;
  execPath: string;
  resolvedExecPath?: string;
  caskroomExists?: boolean;
}): InstallMethod {
  if (!opts.isPackaged) return 'source';
  const paths = [opts.execPath, opts.resolvedExecPath ?? ''].filter(Boolean);
  if (paths.some((p) => /\/Caskroom\/trellis\//i.test(p))) return 'homebrew';
  if (paths.some((p) => /\/dist\/mac-arm64\/Trellis\.app\//i.test(p))) return 'source';
  if (opts.caskroomExists && paths.some((p) => /^(\/Users\/[^/]+)?\/Applications\/Trellis\.app\//.test(p))) return 'homebrew-likely';
  return 'dmg';
}

/** Builds static installation metadata for the Updates panel without performing any network request. */
export function buildUpdateInfo(currentVersion: string, installMethod: InstallMethod): UpdateInfo {
  return {
    currentVersion,
    installMethod,
    releasesUrl: UPSTREAM_RELEASES_URL,
    homebrewTapUrl: HOMEBREW_TAP_URL,
    upgradeCommand: installMethod === 'homebrew' || installMethod === 'homebrew-likely' ? HOMEBREW_UPGRADE_CMD : HOMEBREW_INSTALL_CMD,
    autoInstallSupported: installMethod === 'dmg',
  };
}

/** Extracts concise, plain-text release highlights from GitHub release Markdown. */
export function extractHighlights(body: unknown, maxItems = 5): string[] {
  if (typeof body !== 'string' || !body.trim()) return [];
  const clean = body.replace(/```[\s\S]*?```/g, '');
  const out: string[] = [];
  for (const rawLine of clean.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('>')) continue;
    const bullet = /^[-*]\s+(.+)$/.exec(line)?.[1];
    if (!bullet) continue;
    const plain = bullet
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[*_`]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (plain.length >= 12) {
      out.push(plain.length > 180 ? `${plain.slice(0, 179)}…` : plain);
      if (out.length >= maxItems) break;
    }
  }
  return out;
}

type RawAsset = { name?: unknown; browser_download_url?: unknown; size?: unknown; digest?: unknown };
type RawRelease = {
  tag_name?: unknown;
  name?: unknown;
  html_url?: unknown;
  draft?: unknown;
  prerelease?: unknown;
  published_at?: unknown;
  body?: unknown;
  assets?: unknown;
};

/** Validates upstream GitHub Releases JSON and picks the highest stable release (skipping drafts, prereleases, and untrusted URLs). */
export function selectLatestStableRelease(
  payload: unknown,
): { ok: true; release: ReleaseSummary | null } | { ok: false; error: string } {
  const list = Array.isArray(payload) ? payload : payload && typeof payload === 'object' ? [payload] : null;
  if (!list) return { ok: false, error: 'GitHub returned an unexpected release format.' };

  let best: { semver: [number, number, number]; summary: ReleaseSummary } | null = null;
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const r = item as RawRelease;
    if (r.draft === true || r.prerelease === true) continue;
    const semver = parseStableSemver(r.tag_name);
    if (!semver) continue;
    if (!isTrustedReleaseUrl(r.html_url)) continue;

    const version = semver.join('.');
    const tag = typeof r.tag_name === 'string' ? r.tag_name.trim() : `v${version}`;
    const name = typeof r.name === 'string' && r.name.trim() ? r.name.trim() : `Trellis ${version}`;
    const publishedAt = typeof r.published_at === 'string' && !Number.isNaN(Date.parse(r.published_at)) ? r.published_at : '';
    const body = typeof r.body === 'string' ? r.body : '';

    let dmgAsset: ReleaseSummary['dmgAsset'] = null;
    if (Array.isArray(r.assets)) {
      const expectedName = `Trellis-${version}-arm64.dmg`;
      const found = (r.assets as RawAsset[]).find(
        (a) =>
          a &&
          typeof a === 'object' &&
          a.name === expectedName &&
          isTrustedReleaseUrl(a.browser_download_url) &&
          typeof a.size === 'number' &&
          Number.isFinite(a.size) &&
          a.size > 0,
      );
      if (found) {
        const digestMatch = typeof found.digest === 'string' ? SHA256_DIGEST.exec(found.digest.trim()) : null;
        dmgAsset = {
          name: found.name as string,
          url: found.browser_download_url as string,
          size: found.size as number,
          ...(digestMatch ? { sha256: digestMatch[1]!.toLowerCase() } : {}),
        };
      }
    }

    const summary: ReleaseSummary = {
      version,
      tag,
      name,
      publishedAt,
      url: r.html_url,
      highlights: extractHighlights(body),
      dmgAsset,
      adhocNotice: /ad-?hoc|not\s+(apple\s+)?notarized|gatekeeper/i.test(body) || !body.trim(),
    };

    if (!best || compareSemver(semver, best.semver) > 0) {
      best = { semver, summary };
    }
  }
  return { ok: true, release: best?.summary ?? null };
}

function isOfflineError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; message?: string; code?: string; cause?: { code?: string; message?: string } };
  const code = e.code ?? e.cause?.code ?? '';
  if (/^(ENOTFOUND|ECONNREFUSED|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ECONNRESET|ETIMEDOUT|ERR_INTERNET_DISCONNECTED)$/i.test(code)) {
    return true;
  }
  const msg = `${e.message ?? ''} ${e.cause?.message ?? ''}`;
  return /fetch failed|network|offline|enotfound|econnrefused|eai_again|dns|timed out/i.test(msg);
}

/** User-initiated check against the fixed Trellisatelier/trellis GitHub Releases API. Never downloads or installs binaries. */
export async function checkForUpdates(opts: {
  currentVersion: string;
  installMethod: InstallMethod;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}): Promise<UpdateCheckResult> {
  const checkedAt = new Date().toISOString();
  const base = {
    currentVersion: opts.currentVersion,
    installMethod: opts.installMethod,
    checkedAt,
    releasesUrl: UPSTREAM_RELEASES_URL,
    homebrewTapUrl: HOMEBREW_TAP_URL,
  };
  const current = parseStableSemver(opts.currentVersion);
  if (!current) {
    return { ...base, status: 'error', latest: null, message: 'This build does not report a valid semantic version.' };
  }

  const doFetch = opts.fetchImpl ?? fetch;
  const signal = opts.signal ?? AbortSignal.timeout(12_000);
  let res: Response;
  try {
    res = await doFetch(UPSTREAM_RELEASES_API, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `Trellis/${opts.currentVersion}`,
      },
      redirect: 'follow',
      signal,
    });
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    if (timedOut || isOfflineError(err)) {
      return {
        ...base,
        status: 'offline',
        latest: null,
        message: timedOut
          ? 'Checking GitHub timed out. Check your internet connection and try again.'
          : 'Could not reach GitHub. Check your internet connection and try again.',
      };
    }
    return {
      ...base,
      status: 'error',
      latest: null,
      message: 'Could not check for updates right now. Try again later.',
    };
  }

  if (res.status === 403 || res.status === 429) {
    return {
      ...base,
      status: 'error',
      latest: null,
      message: 'GitHub temporarily limited update checks. Try again in a few minutes or open Releases in your browser.',
    };
  }
  if (!res.ok) {
    return {
      ...base,
      status: 'error',
      latest: null,
      message: `GitHub returned status ${res.status} while checking for updates.`,
    };
  }

  let payload: unknown;
  try {
    payload = await res.json();
  } catch {
    return {
      ...base,
      status: 'error',
      latest: null,
      message: 'GitHub returned unreadable release data.',
    };
  }

  const picked = selectLatestStableRelease(payload);
  if (!picked.ok) {
    return { ...base, status: 'error', latest: null, message: picked.error };
  }
  if (!picked.release) {
    return {
      ...base,
      status: 'error',
      latest: null,
      message: 'No stable Trellis release was found on GitHub.',
    };
  }

  const latestSemver = parseStableSemver(picked.release.version)!;
  const cmp = compareSemver(latestSemver, current);
  if (cmp > 0) {
    return {
      ...base,
      status: 'update-available',
      latest: picked.release,
      message: `Trellis ${picked.release.version} is available.`,
    };
  }
  return {
    ...base,
    status: 'up-to-date',
    latest: picked.release,
    message:
      cmp < 0
        ? `Trellis ${opts.currentVersion} is newer than the latest published release (${picked.release.version}).`
        : `Trellis ${opts.currentVersion} is up to date.`,
  };
}
