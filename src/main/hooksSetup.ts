import { app } from 'electron';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MAX_HOLD_SECONDS } from '../shared/config';
import { loadSettings, saveSettings } from '../shared/settingsFile';
import type { HooksState } from '../shared/types';
import { buildCommand, hasAnyOurs, installHooks, isInstalled, uninstallHooks, type Settings } from '../scripts/settingsMerge';
import { hasStatusLineOurs, installStatusLine, isStatusLineInstalled, uninstallStatusLine } from '../scripts/statusLineMerge';
import { hasGitBash, toBashPath } from './gitBash';
import { hookLaunch, runSelfTest, type HookLaunch } from './hookLaunch';
import { log } from './logger';

// In-app "Connect to Claude Code". The hook runs as meetUp's native binary,
// or (fallback, see hookLaunch.ts) hook.js in the app binary's Node mode, so
// coworkers need no Node install either way. Only ever changes
// ~/.claude/settings.json when the user clicks Connect / Disconnect.

export type HookStatus = HooksState;

/** A packaged macOS app outside /Applications runs from a temporary path. */
function needsMove(): boolean {
  return process.platform === 'darwin' && app.isPackaged && !app.isInApplicationsFolder();
}

function needsGitBash(): boolean {
  return process.platform === 'win32' && !hasGitBash();
}

/** Paths as Bash sees them: Claude Code runs hooks in Git Bash on Windows. */
function forShell(p: string): string {
  return process.platform === 'win32' ? toBashPath(p) : p;
}

/** Packaged: Contents/Resources/<dir> (outside the asar archive); dev: dist/<dir>. */
function resourceDir(...parts: string[]): string {
  return app.isPackaged ? join(process.resourcesPath, ...parts) : join(app.getAppPath(), 'dist', ...parts);
}

function launch(): HookLaunch {
  return hookLaunch(() => ({
    // dev builds keep one folder per platform-arch (scripts/build.mjs); packages ship just theirs.
    binDir: app.isPackaged ? resourceDir('bin') : resourceDir('bin', `${process.platform}-${process.arch}`),
    scriptDir: resourceDir('hook'),
    appExe: process.execPath,
    platform: process.platform,
    disabled: process.env.MEETUP_NATIVE_HOOKS === '0',
    forShell,
    exists: existsSync,
    selfTest: (bin) => runSelfTest(bin),
  }));
}

export function expectedCommand(): string {
  const { hook } = launch();
  return buildCommand(hook.runner, hook.script);
}

function install(settings: Settings): Settings {
  const { statusLine } = launch();
  return installStatusLine(installHooks(settings, expectedCommand(), MAX_HOLD_SECONDS), statusLine.runner, statusLine.script);
}

function statusLineOk(settings: Settings): boolean {
  const { statusLine } = launch();
  return isStatusLineInstalled(settings, statusLine.runner, statusLine.script);
}

export function hookStatus(): HookStatus {
  if (needsMove()) return 'needs-move';
  try {
    const settings = loadSettings();
    const hooksOk = isInstalled(settings, expectedCommand(), MAX_HOLD_SECONDS);
    if (hooksOk && statusLineOk(settings)) return 'connected';
    if (needsGitBash()) return 'needs-git-bash';
    return hasAnyOurs(settings) || hasStatusLineOurs(settings) ? 'outdated' : 'disconnected';
  } catch (err) {
    log.warn('cannot read Claude settings', { error: String(err) });
    return 'error';
  }
}

/** force: connect even though Git Bash wasn't found (it may be somewhere unusual). */
export function connectHooks(force = false): HookStatus {
  if (needsMove()) return 'needs-move'; // never point hooks at a temporary path
  if (needsGitBash() && !force) return 'needs-git-bash';
  try {
    const backup = saveSettings(install(loadSettings()));
    log.info('hooks connected', { backup });
  } catch (err) {
    log.error('connect failed', { error: String(err) });
  }
  return hookStatus();
}

export function disconnectHooks(): HookStatus {
  try {
    const backup = saveSettings(uninstallStatusLine(uninstallHooks(loadSettings())));
    log.info('hooks disconnected', { backup });
  } catch (err) {
    log.error('disconnect failed', { error: String(err) });
  }
  return hookStatus();
}
