import { app } from 'electron';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { agentPlistPath, launchAgentPlist } from './launchAgent';
import { log } from './logger';

// Start at login.
// - macOS: a per-user LaunchAgent. Electron's openAtLogin registers a login
//   item that, for this unsigned app, piled up duplicates pointing at old
//   copies (even ones in the Trash) and never relaunched it after a crash.
//   launchd starts meetUp at login and restarts it if it crashes
//   (KeepAlive.SuccessfulExit=false); choosing Quit exits 0, so it stays quit.
// - Windows: a Run registry value named "meetUp" that starts `meetUp.exe
//   --supervise`; main.ts hands that off to a small supervisor that restarts
//   the widget after a crash (src/supervisor). The uninstaller deletes the
//   value (build/installer.nsh).

function readOrNull(file: string): string | null {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** Only a stable /Applications install may register itself. */
function canRegister(): boolean {
  return app.isPackaged && (process.platform !== 'darwin' || app.isInApplicationsFolder());
}

/** Run value name; build/installer.nsh deletes the same name on uninstall. */
export const WINDOWS_RUN_NAME = 'meetUp';
/** main.ts: a launch with this flag starts the supervisor instead of the widget. */
export const SUPERVISE_FLAG = '--supervise';

function setWindows(on: boolean): void {
  // Older builds wrote Electron's default value name (the appId) with no args,
  // which would start a second, unsupervised copy at login. Clear it first.
  app.setLoginItemSettings({ openAtLogin: false });
  app.setLoginItemSettings({ openAtLogin: on, name: WINDOWS_RUN_NAME, args: [SUPERVISE_FLAG] });
}

/** Idempotent: rewrites the agent only when it is missing or points elsewhere. */
export function setOpenAtLogin(on: boolean, file = agentPlistPath()): void {
  if (!canRegister()) return;
  try {
    if (process.platform !== 'darwin') return setWindows(on);
    // Drop Electron's own login item either way so meetUp never starts twice.
    if (app.getLoginItemSettings().openAtLogin) app.setLoginItemSettings({ openAtLogin: false });
    if (!on) {
      if (existsSync(file)) unlinkSync(file);
      return;
    }
    const plist = launchAgentPlist(app.getPath('exe'));
    if (readOrNull(file) === plist) return;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, plist, { mode: 0o644 });
    log.info('start at login registered');
  } catch (err) {
    log.warn('could not update start at login', { error: String(err) });
  }
}
