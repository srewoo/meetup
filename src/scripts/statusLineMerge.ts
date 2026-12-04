import { decodeOriginal, encodeOriginal, NO_ORIGINAL } from '../shared/statusLineChain';
import { runnerPrefix, shellQuote, type Runner, type Settings } from './settingsMerge';

// Pure, idempotent wrap/unwrap of the user's `statusLine` setting.
// meetUp's statusline.js replaces the command, carries the original inside its
// own command line (see statusLineChain.ts) and runs it, so the terminal
// status line is unchanged. Uninstall puts the original object back exactly.

export const STATUS_MARKER = '# meetup-statusline';

const ARG_AT_END = new RegExp(`'([A-Za-z0-9+/=]+)' 2>/dev/null \\|\\| true ${STATUS_MARKER}$`);

type StatusLine = Record<string, unknown>;

function current(settings: Settings): StatusLine | null {
  const s = settings.statusLine;
  return typeof s === 'object' && s !== null && !Array.isArray(s) ? (s as StatusLine) : null;
}

function isOurs(s: StatusLine | null): s is StatusLine & { command: string } {
  return typeof s?.command === 'string' && s.command.includes(STATUS_MARKER);
}

/** The encoded original carried by our command (NO_ORIGINAL if unreadable). */
function carriedArg(command: string): string {
  return ARG_AT_END.exec(command)?.[1] ?? NO_ORIGINAL;
}

export function buildStatusCommand(runner: Runner, script: string | null, originalArg: string): string {
  return `${runnerPrefix(runner, script)} ${shellQuote(originalArg)} 2>/dev/null || true ${STATUS_MARKER}`;
}

export function installStatusLine(settings: Settings, runner: Runner, script: string | null): Settings {
  const existing = current(settings);
  const arg = isOurs(existing) ? carriedArg(existing.command) : encodeOriginal(settings.statusLine);
  // Keep the user's padding / refreshInterval etc.; only the command changes.
  const statusLine: StatusLine = { ...(existing ?? {}), type: 'command', command: buildStatusCommand(runner, script, arg) };
  return { ...settings, statusLine };
}

export function uninstallStatusLine(settings: Settings): Settings {
  const existing = current(settings);
  if (!isOurs(existing)) return settings;
  const original = decodeOriginal(carriedArg(existing.command));
  const { statusLine: _drop, ...rest } = settings;
  return original ? { ...rest, statusLine: original } : rest;
}

/** Ours, and pointing at this exact runner + script. */
export function isStatusLineInstalled(settings: Settings, runner: Runner, script: string | null): boolean {
  const existing = current(settings);
  return isOurs(existing) && existing.command.startsWith(`${runnerPrefix(runner, script)} `);
}

export function hasStatusLineOurs(settings: Settings): boolean {
  return isOurs(current(settings));
}
