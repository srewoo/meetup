import { contextBridge, ipcRenderer } from 'electron';
import type { HistoryDay } from '../shared/history';
import type { MeetUpApi, PromptResolution, Snapshot } from '../shared/types';

// Narrow, typed bridge. Channel names are duplicated from main/ipc.ts on
// purpose: a sandboxed preload must not pull in main-process modules.

const api: MeetUpApi = {
  onSnapshot: (cb) => {
    ipcRenderer.on('meetup:snapshot', (_e, snap: Snapshot) => cb(snap));
  },
  resolvePrompt: (sessionId: string, promptId: string, resolution: PromptResolution) =>
    ipcRenderer.send('meetup:resolve', sessionId, promptId, resolution),
  dismissSession: (sessionId: string) => ipcRenderer.send('meetup:dismiss', sessionId),
  jumpToSession: (sessionId: string) => ipcRenderer.send('meetup:jump', sessionId),
  openPr: (sessionId: string) => ipcRenderer.send('meetup:open-pr', sessionId),
  setContentHeight: (height: number) => ipcRenderer.send('meetup:height', height),
  hideWindow: () => ipcRenderer.send('meetup:hide'),
  connectHooks: (force?: boolean) => ipcRenderer.send('meetup:connect', force === true),
  platform: process.platform,
  clearContractWarning: () => ipcRenderer.send('meetup:clear-contract'),
  quitApp: () => ipcRenderer.send('meetup:quit'),
  setTheme: (theme) => ipcRenderer.send('meetup:theme', theme),
  setPinned: (sessionId, pinned) => ipcRenderer.send('meetup:pin', sessionId, pinned),
  copyAllowRule: (sessionId, rule) => ipcRenderer.send('meetup:copy-rule', sessionId, rule),
  getHistory: () => ipcRenderer.invoke('meetup:history') as Promise<readonly HistoryDay[]>,
};

contextBridge.exposeInMainWorld('meetup', api);
