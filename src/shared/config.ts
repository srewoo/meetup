import { homedir } from 'node:os';
import { join } from 'node:path';

// Single source of runtime constants, shared by the app and hook.js.

export const CONFIG_DIR = process.env.MEETUP_HOME ?? join(homedir(), '.meetup');
export const TOKEN_FILE = join(CONFIG_DIR, 'token');
export const HOST = '127.0.0.1';
export const PORT = Number(process.env.MEETUP_PORT ?? 47821);

/** How long a permission/question waits in the widget before VS Code shows it. */
export const HOLD_SECONDS = Number(process.env.MEETUP_HOLD_SECONDS ?? 60);

/**
 * How long a finished agent waits for a reply typed in the widget. While it
 * waits, VS Code still shows the agent as running, so keep this short.
 * Must stay below HOLD_SECONDS (the Stop hook's timeout is derived from it).
 */
export const REPLY_HOLD_SECONDS = Math.min(Number(process.env.MEETUP_REPLY_SECONDS ?? 15), HOLD_SECONDS);

export const PREFS_FILE = join(CONFIG_DIR, 'prefs.json');

/** Fire-and-forget event POSTs never delay Claude Code by more than this. */
export const EVENT_TIMEOUT_MS = 800;

/** Hard cap on request bodies accepted by the local server. */
export const MAX_BODY_BYTES = 1_000_000;

export const AUTH_HEADER = 'x-meetup-token';
