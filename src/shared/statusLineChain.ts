// The user's original `statusLine` setting travels inside meetUp's own
// status-line command as one base64 argument. That keeps it self-contained:
// no side file to lose, uninstall restores it exactly, and re-installing
// (e.g. after the app moved) carries it over.

/** Argument meaning "there was no status line before meetUp". */
export const NO_ORIGINAL = 'none';

export function encodeOriginal(original: unknown): string {
  if (original === undefined || original === null) return NO_ORIGINAL;
  return Buffer.from(JSON.stringify(original), 'utf8').toString('base64');
}

/** The original statusLine object, or null (none, or unreadable). */
export function decodeOriginal(arg: string | undefined): Record<string, unknown> | null {
  if (!arg || arg === NO_ORIGINAL || !/^[A-Za-z0-9+/=]+$/.test(arg)) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(arg, 'base64').toString('utf8'));
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Shell command the original status line ran, if it was a command one. */
export function originalCommand(original: Record<string, unknown> | null): string | null {
  if (!original || original.type !== 'command' || typeof original.command !== 'string') return null;
  return original.command.trim() ? original.command : null;
}
