import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

// Windows: hand a `--supervise` login launch to the supervisor, which runs as
// this same binary in Node mode (like the hooks), straight from resources/.

export function supervisorScript(resourcesPath: string): string {
  return join(resourcesPath, 'supervisor', 'supervisor.js');
}

/**
 * Returns false when the supervisor could not be started; the caller then
 * runs the widget directly so a broken install still starts at login.
 */
export function startSupervisor(script = supervisorScript(process.resourcesPath)): boolean {
  if (!existsSync(script)) return false;
  try {
    const child = spawn(process.execPath, [script], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      detached: true, // must outlive this short-lived launcher process
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
    return child.pid !== undefined;
  } catch {
    return false;
  }
}
