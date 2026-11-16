import { app, ipcMain, type BrowserWindow } from 'electron';
import { z } from 'zod';
import { jumpTo } from './focus';
import type { PromptBroker } from './promptBroker';
import type { SessionStore } from './sessionStore';
import { fitHeight } from './window';

// Renderer → main channels. Every argument is validated: the renderer is
// treated as untrusted even though it is our own code.

export const CHANNELS = {
  snapshot: 'meetup:snapshot',
  resolve: 'meetup:resolve',
  dismiss: 'meetup:dismiss',
  jump: 'meetup:jump',
  height: 'meetup:height',
  hide: 'meetup:hide',
  connect: 'meetup:connect',
  clearContract: 'meetup:clear-contract',
  quit: 'meetup:quit',
} as const;

const sessionId = z.string().min(1).max(200);
const resolutionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('allow') }).strict(),
  z.object({ kind: z.literal('deny'), message: z.string().max(2000).optional() }).strict(),
  z.object({ kind: z.literal('handoff') }).strict(),
  z.object({ kind: z.literal('answer'), answers: z.record(z.string().max(2000), z.string().min(1).max(4000)) }).strict(),
  z.object({ kind: z.literal('reply'), text: z.string().trim().min(1).max(8000) }).strict(),
]);
const resolveArgs = z.tuple([sessionId, z.string().uuid(), resolutionSchema]);

export interface IpcHandlers {
  readonly connect: (force: boolean) => void;
  readonly clearContract: () => void;
}

export function registerIpc(win: BrowserWindow, store: SessionStore, broker: PromptBroker, on: IpcHandlers): void {
  const fromWidget = (e: Electron.IpcMainEvent): boolean => e.sender === win.webContents;

  ipcMain.on(CHANNELS.resolve, (e, ...args: unknown[]) => {
    const parsed = resolveArgs.safeParse(args);
    if (fromWidget(e) && parsed.success) broker.resolve(...parsed.data);
  });
  ipcMain.on(CHANNELS.dismiss, (e, id: unknown) => {
    const parsed = sessionId.safeParse(id);
    if (fromWidget(e) && parsed.success) store.dismiss(parsed.data);
  });
  ipcMain.on(CHANNELS.jump, (e, id: unknown) => {
    const parsed = sessionId.safeParse(id);
    const loc = parsed.success ? store.location(parsed.data) : null;
    if (fromWidget(e) && loc) jumpTo(loc.host, loc.cwd);
  });
  ipcMain.on(CHANNELS.height, (e, h: unknown) => {
    const parsed = z.number().finite().safeParse(h);
    if (fromWidget(e) && parsed.success) fitHeight(win, parsed.data);
  });
  ipcMain.on(CHANNELS.hide, (e) => {
    if (fromWidget(e)) win.hide();
  });
  ipcMain.on(CHANNELS.connect, (e, force: unknown) => {
    if (fromWidget(e)) on.connect(force === true);
  });
  ipcMain.on(CHANNELS.clearContract, (e) => {
    if (fromWidget(e)) on.clearContract();
  });
  // The widget already asked the user to confirm. before-quit (main.ts) hands
  // held prompts back to VS Code and closes the server cleanly.
  ipcMain.on(CHANNELS.quit, (e) => {
    if (fromWidget(e)) app.quit();
  });
}
