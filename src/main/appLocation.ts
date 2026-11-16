import { app, dialog } from 'electron';
import { log } from './logger';

// Unsigned apps launched from Downloads or the DMG run from a randomized
// "App Translocation" path. Hooks must point at a stable path, so the packaged
// app offers to move itself to /Applications on first launch.
// Returns true if the app is about to relaunch from /Applications.

export function ensureInApplications(): boolean {
  if (!app.isPackaged || app.isInApplicationsFolder()) return false;
  const choice = dialog.showMessageBoxSync({
    type: 'question',
    message: 'Move meetUp to your Applications folder?',
    detail: 'meetUp needs to live in Applications so Claude Code can find it after restarts.',
    buttons: ['Move to Applications', 'Not now'],
    defaultId: 0,
    cancelId: 1,
  });
  if (choice !== 0) return false;
  try {
    return app.moveToApplicationsFolder(); // relaunches from /Applications on success
  } catch (err) {
    log.error('move to Applications failed', { error: String(err) });
    dialog.showErrorBox('Couldn’t move meetUp', 'Please drag meetUp into your Applications folder manually, then open it again.');
    return false;
  }
}
