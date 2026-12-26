// TestFlight manages Companion builds. Only the desktop app can install a Mac release.
import { useEffect, useState } from 'react';
import { spoken } from '../shared/words.ts';
import type { InstallMethod, UpdateCheckResult, UpdateInfo, UpdateInstallState } from '../shared/types.ts';
import { HOMEBREW_UPGRADE_CMD, UPSTREAM_RELEASES_URL } from '../shared/updates.ts';
import { app, away, plain } from './bridge.ts';
import { ios } from './ios.ts';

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

type UpdatesProps = { highlightedId?: string | null };

export function UpdatesPanel(props: UpdatesProps) {
  return ios ? <CompanionUpdates {...props} device={ios} /> : <MacUpdates {...props} />;
}

function CompanionUpdates({ highlightedId, device }: UpdatesProps & { device: NonNullable<typeof ios> }) {
  const [version, setVersion] = useState<string | null>(null);
  const [mac, setMac] = useState('');
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    void device.companionVersion().then((value) => { if (live) setVersion(value); }, () => { if (live) setVersion(''); });
    void app.updateInfo().then((info) => { if (live) setMac(info.currentVersion); }, () => {});
    return () => { live = false; };
  }, [device]);

  const check = async () => {
    setOpening(true);
    setFailed(false);
    try { await device.openTestFlight(); }
    catch { setFailed(true); }
    finally { setOpening(false); }
  };

  return <>
    <div className="sh"><h1>Updates</h1></div>
    <section className={`set-card upd-card${highlightedId === 'updates-app' ? ' setting-hit' : ''}`} data-setting-id="updates-app">
      <div className="upd-meta">
        <div>
          <h2>Trellis Companion</h2>
          <p className="g">{version === null ? 'Reading version information…' : version ? `Installed on this device · ${version}` : 'Version unavailable'}</p>
        </div>
        <button type="button" className="b k" disabled={opening} onClick={check}>{opening ? 'Opening…' : 'Check in TestFlight'}</button>
      </div>
      {failed && <p className="err" role="alert">Couldn’t open TestFlight. Open it manually and select Trellis Companion.</p>}
      <p>In TestFlight, tap Update if a new build is available. Turn on Automatic Updates there to install future builds automatically.</p>
    </section>
    <section className="set-card upd-state">
      <h2>{mac ? `Trellis for Mac ${mac}` : 'Trellis for Mac'}</h2>
      <p className="g">To update the host, open Settings → Updates in Trellis on your Mac.</p>
    </section>
  </>;
}

function MacUpdates({ highlightedId }: UpdatesProps) {
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<UpdateCheckResult | null>(null);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState('');
  const [installState, setInstallState] = useState<UpdateInstallState>({ state: 'idle', percent: 0, message: '' });

  useEffect(() => {
    let live = true;
    void app.updateInfo().then((x) => { if (live) setInfo(x); }, (e) => { if (live) setErr(plain(e)); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (installState.state !== 'downloading' && installState.state !== 'installing') return;
    let live = true;
    const timer = setInterval(() => {
      void app.updateProgress().then((s) => { if (live) setInstallState(s); }).catch(() => {});
    }, 400);
    return () => { live = false; clearInterval(timer); };
  }, [installState.state]);

  const startInstall = async () => {
    setErr('');
    try {
      const s = await app.installUpdate();
      setInstallState(s);
    } catch (e) {
      setErr(plain(e));
    }
  };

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

  return (
    <>
      <div className="sh skills-sh">
        <div>
          <h1>Updates</h1>
          <p className="g">Check for newer stable releases of Trellis on {L`github.com/Trellisatelier/trellis`}.</p>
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
                  Click Update &amp; Restart to download the signed and Apple-notarized release and relaunch Trellis automatically.
                </p>
                {installState.state === 'error' && (
                  <p className="err" role="alert">{installState.message}</p>
                )}
                <div className="row">
                  <button
                    type="button"
                    className="b k sm"
                    disabled={installState.state === 'downloading' || installState.state === 'installing'}
                    onClick={() => void startInstall()}
                  >
                    {installState.state === 'downloading'
                      ? (installState.message || `Downloading update… ${installState.percent}%`)
                      : installState.state === 'installing'
                        ? 'Installing update and restarting…'
                        : 'Update & Restart'}
                  </button>
                  <button type="button" className="b sm" onClick={() => openPage(result.latest!.url)}>Open release page</button>
                </div>
              </>
            )}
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
