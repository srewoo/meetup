import { app, globalShortcut, nativeTheme, powerMonitor, type BrowserWindow, type Tray } from 'electron';
import type { Server } from 'node:http';
import { join } from 'node:path';
import { AWAY_AFTER_SECONDS, CONFIG_DIR, PORT, PORT_ATTEMPTS, REPLY_HOLD_SECONDS } from '../shared/config';
import { clearPort, portCandidates, writePort } from '../shared/portFile';
import { SETTINGS_FILE } from '../shared/settingsFile';
import { loadPrefs, savePrefs, WIDTHS, type Prefs, type Theme } from './prefs';
import type { ContractFailure, HooksState, Snapshot } from '../shared/types';
import { ContractWatch } from './contractWatch';
import { CostLedger } from './costLedger';
import { discoverSessions, TRANSCRIPTS_DIR } from './discovery';
import { FinishWatch, NeedsYouWatch } from './finishWatch';
import { watchSettings } from './hooksWatch';
import { notifyFinished, notifyHooksLost, notifyNeedsYou } from './notify';
import { setOpenAtLogin, SUPERVISE_FLAG } from './loginItem';
import { startSupervisor } from './supervise';
import { createFileSink } from './logFile';
import { ensureInApplications } from './appLocation';
import { connectHooks, disconnectHooks, hookStatus } from './hooksSetup';
import { CHANNELS, registerIpc } from './ipc';
import { addLogSink, log } from './logger';
import { PromptBroker } from './promptBroker';
import { PushScheduler } from './pushScheduler';
import { boundPort, startServer } from './server';
import { SessionStore } from './sessionStore';
import { UsageStore } from './usageStore';
import { USAGE_FILE } from './usageFile';
import { ensureToken } from './token';
import { watchTranscripts } from './transcriptWatch';
import { createTray } from './tray';
import { materialSupported, surfaceFor } from './material';
import { createWidgetWindow, resetPosition, setWidth } from './window';

// Wires store + broker + local server + widget window + tray, owns lifecycle.

const TOGGLE_SHORTCUT = 'Control+Alt+M';
const PRUNE_EVERY_MS = 30_000;
/**
 * Safety nets behind the transcript file watcher (which reports a change
 * within a second): a full catch-up of live sessions, and a scan for sessions
 * meetUp has no hooks from. Only matter if the OS drops watch events.
 */
const RECONCILE_EVERY_MS = 5 * 60_000;
const DISCOVER_EVERY_MS = 5 * 60_000;
/**
 * At most ~4 widget updates per second. Busy agents emit many events per
 * second and every update rebuilds the widget; 250 ms still reads as live.
 * (Measured: 50 ms → 17% of a core with 5 busy agents.)
 */
const PUSH_THROTTLE_MS = 250;
/** While the widget is hidden a snapshot only drives sounds and notifications. */
const HIDDEN_PUSH_MS = 1_000;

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

/** Someone can actually see the widget: it is showing and the user is at the computer. */
function isWatching(win: BrowserWindow): boolean {
  return !win.isDestroyed() && win.isVisible() && powerMonitor.getSystemIdleTime() < AWAY_AFTER_SECONDS;
}

async function boot(): Promise<void> {
  if (process.platform === 'darwin' && ensureInApplications()) return; // relaunching from /Applications
  app.dock?.hide(); // a utility widget, not a Dock app
  addLogSink(createFileSink(join(CONFIG_DIR, 'logs')));
  log.info('starting', { version: app.getVersion(), packaged: app.isPackaged });

  const token = ensureToken();
  const store = new SessionStore();
  const usage = new UsageStore(Date.now, USAGE_FILE);
  const costs = new CostLedger();
  let prefs = loadPrefs();
  nativeTheme.themeSource = prefs.theme;
  const updatePrefs = (patch: Partial<Prefs>): void => {
    prefs = { ...prefs, ...patch };
    savePrefs(prefs);
  };
  let contract: readonly ContractFailure[] = [];
  const watch = new ContractWatch((sessionId, kind) => {
    log.warn('hook decision ignored by Claude Code', { kind, sessionId });
    contract = [...contract.filter((f) => f.kind !== kind), { kind, at: Date.now() }];
    store.markIgnored(sessionId, kind);
  });
  store.onEvent((p) => watch.onEvent(p));
  // History: one finished turn per main-thread Stop.
  store.onEvent((p) => {
    if (p.hook_event_name === 'Stop' && !p.agent_id) costs.recordTurn(store.repoOf(p.session_id));
  });
  // Read once: the window kind can't change after creation (tray says "next launch").
  const canFrost = materialSupported();
  const nativeWindow = canFrost && prefs.translucent;
  const win = createWidgetWindow({
    width: WIDTHS[prefs.width],
    native: nativeWindow,
    position: prefs.position,
    onMoved: (position) => updatePrefs({ position }),
  });
  const broker = new PromptBroker(store, {
    holdMs: () => prefs.holdSeconds * 1000,
    isWatching: () => isWatching(win),
    replyHoldMs: REPLY_HOLD_SECONDS * 1000,
    replyEnabled: () => prefs.replyBox,
    onDecision: (sessionId, reply) => {
      const kind = contractKindOf(reply.resolution);
      if (kind) watch.expect(sessionId, kind);
    },
  });
  let server: Server | null = null;
  let hooks: HooksState = hookStatus();
  // Declared before the server starts: the first status-line report can arrive at once.
  let push = (): void => undefined;
  const onCost = (sessionId: string, usd: number, durationMs: number | undefined): void => {
    if (costs.apply(sessionId, usd, { durationMs, repo: store.repoOf(sessionId) })) push();
  };

  try {
    server = await startServer({ store, broker, usage, onCost, token, ports: portCandidates() });
    writePort(boundPort(server)); // hook.js reads this to find us
  } catch (err) {
    log.error('server failed to start', { firstPort: PORT, attempts: PORT_ATTEMPTS, error: String(err) });
  }

  const portRange = `${PORT}–${PORT + PORT_ATTEMPTS - 1}`;
  const finishes = new FinishWatch();
  const needsYou = new NeedsYouWatch();
  // One pass per push: the views are built once and feed the notifications too.
  const pusher = new PushScheduler(
    () => {
      if (win.isDestroyed()) return;
      const sessions = store.views();
      for (const v of finishes.check(sessions)) notifyFinished(win, store, v);
      const hits = needsYou.check(sessions);
      if (prefs.notifyNeedsYou && hits.length > 0 && !isWatching(win)) notifyNeedsYou(win, hits);
      const snap: Snapshot = { sessions, serverOk: server !== null, portRange, hooks, contract, usage: usage.view(), theme: prefs.theme, costToday: costs.today(), surface: surfaceFor(nativeWindow, nativeTheme.prefersReducedTransparency) };
      win.webContents.send(CHANNELS.snapshot, snap);
    },
    () => (win.isDestroyed() || win.isVisible() ? PUSH_THROTTLE_MS : HIDDEN_PUSH_MS),
  );
  push = (): void => pusher.request();
  const refreshHooks = (next: HooksState = hookStatus()): void => {
    if (hooks === 'connected' && next !== 'connected') {
      log.warn('hooks no longer connected', { state: next });
      notifyHooksLost(win);
    }
    hooks = next;
    push();
  };
  const stopSettingsWatch = watchSettings(SETTINGS_FILE, () => refreshHooks());
  const connect = (force = false): void => {
    refreshHooks(connectHooks(force));
  };
  setOpenAtLogin(prefs.openAtLogin); // re-asserted every launch: survives app moves and updates

  /** Tray menu and header button both land here, so they always agree. */
  const setTheme = (theme: Theme): void => {
    updatePrefs({ theme });
    nativeTheme.themeSource = theme;
    push();
  };

  store.onChange(push);
  usage.onChange(push);
  win.on('show', push); // catch up at once after being hidden
  nativeTheme.on('updated', push); // "Reduce transparency" can change while running
  win.webContents.on('did-finish-load', push);
  registerIpc(win, store, broker, {
    connect,
    clearContract: () => {
      contract = [];
      push();
    },
    setTheme,
    history: () => costs.history(),
  });

  tray = createTray({
    shortcut: TOGGLE_SHORTCUT,
    serverOk: () => server !== null,
    hookStatus: () => {
      refreshHooks();
      return hooks;
    },
    connect: () => connect(),
    disconnect: () => refreshHooks(disconnectHooks()),
    prefs: () => prefs,
    setPrefs: (patch) => {
      if (patch.theme) setTheme(patch.theme);
      updatePrefs(patch);
      if (patch.width) setWidth(win, WIDTHS[patch.width]);
      if (patch.openAtLogin !== undefined) setOpenAtLogin(patch.openAtLogin);
    },
    resetPosition: () => {
      resetPosition(win);
      updatePrefs({ position: null });
    },
    toggle: () => toggle(win),
    materialSupported: canFrost,
    canStartAtLogin: app.isPackaged && (process.platform !== 'darwin' || app.isInApplicationsFolder()),
  });
  globalShortcut.register(TOGGLE_SHORTCUT, () => toggle(win));

  const pruner = setInterval(() => store.prune(), PRUNE_EVERY_MS);
  const reconciler = setInterval(() => store.reconcile(), RECONCILE_EVERY_MS);
  const discover = (): void => void discoverSessions(store).catch((err: unknown) => log.warn('session discovery failed', { error: String(err) }));
  discover();
  const discoverer = setInterval(discover, DISCOVER_EVERY_MS);
  const stopTranscriptWatch = watchTranscripts(TRANSCRIPTS_DIR, (id, path) => store.touch(id, path));

  app.on('before-quit', () => {
    log.info('quitting');
    clearInterval(pruner);
    clearInterval(reconciler);
    clearInterval(discoverer);
    pusher.stop();
    stopTranscriptWatch();
    stopSettingsWatch();
    costs.flush();
    usage.dispose();
    watch.dispose();
    broker.releaseAll(); // hand every held prompt back to VS Code
    server?.close();
    if (server) clearPort(); // only remove the file we wrote
    globalShortcut.unregisterAll();
    tray?.destroy();
  });
}

/** Windows login launch: the supervisor starts (and restarts) the widget itself. */
const handedToSupervisor = process.platform === 'win32' && app.isPackaged && process.argv.includes(SUPERVISE_FLAG) && startSupervisor();

if (handedToSupervisor) {
  app.exit(0);
} else if (!app.requestSingleInstanceLock()) {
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
