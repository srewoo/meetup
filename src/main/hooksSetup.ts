import { app } from 'electron';
import { join } from 'node:path';
import { HOLD_SECONDS } from '../shared/config';
import { loadSettings, saveSettings } from '../shared/settingsFile';
import type { HooksState } from '../shared/types';
import { buildCommand, hasAnyOurs, installHooks, isInstalled, uninstallHooks } from '../scripts/settingsMerge';
import { log } from './logger';

// In-app "Connect to Claude Code". The hook runs with meetUp's own binary in
// Node mode, so coworkers need no Node install. Only ever changes
// ~/.claude/settings.json when the user clicks Connect / Disconnect.

export type HookStatus = HooksState;

/** A packaged app outside /Applications runs from a temporary path. */
function needsMove(): boolean {
  return app.isPackaged && !app.isInApplicationsFolder();
}

function hookScriptPath(): string {
  // Packaged: Contents/Resources/hook/hook.js (outside the asar archive).
  return app.isPackaged ? join(process.resourcesPath, 'hook', 'hook.js') : join(app.getAppPath(), 'dist', 'hook', 'hook.js');
}

export function expectedCommand(): string {
  return buildCommand({ exe: process.execPath, electron: true }, hookScriptPath());
}

export function hookStatus(): HookStatus {
  if (needsMove()) return 'needs-move';
  try {
    const settings = loadSettings();
    if (isInstalled(settings, expectedCommand(), HOLD_SECONDS)) return 'connected';
    return hasAnyOurs(settings) ? 'outdated' : 'disconnected';
  } catch (err) {
    log.warn('cannot read Claude settings', { error: String(err) });
    return 'error';
  }
}

export function connectHooks(): HookStatus {
  if (needsMove()) return 'needs-move'; // never point hooks at a temporary path
  try {
    const backup = saveSettings(installHooks(loadSettings(), expectedCommand(), HOLD_SECONDS));
    log.info('hooks connected', { backup });
  } catch (err) {
    log.error('connect failed', { error: String(err) });
  }
  return hookStatus();
}

export function disconnectHooks(): HookStatus {
  try {
    const backup = saveSettings(uninstallHooks(loadSettings()));
    log.info('hooks disconnected', { backup });
  } catch (err) {
    log.error('disconnect failed', { error: String(err) });
  }
  return hookStatus();
}
