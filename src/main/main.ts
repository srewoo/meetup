import { app, globalShortcut, type BrowserWindow, type Tray } from 'electron';
import type { Server } from 'node:http';
import { join } from 'node:path';
import { CONFIG_DIR, HOLD_SECONDS, PORT, REPLY_HOLD_SECONDS } from '../shared/config';
import { loadPrefs, savePrefs } from './prefs';
import type { ContractFailure, HooksState, Snapshot } from '../shared/types';
import { ContractWatch } from './contractWatch';
import { createFileSink } from './logFile';
import { ensureInApplications } from './appLocation';
import { connectHooks, disconnectHooks, hookStatus } from './hooksSetup';
import { CHANNELS, registerIpc } from './ipc';
import { addLogSink, log } from './logger';
import { PromptBroker } from './promptBroker';
import { startServer } from './server';
import { SessionStore } from './sessionStore';
import { ensureToken } from './token';
import { createTray } from './tray';
import { createWidgetWindow } from './window';

// Wires store + broker + local server + widget window + tray, owns lifecycle.

const TOGGLE_SHORTCUT = 'Control+Alt+M';
const PRUNE_EVERY_MS = 30_000;
/**
 * At most ~4 widget updates per second. Busy agents emit many events per
 * second and every update rebuilds the widget; 250 ms still reads as live.
 * (Measured: 50 ms → 17% of a core with 5 busy agents.)
 */
const PUSH_THROTTLE_MS = 250;

let tray: Tray | null = null; // keep a reference so it is not garbage collected

function toggle(win: BrowserWindow): void {
  if (win.isVisible()) win.hide();
  else win.showInactive();
}

function contractKindOf(resolution: string): ContractFailure['kind'] | null {
  if (resolution === 'allow' || resolution === 'deny') return 'permission';
  if (resolution === 'answer' || resolution === 'reply') return resolution;
  return null;
}

async function boot(): Promise<void> {
  if (ensureInApplications()) return; // relaunching from /Applications
  app.dock?.hide(); // a utility widget, not a Dock app
  addLogSink(createFileSink(join(CONFIG_DIR, 'logs')));
  log.info('starting', { version: app.getVersion(), packaged: app.isPackaged });

  const token = ensureToken();
  const store = new SessionStore();
  let prefs = loadPrefs();
  let contract: readonly ContractFailure[] = [];
  const watch = new ContractWatch((sessionId, kind) => {
    log.warn('hook decision ignored by Claude Code', { kind, sessionId });
    contract = [...contract.filter((f) => f.kind !== kind), { kind, at: Date.now() }];
    store.markIgnored(sessionId, kind);
  });
  store.onEvent((p) => watch.onEvent(p));
  const broker = new PromptBroker(store, {
    holdMs: HOLD_SECONDS * 1000,
    replyHoldMs: REPLY_HOLD_SECONDS * 1000,
    replyEnabled: () => prefs.replyBox,
    onDecision: (sessionId, reply) => {
      const kind = contractKindOf(reply.resolution);
      if (kind) watch.expect(sessionId, kind);
    },
  });
  const win = createWidgetWindow();
  let server: Server | null = null;
  let hooks: HooksState = hookStatus();

  try {
    server = await startServer({ store, broker, token, port: PORT });
  } catch (err) {
    log.error('server failed to start', { port: PORT, error: String(err) });
  }

  let pushTimer: NodeJS.Timeout | null = null;
  const push = (): void => {
    if (pushTimer) return;
    pushTimer = setTimeout(() => {
      pushTimer = null;
      if (win.isDestroyed()) return;
      const snap: Snapshot = { sessions: store.views(), serverOk: server !== null, hooks, contract };
      win.webContents.send(CHANNELS.snapshot, snap);
    }, PUSH_THROTTLE_MS);
  };
  const refreshHooks = (next: HooksState = hookStatus()): void => {
    hooks = next;
    push();
  };
  const connect = (): void => {
    refreshHooks(connectHooks());
    if (app.isPackaged && hooks === 'connected') app.setLoginItemSettings({ openAtLogin: true });
  };

  store.onChange(push);
  win.webContents.on('did-finish-load', push);
  registerIpc(win, store, broker, {
    connect,
    clearContract: () => {
      contract = [];
      push();
    },
  });

  tray = createTray({
    win,
    shortcut: TOGGLE_SHORTCUT,
    serverOk: () => server !== null,
    hookStatus: () => {
      refreshHooks();
      return hooks;
    },
    connect,
    disconnect: () => refreshHooks(disconnectHooks()),
    replyBox: () => prefs.replyBox,
    setReplyBox: (on: boolean) => {
      prefs = { ...prefs, replyBox: on };
      savePrefs(prefs);
    },
    toggle: () => toggle(win),
  });
  globalShortcut.register(TOGGLE_SHORTCUT, () => toggle(win));

  const pruner = setInterval(() => store.prune(), PRUNE_EVERY_MS);

  app.on('before-quit', () => {
    log.info('quitting');
    clearInterval(pruner);
    watch.dispose();
    broker.releaseAll(); // hand every held prompt back to VS Code
    server?.close();
    globalShortcut.unregisterAll();
    tray?.destroy();
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('window-all-closed', () => app.quit());
  app
    .whenReady()
    .then(boot)
    .catch((err: unknown) => {
      log.error('boot failed', { error: String(err) });
      app.exit(1);
    });
}
