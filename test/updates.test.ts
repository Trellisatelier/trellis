import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import {
  buildUpdateInfo,
  checkForUpdates,
  compareSemver,
  detectInstallMethod,
  extractHighlights,
  HOMEBREW_INSTALL_CMD,
  HOMEBREW_UPGRADE_CMD,
  isTrustedReleaseUrl,
  parseStableSemver,
  selectLatestStableRelease,
  UPSTREAM_RELEASES_API,
} from '../src/shared/updates.ts';

function mockResponse(body: unknown, status = 200): Response {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return new Response(text, { status, headers: { 'content-type': 'application/json' } });
}

describe('Semver parsing, comparison, and URL trust validation', () => {
  test('parseStableSemver accepts stable versions and rejects prereleases/malformed strings', () => {
    assert.deepEqual(parseStableSemver('0.2.0'), [0, 2, 0]);
    assert.deepEqual(parseStableSemver('v0.2.0'), [0, 2, 0]);
    assert.deepEqual(parseStableSemver('v1.12.3'), [1, 12, 3]);
    assert.equal(parseStableSemver('0.3.0-beta.1'), null);
    assert.equal(parseStableSemver('v0.3.0-rc.1'), null);
    assert.equal(parseStableSemver('0.3.0+build1'), null);
    assert.equal(parseStableSemver('0.2'), null);
    assert.equal(parseStableSemver('latest'), null);
    assert.equal(parseStableSemver(''), null);
    assert.equal(parseStableSemver(null), null);
  });

  test('compareSemver orders patch, minor, and multi-digit major versions accurately', () => {
    assert.equal(compareSemver([0, 2, 0], [0, 2, 0]), 0);
    assert.equal(compareSemver([0, 2, 1], [0, 2, 0]), 1);
    assert.equal(compareSemver([0, 2, 0], [0, 2, 1]), -1);
    assert.equal(compareSemver([0, 10, 0], [0, 2, 9]), 1);
    assert.equal(compareSemver([1, 0, 0], [0, 99, 99]), 1);
  });

  test('isTrustedReleaseUrl allows only Trellisatelier HTTPS GitHub release and tap URLs', () => {
    assert.equal(isTrustedReleaseUrl('https://github.com/Trellisatelier/trellis/releases'), true);
    assert.equal(isTrustedReleaseUrl('https://github.com/Trellisatelier/trellis/releases/tag/v0.2.0'), true);
    assert.equal(isTrustedReleaseUrl('https://github.com/Trellisatelier/trellis/releases/download/v0.2.0/Trellis-0.2.0-arm64.dmg'), true);
    assert.equal(isTrustedReleaseUrl('https://github.com/Trellisatelier/homebrew-trellis'), true);

    assert.equal(isTrustedReleaseUrl('http://github.com/Trellisatelier/trellis/releases/tag/v0.2.0'), false);
    assert.equal(isTrustedReleaseUrl('https://evil.example/Trellisatelier/trellis/releases/tag/v0.2.0'), false);
    assert.equal(isTrustedReleaseUrl('https://github.com/otherorg/trellis/releases/tag/v0.2.0'), false);
    assert.equal(isTrustedReleaseUrl('javascript:alert(1)'), false);
    assert.equal(isTrustedReleaseUrl('file:///Applications/Trellis.app'), false);
    assert.equal(isTrustedReleaseUrl('https://user@github.com/Trellisatelier/trellis/releases'), false);
  });
});

describe('Upstream release filtering and install method detection', () => {
  test('selectLatestStableRelease ignores drafts, prereleases, and untrusted URLs and selects highest stable', () => {
    const picked = selectLatestStableRelease([
      { tag_name: 'v0.4.0-beta.1', prerelease: true, draft: false, html_url: 'https://github.com/Trellisatelier/trellis/releases/tag/v0.4.0-beta.1' },
      { tag_name: 'v0.5.0', prerelease: false, draft: true, html_url: 'https://github.com/Trellisatelier/trellis/releases/tag/v0.5.0' },
      { tag_name: 'v0.9.0', prerelease: false, draft: false, html_url: 'https://evil.example/releases/v0.9.0' },
      { tag_name: 'v0.2.0', name: 'Trellis 0.2.0', prerelease: false, draft: false, html_url: 'https://github.com/Trellisatelier/trellis/releases/tag/v0.2.0', published_at: '2026-12-24T22:00:00Z' },
      {
        tag_name: 'v0.3.0',
        name: 'Trellis 0.3.0',
        prerelease: false,
        draft: false,
        html_url: 'https://github.com/Trellisatelier/trellis/releases/tag/v0.3.0',
        published_at: '2026-12-28T10:00:00Z',
        body: '# Trellis 0.3.0\n\n- **Faster Weave rendering** for large multi-step graphs.\n- **Improved slide editing** with cleaner keyboard focus.\n\n> Ad-hoc signed, not notarized.',
        assets: [
          {
            name: 'Trellis-0.3.0-arm64.dmg',
            browser_download_url: 'https://github.com/Trellisatelier/trellis/releases/download/v0.3.0/Trellis-0.3.0-arm64.dmg',
            size: 140_000_000,
            digest: `sha256:${'a'.repeat(64)}`,
          },
          {
            name: 'Trellis-0.3.0-arm64.dmg',
            browser_download_url: 'https://evil.example/Trellis-0.3.0-arm64.dmg',
            size: 140_000_000,
          },
        ],
      },
    ]);
    assert.equal(picked.ok, true);
    if (!picked.ok) return;
    assert.equal(picked.release?.version, '0.3.0');
    assert.equal(picked.release?.tag, 'v0.3.0');
    assert.equal(picked.release?.dmgAsset?.name, 'Trellis-0.3.0-arm64.dmg');
    assert.equal(picked.release?.dmgAsset?.sha256, 'a'.repeat(64));
    assert.equal(picked.release?.adhocNotice, true);
    assert.equal(picked.release?.highlights.length, 2);
  });

  test('detectInstallMethod distinguishes direct Homebrew, heuristic Caskroom+Applications, standalone Mac app, and source builds', () => {
    assert.equal(detectInstallMethod({ isPackaged: false, execPath: '/opt/homebrew/bin/electron' }), 'source');
    assert.equal(detectInstallMethod({ isPackaged: true, execPath: '/Users/test/Trellis/dist/mac-arm64/Trellis.app/Contents/MacOS/Trellis', caskroomExists: true }), 'source');
    assert.equal(detectInstallMethod({ isPackaged: true, execPath: '/Applications/Trellis.app/Contents/MacOS/Trellis', resolvedExecPath: '/opt/homebrew/Caskroom/trellis/0.2.0/Trellis.app/Contents/MacOS/Trellis' }), 'homebrew');
    assert.equal(detectInstallMethod({ isPackaged: true, execPath: '/Applications/Trellis.app/Contents/MacOS/Trellis', caskroomExists: true }), 'homebrew-likely');
    assert.equal(detectInstallMethod({ isPackaged: true, execPath: '/Users/test/Applications/Trellis.app/Contents/MacOS/Trellis', caskroomExists: true }), 'homebrew-likely');
    assert.equal(detectInstallMethod({ isPackaged: true, execPath: '/Applications/Trellis.app/Contents/MacOS/Trellis', caskroomExists: false }), 'dmg');
  });

  test('buildUpdateInfo reports autoInstallSupported=false and appropriate Homebrew command', () => {
    const brewInfo = buildUpdateInfo('0.2.0', 'homebrew');
    assert.equal(brewInfo.autoInstallSupported, false);
    assert.equal(brewInfo.upgradeCommand, HOMEBREW_UPGRADE_CMD);

    const likelyInfo = buildUpdateInfo('0.2.0', 'homebrew-likely');
    assert.equal(likelyInfo.autoInstallSupported, false);
    assert.equal(likelyInfo.upgradeCommand, HOMEBREW_UPGRADE_CMD);

    const dmgInfo = buildUpdateInfo('0.2.0', 'dmg');
    assert.equal(dmgInfo.autoInstallSupported, false);
    assert.equal(dmgInfo.upgradeCommand, HOMEBREW_INSTALL_CMD);
  });

  test('extractHighlights strips markdown formatting and code blocks cleanly', () => {
    const items = extractHighlights('## Notes\n```sh\nbrew install foo\n```\n- **Feature one** with [a link](https://example.org) and `code`.\n- Short\n- Another clear improvement for users.');
    assert.deepEqual(items, ['Feature one with a link and code.', 'Another clear improvement for users.']);
  });
});

describe('checkForUpdates mocked end-to-end states', () => {
  test('uses fixed trusted GitHub endpoint and reports update-available when newer stable exists', async () => {
    let seenUrl = '';
    const res = await checkForUpdates({
      currentVersion: '0.2.0',
      installMethod: 'homebrew',
      fetchImpl: (async (url) => {
        seenUrl = String(url);
        return mockResponse([
          { tag_name: 'v0.3.0-rc.1', prerelease: true, draft: false, html_url: 'https://github.com/Trellisatelier/trellis/releases/tag/v0.3.0-rc.1' },
          { tag_name: 'v0.2.1', name: 'Trellis 0.2.1', prerelease: false, draft: false, html_url: 'https://github.com/Trellisatelier/trellis/releases/tag/v0.2.1', published_at: '2026-12-26T12:00:00Z', body: '- Fixes a layout bug in Settings.' },
        ]);
      }) as typeof fetch,
    });
    assert.equal(seenUrl, UPSTREAM_RELEASES_API);
    assert.equal(res.status, 'update-available');
    assert.equal(res.latest?.version, '0.2.1');
    assert.equal(res.installMethod, 'homebrew');
  });

  test('reports up-to-date when current version matches or exceeds latest stable (ignoring newer prerelease)', async () => {
    const equal = await checkForUpdates({
      currentVersion: '0.2.0',
      installMethod: 'dmg',
      fetchImpl: (async () =>
        mockResponse([
          { tag_name: 'v0.3.0-alpha.1', prerelease: true, draft: false, html_url: 'https://github.com/Trellisatelier/trellis/releases/tag/v0.3.0-alpha.1' },
          { tag_name: 'v0.2.0', name: 'Trellis 0.2.0', prerelease: false, draft: false, html_url: 'https://github.com/Trellisatelier/trellis/releases/tag/v0.2.0', published_at: '2026-12-24T22:00:00Z' },
        ])) as typeof fetch,
    });
    assert.equal(equal.status, 'up-to-date');
    assert.equal(equal.latest?.version, '0.2.0');
    assert.match(equal.message, /up to date/);

    const ahead = await checkForUpdates({
      currentVersion: '0.3.0',
      installMethod: 'source',
      fetchImpl: (async () =>
        mockResponse([
          { tag_name: 'v0.2.0', name: 'Trellis 0.2.0', prerelease: false, draft: false, html_url: 'https://github.com/Trellisatelier/trellis/releases/tag/v0.2.0', published_at: '2026-12-24T22:00:00Z' },
        ])) as typeof fetch,
    });
    assert.equal(ahead.status, 'up-to-date');
    assert.match(ahead.message, /newer than the latest published release \(0\.2\.0\)/);
  });

  test('reports offline on network failure or timeout', async () => {
    const netErr = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
    const offline = await checkForUpdates({
      currentVersion: '0.2.0',
      installMethod: 'dmg',
      fetchImpl: (async () => { throw netErr; }) as typeof fetch,
    });
    assert.equal(offline.status, 'offline');
    assert.match(offline.message, /Could not reach GitHub/i);

    const timeoutErr = Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
    const timedOut = await checkForUpdates({
      currentVersion: '0.2.0',
      installMethod: 'dmg',
      fetchImpl: (async () => { throw timeoutErr; }) as typeof fetch,
    });
    assert.equal(timedOut.status, 'offline');
    assert.match(timedOut.message, /timed out/i);
  });

  test('reports clear error states on rate limit, HTTP 500, malformed JSON, and empty release list', async () => {
    const limited = await checkForUpdates({
      currentVersion: '0.2.0',
      installMethod: 'dmg',
      fetchImpl: (async () => mockResponse({ message: 'API rate limit exceeded' }, 403)) as typeof fetch,
    });
    assert.equal(limited.status, 'error');
    assert.match(limited.message, /limited/i);

    const serverErr = await checkForUpdates({
      currentVersion: '0.2.0',
      installMethod: 'dmg',
      fetchImpl: (async () => mockResponse('Internal Server Error', 500)) as typeof fetch,
    });
    assert.equal(serverErr.status, 'error');
    assert.match(serverErr.message, /500/);

    const badJson = await checkForUpdates({
      currentVersion: '0.2.0',
      installMethod: 'dmg',
      fetchImpl: (async () => mockResponse('{not-json', 200)) as typeof fetch,
    });
    assert.equal(badJson.status, 'error');
    assert.match(badJson.message, /unreadable/i);

    const empty = await checkForUpdates({
      currentVersion: '0.2.0',
      installMethod: 'dmg',
      fetchImpl: (async () => mockResponse([])) as typeof fetch,
    });
    assert.equal(empty.status, 'error');
    assert.match(empty.message, /No stable Trellis release/i);
  });
});

describe('Updates UI, Settings integration, accessibility, and safety guardrails', () => {
  test('UpdatesPanel exposes all states, accessible regions, honest Gatekeeper notice, and zero auto-install or quarantine bypasses', () => {
    const updatesSrc = readFileSync(new URL('../src/ui/Updates.tsx', import.meta.url), 'utf8');
    const settingsSrc = readFileSync(new URL('../src/ui/Settings.tsx', import.meta.url), 'utf8');
    const apiSrc = readFileSync(new URL('../src/main/api.ts', import.meta.url), 'utf8');
    const preloadSrc = readFileSync(new URL('../src/main/preload.ts', import.meta.url), 'utf8');
    const cssSrc = readFileSync(new URL('../src/ui/screens.css', import.meta.url), 'utf8');

    // Settings navigation & search wiring
    assert.match(settingsSrc, /updates: 'Updates'/);
    assert.match(settingsSrc, /<UpdatesPanel highlightedId=\{highlightedId\} \/>/);
    assert.match(updatesSrc, /data-setting-id="updates-app"/);

    // Preload & main IPC validation
    assert.match(preloadSrc, /'updateInfo', 'checkUpdates', 'openUpdatePage'/);
    assert.match(apiSrc, /if \(!isTrustedReleaseUrl\(url\)\) throw new Plain/);

    // UI states & accessibility
    assert.match(updatesSrc, /Check for updates/);
    assert.match(updatesSrc, /result\.status === 'up-to-date'/);
    assert.match(updatesSrc, /result\.status === 'update-available'/);
    assert.match(updatesSrc, /result\.status === 'offline' \|\| result\.status === 'error'/);
    assert.match(updatesSrc, /role="status" aria-live="polite"/);
    assert.match(updatesSrc, /role="alert"/);

    // Honest manual-update & Gatekeeper notice, no Gatekeeper/quarantine bypasses, no blind git pull, Homebrew tap lag & heuristic ambiguity disclosed
    assert.match(updatesSrc, /Manual update required \(no automatic installer\)/);
    assert.match(updatesSrc, /Gatekeeper may block first launch/);
    assert.match(updatesSrc, /build from a clean checkout/);
    assert.match(updatesSrc, /Homebrew tap may lag behind GitHub Releases/);
    assert.match(updatesSrc, /Installed as a Mac app \(Homebrew Caskroom detected\)/);
    assert.match(updatesSrc, /If you installed this copy via Homebrew/);
    assert.match(updatesSrc, /If you installed or replaced Trellis manually/);
    assert.doesNotMatch(updatesSrc, /git pull/);
    assert.doesNotMatch(updatesSrc, /xattr|--no-quarantine|spctl --master-disable/i);
    assert.doesNotMatch(apiSrc, /autoUpdater|xattr|--no-quarantine/i);

    // Responsive styling present
    assert.match(cssSrc, /\.upd-cmd \{[^}]*flex-wrap: wrap;/);
    assert.match(cssSrc, /\.upd-meta \{[^}]*flex-wrap: wrap;/);
  });
});
