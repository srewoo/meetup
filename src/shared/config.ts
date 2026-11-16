import { homedir } from 'node:os';
import { join } from 'node:path';

// Single source of runtime constants, shared by the app and hook.js.

export const CONFIG_DIR = process.env.MEETUP_HOME ?? join(homedir(), '.meetup');
export const TOKEN_FILE = join(CONFIG_DIR, 'token');
export const HOST = '127.0.0.1';

/** First port tried. If it is busy the app walks up through PORT_ATTEMPTS ports. */
export const PORT = Number(process.env.MEETUP_PORT ?? 47821);
export const PORT_ATTEMPTS = 10;
/** The port the running app actually bound; hook.js reads it on every event. */
export const PORT_FILE = join(CONFIG_DIR, 'port');

/**
 * Upper bound on how long a permission/question can be held. Hook timeouts in
 * ~/.claude/settings.json are derived from this, so the user can change the
 * actual hold (HOLD_CHOICES) at runtime without reconnecting.
 */
export const MAX_HOLD_SECONDS = 120;

/** Hold lengths offered in the menu. */
export const HOLD_CHOICES: readonly number[] = [10, 20, 30, 60];

/** Default hold before VS Code shows the prompt (MEETUP_HOLD_SECONDS overrides). */
export const HOLD_SECONDS = Math.min(Number(process.env.MEETUP_HOLD_SECONDS ?? 20), MAX_HOLD_SECONDS);

/**
 * How long a finished agent waits for a reply typed in the widget. While it
 * waits, VS Code still shows the agent as running, so keep this short.
 */
export const REPLY_HOLD_SECONDS = Math.min(Number(process.env.MEETUP_REPLY_SECONDS ?? 15), MAX_HOLD_SECONDS);

/**
 * With no keyboard or mouse input for this long the user is treated as away:
 * prompts go straight to VS Code, whose dialog never expires.
 */
export const AWAY_AFTER_SECONDS = 90;

export const PREFS_FILE = join(CONFIG_DIR, 'prefs.json');

/** Fire-and-forget event POSTs never delay Claude Code by more than this. */
export const EVENT_TIMEOUT_MS = 800;

/** Hard cap on request bodies accepted by the local server. */
export const MAX_BODY_BYTES = 1_000_000;

export const AUTH_HEADER = 'x-meetup-token';
