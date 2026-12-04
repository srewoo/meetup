import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { HOLD_CHOICES, HOLD_SECONDS, PREFS_FILE } from '../shared/config';
import { THEMES, type Theme } from '../shared/theme';
import { log } from './logger';

// Small persisted user preferences (~/.meetup/prefs.json). Every field is
// validated on load; anything unexpected falls back to its default.

export type { Theme };
export type WidthChoice = 'compact' | 'comfortable' | 'wide';

export const WIDTHS: Readonly<Record<WidthChoice, number>> = { compact: 344, comfortable: 400, wide: 480 };

export interface WindowPos {
  readonly x: number;
  readonly y: number;
}

export interface Prefs {
  /** Hold finished agents briefly so the user can reply from the widget. */
  readonly replyBox: boolean;
  /** Seconds a permission/question waits in the widget before VS Code shows it. */
  readonly holdSeconds: number;
  readonly theme: Theme;
  readonly width: WidthChoice;
  /** Top-left corner where the user last left the widget; null = default corner. */
  readonly position: WindowPos | null;
  /** Start meetUp at login (and restart it after a crash, on macOS). */
  readonly openAtLogin: boolean;
  /** System notification when an agent needs you while the widget can't be seen. */
  readonly notifyNeedsYou: boolean;
  /** Frosted native window material (macOS / Windows 11). Applies on next launch. */
  readonly translucent: boolean;
}

/** replyBox off by default: while a reply is held, VS Code shows the agent as still running. */
export const DEFAULTS: Prefs = { replyBox: false, holdSeconds: HOLD_SECONDS, theme: 'system', width: 'compact', position: null, openAtLogin: true, notifyNeedsYou: true, translucent: false };

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function positionFrom(value: unknown): WindowPos | null {
  if (typeof value !== 'object' || value === null) return null;
  const { x, y } = value as Record<string, unknown>;
  return Number.isInteger(x) && Number.isInteger(y) && Math.abs(x as number) < 100_000 && Math.abs(y as number) < 100_000
    ? { x: x as number, y: y as number }
    : null;
}

export function parsePrefs(raw: unknown): Prefs {
  const r = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    replyBox: typeof r.replyBox === 'boolean' ? r.replyBox : DEFAULTS.replyBox,
    holdSeconds: typeof r.holdSeconds === 'number' && HOLD_CHOICES.includes(r.holdSeconds) ? r.holdSeconds : DEFAULTS.holdSeconds,
    theme: oneOf<Theme>(r.theme, THEMES, DEFAULTS.theme),
    width: oneOf<WidthChoice>(r.width, ['compact', 'comfortable', 'wide'], DEFAULTS.width),
    position: positionFrom(r.position),
    openAtLogin: typeof r.openAtLogin === 'boolean' ? r.openAtLogin : DEFAULTS.openAtLogin,
    notifyNeedsYou: typeof r.notifyNeedsYou === 'boolean' ? r.notifyNeedsYou : DEFAULTS.notifyNeedsYou,
    translucent: typeof r.translucent === 'boolean' ? r.translucent : DEFAULTS.translucent,
  };
}

export function loadPrefs(file = PREFS_FILE): Prefs {
  try {
    return parsePrefs(JSON.parse(readFileSync(file, 'utf8')));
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
