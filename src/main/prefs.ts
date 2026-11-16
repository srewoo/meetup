import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { PREFS_FILE } from '../shared/config';
import { log } from './logger';

// Small persisted user preferences (~/.meetup/prefs.json).

export interface Prefs {
  /** Hold finished agents briefly so the user can reply from the widget. */
  readonly replyBox: boolean;
}

/** Off by default: while a reply is held, VS Code shows the agent as still running. */
const DEFAULTS: Prefs = { replyBox: false };

export function loadPrefs(file = PREFS_FILE): Prefs {
  try {
    const raw: unknown = JSON.parse(readFileSync(file, 'utf8'));
    const r = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
    return { replyBox: typeof r.replyBox === 'boolean' ? r.replyBox : DEFAULTS.replyBox };
  } catch {
    return DEFAULTS; // missing or unreadable → defaults
  }
}

export function savePrefs(prefs: Prefs, file = PREFS_FILE): void {
  try {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(file, `${JSON.stringify(prefs, null, 2)}\n`, { mode: 0o600 });
  } catch (err) {
    log.warn('could not save prefs', { error: String(err) });
  }
}
