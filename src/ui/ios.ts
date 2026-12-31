import { compareSemver, parseStableSemver } from '../shared/updates.ts';

// The released 0.2.8 and 0.3.0 hosts support round notes but predate the
// capability flag. Respect an explicit false from a host that supplies it.
export async function supportsRounds(flag: boolean | undefined, info: () => Promise<{ currentVersion: string }>) {
  if (flag !== undefined) return flag;
  const version = await info().then((v) => parseStableSemver(v.currentVersion), () => null);
  return !!version && compareSemver(version, [0, 2, 8]) >= 0;
}

// The installed app bundles this same renderer. Native code owns its paired connection.
type Handler = { postMessage(message: Record<string, string>): Promise<string> };
type Host = Window & { webkit?: { messageHandlers?: { trellisIOS?: Handler } } };
const handler = typeof window !== 'undefined' && window.location?.protocol === 'trellis-ui:'
  ? (window as Host).webkit?.messageHandlers?.trellisIOS : undefined;

export const ios = handler && {
  call: (method: string, args: string) => handler.postMessage({ action: 'call', method, args }),
  listen(receive: (channel: string, data: string) => void) {
    window.addEventListener('trellis-event', (event) => {
      const { channel, data } = (event as CustomEvent).detail;
      receive(channel, data);
    });
  },
  async pick(many: boolean): Promise<string[]> {
    return JSON.parse(await handler.postMessage({ action: 'pick', many: String(many) }));
  },
  dictate: (token: string) => handler.postMessage({ action: 'dictate', token }),
  cancelDictation: (token: string) => handler.postMessage({ action: 'cancelDictation', token }),
  opened: () => handler.postMessage({ action: 'opened' }),
  appearance: (scheme: 'light' | 'dark' | 'auto') => handler.postMessage({ action: 'appearance', scheme }),
  connection: () => handler.postMessage({ action: 'connection' }),
  companionVersion: () => handler.postMessage({ action: 'companionVersion' }),
  openAppStore: () => handler.postMessage({ action: 'openAppStore' }),
  visit: (url: string) => handler.postMessage({ action: 'visit', url }),
  share: (name: string, text: string) => handler.postMessage({ action: 'share', name, text }),
  async preview(file: Blob, picture: boolean) {
    const reader = new FileReader();
    const data = await new Promise<string>((ok, fail) => {
      reader.onload = () => ok(String(reader.result).split(',')[1]!);
      reader.onerror = () => fail(reader.error);
      reader.readAsDataURL(file);
    });
    await handler.postMessage({ action: 'preview', data, picture: String(picture) });
  },
};
