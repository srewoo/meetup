// Developer CLI: `npm run hooks:install` / `npm run hooks:uninstall`.
// Coworkers using the packaged app use the in-app Connect button instead.
// Uses the system Node that runs this script to execute hook.js.

import { resolve } from 'node:path';
import { toBashPath } from '../main/gitBash';
import { MAX_HOLD_SECONDS } from '../shared/config';
import { loadSettings, saveSettings, SETTINGS_FILE } from '../shared/settingsFile';
import { buildCommand, installHooks, uninstallHooks } from './settingsMerge';

function main(): void {
  const action = process.argv[2];
  if (action !== 'install' && action !== 'uninstall') {
    console.error('usage: hooks-install.js install|uninstall');
    process.exit(2);
  }
  const current = loadSettings();
  const slash = (p: string): string => (process.platform === 'win32' ? toBashPath(p) : p); // Git Bash on Windows
  const command = buildCommand({ exe: slash(process.execPath), electron: false }, slash(resolve(__dirname, '../hook/hook.js')));
  const next = action === 'install' ? installHooks(current, command, MAX_HOLD_SECONDS) : uninstallHooks(current);
  const backup = saveSettings(next);
  console.log(`meetUp hooks ${action === 'install' ? 'installed' : 'removed'} → ${SETTINGS_FILE}`);
  if (backup) console.log(`backup saved → ${backup}`);
  if (action === 'install') console.log('Restart running Claude Code sessions (or open /hooks) so they pick up the new hooks.');
}

try {
  main();
} catch (err) {
  console.error(`meetUp: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
