import { app } from 'electron';
import { join } from 'node:path';
import { MAX_HOLD_SECONDS } from '../shared/config';
import { loadSettings, saveSettings } from '../shared/settingsFile';
import type { HooksState } from '../shared/types';
import { buildCommand, hasAnyOurs, installHooks, isInstalled, uninstallHooks, type Runner, type Settings } from '../scripts/settingsMerge';
import { hasStatusLineOurs, installStatusLine, isStatusLineInstalled, uninstallStatusLine } from '../scripts/statusLineMerge';
import { hasGitBash, toBashPath } from './gitBash';
import { log } from './logger';

// In-app "Connect to Claude Code". The hook runs with meetUp's own binary in
// Node mode, so coworkers need no Node install. Only ever changes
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

function scriptPath(name: 'hook.js' | 'statusline.js'): string {
  // Packaged: Contents/Resources/hook/<name> (outside the asar archive).
  return forShell(app.isPackaged ? join(process.resourcesPath, 'hook', name) : join(app.getAppPath(), 'dist', 'hook', name));
}

function runner(): Runner {
  return { exe: forShell(process.execPath), electron: true };
}

export function expectedCommand(): string {
  return buildCommand(runner(), scriptPath('hook.js'));
}

function install(settings: Settings): Settings {
  return installStatusLine(installHooks(settings, expectedCommand(), MAX_HOLD_SECONDS), runner(), scriptPath('statusline.js'));
}

export function hookStatus(): HookStatus {
  if (needsMove()) return 'needs-move';
  try {
    const settings = loadSettings();
    const hooksOk = isInstalled(settings, expectedCommand(), MAX_HOLD_SECONDS);
    if (hooksOk && isStatusLineInstalled(settings, runner(), scriptPath('statusline.js'))) return 'connected';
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
