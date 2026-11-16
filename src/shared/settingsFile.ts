import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Settings } from '../scripts/settingsMerge';

// Reads/writes Claude Code's user settings. Used by both the app (Connect /
// Disconnect) and the `npm run hooks:*` scripts.
// - Refuses to touch a file that isn't a JSON object (never clobbers).
// - Backs up before every write; writes atomically (temp file + rename).

export const SETTINGS_FILE = process.env.CLAUDE_SETTINGS_FILE ?? join(homedir(), '.claude', 'settings.json');

export function loadSettings(file = SETTINGS_FILE): Settings {
  if (!existsSync(file)) return {};
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(`${file} is not a JSON object; refusing to modify it.`);
  }
  return parsed as Settings;
}

/** Saves settings and returns the backup path (null if there was no file). */
export function saveSettings(settings: Settings, file = SETTINGS_FILE): string | null {
  mkdirSync(dirname(file), { recursive: true });
  let backup: string | null = null;
  if (existsSync(file)) {
    backup = `${file}.meetup-backup-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    copyFileSync(file, backup);
  }
  const tmp = `${file}.meetup-tmp`;
  writeFileSync(tmp, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 });
  renameSync(tmp, file);
  return backup;
}
