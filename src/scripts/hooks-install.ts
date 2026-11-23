// Developer CLI: `npm run hooks:install` / `npm run hooks:uninstall`.
// Coworkers using the packaged app use the in-app Connect button instead.
// Uses the system Node that runs this script to execute hook.js.

import { resolve } from 'node:path';
import { toBashPath } from '../main/gitBash';
import { MAX_HOLD_SECONDS } from '../shared/config';
import { loadSettings, saveSettings, SETTINGS_FILE } from '../shared/settingsFile';
import { buildCommand, installHooks, uninstallHooks, type Runner } from './settingsMerge';
import { installStatusLine, uninstallStatusLine } from './statusLineMerge';

function main(): void {
  const action = process.argv[2];
  if (action !== 'install' && action !== 'uninstall') {
    console.error('usage: hooks-install.js install|uninstall');
    process.exit(2);
  }
  const current = loadSettings();
  const slash = (p: string): string => (process.platform === 'win32' ? toBashPath(p) : p); // Git Bash on Windows
  const runner: Runner = { exe: slash(process.execPath), electron: false };
  const command = buildCommand(runner, slash(resolve(__dirname, '../hook/hook.js')));
  const statusScript = slash(resolve(__dirname, '../hook/statusline.js'));
  const next =
    action === 'install'
      ? installStatusLine(installHooks(current, command, MAX_HOLD_SECONDS), runner, statusScript)
      : uninstallStatusLine(uninstallHooks(current));
  const backup = saveSettings(next);
  console.log(`meetUp hooks ${action === 'install' ? 'installed' : 'removed'} → ${SETTINGS_FILE}`);
  if (backup) console.log(`backup saved → ${backup}`);
  if (action === 'install') console.log('Status line wrapped: it still runs your own command, and also sends usage limits to meetUp.');
  if (action === 'install') console.log('Restart running Claude Code sessions (or open /hooks) so they pick up the new hooks.');
}

try {
  main();
} catch (err) {
  console.error(`meetUp: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
