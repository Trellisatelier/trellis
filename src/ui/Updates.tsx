// Settings, Updates: user-initiated check for newer stable Trellis releases from GitHub.
// Never downloads or installs automatically, and never bypasses macOS Gatekeeper or quarantine.
import { useEffect, useState } from 'react';
import { spoken } from '../shared/words.ts';
import type { InstallMethod, UpdateCheckResult, UpdateInfo } from '../shared/types.ts';
import { HOMEBREW_INSTALL_CMD, HOMEBREW_UPGRADE_CMD, UPSTREAM_RELEASES_URL } from '../shared/updates.ts';
import { app, away, plain } from './bridge.ts';

const L = (s: TemplateStringsArray) => s[0]!;

function formatDate(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(spoken(), { year: 'numeric', month: 'short', day: 'numeric' });
}

function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function methodLabel(method: InstallMethod): string {
  if (method === 'homebrew') return 'Installed via Homebrew';
  if (method === 'homebrew-likely') return 'Installed as a Mac app (Homebrew Caskroom detected)';
  if (method === 'source') return 'Built from source';
  return 'Installed as a Mac app';
}

export function UpdatesPanel({ highlightedId }: { highlightedId?: string | null }) {
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<UpdateCheckResult | null>(null);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState('');

  useEffect(() => {
    let live = true;
    void app.updateInfo().then((x) => { if (live) setInfo(x); }, (e) => { if (live) setErr(plain(e)); });
    return () => { live = false; };
  }, []);

  const check = async () => {
    setChecking(true);
    setErr('');
    setCopied('');
    try {
      const res = await app.checkUpdates();
      setResult(res);
    } catch (e) {
      setErr(plain(e));
    } finally {
      setChecking(false);
    }
  };

  const openPage = (url: string) => {
    setErr('');
    void app.openUpdatePage(url).catch((e) => setErr(plain(e)));
  };

  const copyCmd = (cmd: string) => {
    setErr('');
    void navigator.clipboard.writeText(cmd).then(
      () => setCopied(cmd),
      () => setErr('Could not copy the command. Select it instead.'),
    );
  };

  const method = result?.installMethod ?? info?.installMethod ?? 'dmg';
  const currentVersion = result?.currentVersion ?? info?.currentVersion ?? '';
  const releasesUrl = result?.releasesUrl ?? info?.releasesUrl ?? UPSTREAM_RELEASES_URL;
  const homebrewCmd = method === 'homebrew' || method === 'homebrew-likely' ? HOMEBREW_UPGRADE_CMD : HOMEBREW_INSTALL_CMD;

  return (
    <>
      <div className="sh skills-sh">
        <div>
          <h1>Updates</h1>
          <p className="g">Check for newer stable releases of Trellis on {L`github.com/Trellisatelier/trellis`}. Nothing is downloaded or installed automatically.</p>
        </div>
        {!away && (
          <div className="row">
            <button type="button" className="b k" disabled={checking} onClick={() => void check()}>
              {checking ? 'Checking…' : 'Check for updates'}
            </button>
          </div>
        )}
      </div>

      {err && <p className="err" role="alert">{err}</p>}

      <section className={`set-card upd-card${highlightedId === 'updates-app' ? ' setting-hit' : ''}`} data-setting-id="updates-app">
        <div className="upd-meta">
          <div>
            <h2>{currentVersion ? `Trellis ${currentVersion}` : 'Current Trellis version'}</h2>
            <p className="g">{info ? methodLabel(method) : 'Reading version information…'}</p>
          </div>
          {!away && (
            <button type="button" className="b sm" onClick={() => openPage(releasesUrl)}>Open Releases</button>
          )}
        </div>
        {away ? (
          <p className="g">Checking for Trellis updates is only available on the computer where Trellis runs.</p>
        ) : (
          <p className="g">Trellis checks only when you click Check for updates. Your existing projects and preferences stay untouched.</p>
        )}
      </section>

      {checking && (
        <section className="set-card upd-state" role="status" aria-live="polite">
          <p><b>Checking for updates…</b></p>
          <p className="g">Asking {L`github.com/Trellisatelier/trellis`} for the latest stable release.</p>
        </section>
      )}

      {!checking && result && result.status === 'up-to-date' && (
        <section className="set-card upd-state" role="status" aria-live="polite">
          <p><b>{result.message}</b></p>
          <p className="g">
            Latest stable release: {result.latest?.name ?? `Trellis ${result.currentVersion}`}
            {result.latest?.publishedAt ? ` (${formatDate(result.latest.publishedAt)})` : ''}.
          </p>
          {result.latest && (
            <div className="row">
              <button type="button" className="b sm" onClick={() => openPage(result.latest!.url)}>View release notes</button>
            </div>
          )}
        </section>
      )}

      {!checking && result && result.status === 'update-available' && result.latest && (
        <section className="set-card upd-state upd-avail" role="status" aria-live="polite">
          <div className="upd-meta">
            <div>
              <h2>Trellis {result.latest.version} is available</h2>
              <p className="g">
                Installed: {result.currentVersion} · Latest stable: {result.latest.version}
                {result.latest.publishedAt ? ` · Released ${formatDate(result.latest.publishedAt)}` : ''}
              </p>
            </div>
            <span className="st-badge ask">Update available</span>
          </div>

          {result.latest.highlights.length > 0 && (
            <div className="upd-notes">
              <h3>What’s in {result.latest.name}</h3>
              <ul>
                {result.latest.highlights.map((item, i) => <li key={i}>{item}</li>)}
              </ul>
            </div>
          )}

          <div className="upd-how">
            <h3>How to update</h3>
            {method === 'homebrew' || method === 'homebrew-likely' ? (
              <>
                <p className="g">
                  {method === 'homebrew'
                    ? 'This copy of Trellis was installed via Homebrew. Quit Trellis, then run:'
                    : 'A Homebrew Caskroom entry was found on this Mac. If you installed this copy via Homebrew, quit Trellis and run:'}
                </p>
                <div className="upd-cmd">
                  <code>{L`brew upgrade --cask trellisatelier/trellis/trellis`}</code>
                  <button type="button" className="b sm" onClick={() => copyCmd(HOMEBREW_UPGRADE_CMD)}>
                    {copied === HOMEBREW_UPGRADE_CMD ? 'Copied' : 'Copy command'}
                  </button>
                </div>
                <p className="g">The Homebrew tap may lag behind GitHub Releases; brew upgrade installs {result.latest.version} only once the tap has been updated.</p>
                {method === 'homebrew-likely' && (
                  <p className="g">If you installed or replaced Trellis manually, open the release page to download {result.latest.dmgAsset ? `${result.latest.dmgAsset.name} (${formatSize(result.latest.dmgAsset.size)})` : 'the macOS installer'} or build from a clean checkout of tag {result.latest.tag}.</p>
                )}
                <div className="row">
                  <button type="button" className="b sm" onClick={() => openPage(result.latest!.url)}>Open release page</button>
                  <button type="button" className="b sm" onClick={() => openPage(result.homebrewTapUrl)}>Open Homebrew tap</button>
                </div>
              </>
            ) : method === 'source' ? (
              <>
                <p className="g">This copy of Trellis was built from source. Review the release on GitHub and build from a clean checkout of tag {result.latest.tag} rather than pulling over an existing working tree.</p>
                <div className="row">
                  <button type="button" className="b k sm" onClick={() => openPage(result.latest!.url)}>Open release page</button>
                  <button type="button" className="b sm" onClick={() => openPage(result.homebrewTapUrl)}>Open Homebrew tap</button>
                </div>
              </>
            ) : (
              <>
                <p className="g">
                  Open the release page on GitHub to review and download {result.latest.dmgAsset ? `${result.latest.dmgAsset.name} (${formatSize(result.latest.dmgAsset.size)})` : 'the macOS installer'}, or install via Homebrew once the tap has been updated:
                </p>
                <div className="upd-cmd">
                  <code>{homebrewCmd}</code>
                  <button type="button" className="b sm" onClick={() => copyCmd(homebrewCmd)}>
                    {copied === homebrewCmd ? 'Copied' : 'Copy command'}
                  </button>
                </div>
                <p className="g">The Homebrew tap may lag behind GitHub Releases; check the tap or release page if {result.latest.version} is not listed there yet.</p>
                <div className="row">
                  <button type="button" className="b k sm" onClick={() => openPage(result.latest!.url)}>Open release page</button>
                  <button type="button" className="b sm" onClick={() => openPage(result.homebrewTapUrl)}>Open Homebrew tap</button>
                </div>
              </>
            )}
          </div>

          <div className="why upd-caveat">
            <p><b>Manual update required (no automatic installer)</b></p>
            <p className="g">
              Trellis does not install updates in place because current macOS DMG releases are ad-hoc signed and not notarized by Apple. macOS Gatekeeper may block first launch of a downloaded DMG, and manual approval in System Settings may not be offered on every macOS version (some versions may report it as damaged). Building from source remains an alternative.
            </p>
          </div>
        </section>
      )}

      {!checking && result && (result.status === 'offline' || result.status === 'error') && (
        <section className="set-card upd-state" role="alert">
          <p><b>{result.status === 'offline' ? 'Unable to reach GitHub' : 'Update check failed'}</b></p>
          <p className="g">{result.message}</p>
          <div className="row">
            <button type="button" className="b sm" onClick={() => void check()}>Try again</button>
            <button type="button" className="b sm" onClick={() => openPage(releasesUrl)}>Open Releases on GitHub</button>
          </div>
        </section>
      )}
    </>
  );
}
