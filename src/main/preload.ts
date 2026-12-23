import { contextBridge, ipcRenderer } from 'electron';
import type { Api, Card, DevicesView, ProjectView, Ready, Signing, Talk } from '../shared/types.ts';

const names = ['start', 'agents', 'connect', 'disconnect', 'connectService', 'offered', 'chooseModels', 'keyPage', 'devices', 'addDevice', 'stopLink', 'removeDevice', 'tailscale', 'signPage', 'signCode', 'signCancel', 'pickFolder', 'pickFiles', 'create', 'openProject', 'all', 'overall', 'ask', 'quiet', 'settle', 'bringIn', 'renew', 'keepLinked', 'go', 'stop', 'approve', 'visit', 'paper', 'discard', 'revise', 'untell', 'give', 'enough', 'tried', 'kit', 'sendJob', 'lookJob', 'stopJob', 'correct', 'recheck', 'unlock', 'addFiles', 'change', 'returnStep', 'copies', 'group', 'say', 'hush', 'decide', 'amend', 'coordinator', 'pilot', 'useMine', 'putBack', 'restore', 'read', 'pages', 'files', 'evidence', 'skills', 'pinned', 'addSkill', 'lookSkills', 'keepSkill', 'renewSkill', 'dropSkill', 'spareSkills', 'skillPage', 'advise', 'allowance', 'usual', 'setUsual', 'language', 'folders', 'setHome', 'openAt', 'showProject', 'leaving', 'forget', 'size', 'look', 'show', 'draft', 'microphone', 'microphoneSettings', 'voice', 'hear'] as const satisfies (keyof Api)[];
const ask = Object.fromEntries(names.map((n) => [n, async (...args: unknown[]) => { const r = await ipcRenderer.invoke(n, ...args); if (r.error) throw new Error(r.error); return r.value; }]));
const hear = <T>(channel: string) => (fn: (value: T) => void) => { const h = (_e: unknown, v: T) => fn(v); ipcRenderer.on(channel, h); return () => { ipcRenderer.off(channel, h); }; };

const bridge = { ...(ask as unknown as Api), onReady: hear<Ready>('ready'), onChange: hear<ProjectView>('changed'), onAll: hear<Card[]>('all'), onTalk: hear<Talk>('talk'), onSigning: hear<Signing | null>('signing'), onDevices: hear<DevicesView>('devices') };
export type Bridge = typeof bridge;
contextBridge.exposeInMainWorld('trellis', bridge);
