import { unwatchFile, watchFile } from 'node:fs';

// Watches Claude Code's settings file so meetUp notices at once when its hooks
// are removed or rewritten by something else. Polls with stat (robust to the
// atomic write-and-rename editors and Claude Code use). Returns a stop function.

const POLL_MS = 5_000;

export function watchSettings(file: string, onChange: () => void, intervalMs = POLL_MS): () => void {
  const listener = (): void => onChange();
  watchFile(file, { interval: intervalMs, persistent: false }, listener);
  return () => unwatchFile(file, listener);
}
