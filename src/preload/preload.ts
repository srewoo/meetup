import { contextBridge, ipcRenderer } from 'electron';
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
  setContentHeight: (height: number) => ipcRenderer.send('meetup:height', height),
  hideWindow: () => ipcRenderer.send('meetup:hide'),
  connectHooks: (force?: boolean) => ipcRenderer.send('meetup:connect', force === true),
  platform: process.platform,
  clearContractWarning: () => ipcRenderer.send('meetup:clear-contract'),
  quitApp: () => ipcRenderer.send('meetup:quit'),
};

contextBridge.exposeInMainWorld('meetup', api);
