import { app, clipboard, ipcMain, shell, type BrowserWindow } from 'electron';
import { z } from 'zod';
import type { HistoryDay } from '../shared/history';
import { prUrlSchema } from '../shared/sessionStats';
import { THEMES, type Theme } from '../shared/theme';
import { jumpTo } from './focus';
import { log } from './logger';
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
  openPr: 'meetup:open-pr',
  height: 'meetup:height',
  hide: 'meetup:hide',
  connect: 'meetup:connect',
  clearContract: 'meetup:clear-contract',
  quit: 'meetup:quit',
  theme: 'meetup:theme',
  pin: 'meetup:pin',
  copyRule: 'meetup:copy-rule',
  history: 'meetup:history',
} as const;

const sessionId = z.string().min(1).max(200);
const resolutionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('allow'), always: z.boolean().optional() }).strict(),
  z.object({ kind: z.literal('deny'), message: z.string().max(2000).optional() }).strict(),
  z.object({ kind: z.literal('handoff') }).strict(),
  z.object({ kind: z.literal('answer'), answers: z.record(z.string().max(2000), z.string().min(1).max(4000)) }).strict(),
  z.object({ kind: z.literal('reply'), text: z.string().trim().min(1).max(8000) }).strict(),
]);
const resolveArgs = z.tuple([sessionId, z.uuid(), resolutionSchema]);
const pinArgs = z.tuple([sessionId, z.boolean()]);
const copyRuleArgs = z.tuple([sessionId, z.string().min(1).max(400)]);

export interface IpcHandlers {
  readonly connect: (force: boolean) => void;
  readonly clearContract: () => void;
  readonly setTheme: (theme: Theme) => void;
  readonly history: () => readonly HistoryDay[];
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
  // The renderer only names the session; the URL comes from main's own state
  // and is re-checked as https before the OS opens it.
  ipcMain.on(CHANNELS.openPr, (e, id: unknown) => {
    const parsed = sessionId.safeParse(id);
    const url = prUrlSchema.safeParse(parsed.success ? store.prUrl(parsed.data) : null);
    if (fromWidget(e) && url.success) void shell.openExternal(url.data).catch(() => undefined);
  });
  ipcMain.on(CHANNELS.pin, (e, ...args: unknown[]) => {
    const parsed = pinArgs.safeParse(args);
    if (fromWidget(e) && parsed.success) store.setPinned(...parsed.data);
  });
  // Like openPr: the text must be a rule main itself suggested for that session,
  // so the renderer can't use this to put arbitrary text on the clipboard.
  ipcMain.on(CHANNELS.copyRule, (e, ...args: unknown[]) => {
    const parsed = copyRuleArgs.safeParse(args);
    if (fromWidget(e) && parsed.success && store.hasDenialRule(...parsed.data)) {
      // Async since Electron 45; a failed copy is logged, never an unhandled rejection.
      void clipboard.writeText(parsed.data[1]).catch((err: unknown) => log.warn('copy to clipboard failed', { error: String(err) }));
    }
  });
  // Asked for only when the History screen opens, so it never rides along on snapshots.
  ipcMain.handle(CHANNELS.history, (e) => (e.sender === win.webContents ? on.history() : []));
  ipcMain.on(CHANNELS.height, (e, h: unknown) => {
    const parsed = z.number().safeParse(h);
    if (fromWidget(e) && parsed.success) fitHeight(win, parsed.data);
  });
  ipcMain.on(CHANNELS.hide, (e) => {
    if (fromWidget(e)) win.hide();
  });
  ipcMain.on(CHANNELS.connect, (e, force: unknown) => {
    if (fromWidget(e)) on.connect(force === true);
  });
  ipcMain.on(CHANNELS.theme, (e, theme: unknown) => {
    const parsed = z.enum(THEMES).safeParse(theme);
    if (fromWidget(e) && parsed.success) on.setTheme(parsed.data);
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
