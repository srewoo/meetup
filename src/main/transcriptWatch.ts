import { watch } from 'node:fs';
import { join, sep } from 'node:path';
import { log } from './logger';

// Watches ~/.claude/projects so meetUp hears about a transcript write within a
// second instead of on a timer. One recursive OS watcher (FSEvents on macOS,
// ReadDirectoryChangesW on Windows) costs nothing while nothing changes.
// A busy agent appends many times a second, so changes are batched: each
// session is reported at most once per interval. The slow reconcile and the
// periodic discovery stay as a safety net if the OS drops events.

/** Claude Code names transcripts by session id (a UUID). */
const SESSION_FILE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jsonl$/i;
export const WATCH_BATCH_MS = 1_000;
/** More sessions than this changing at once is not something to chase file by file. */
const MAX_BATCH = 100;

/** "<project>/<session>.jsonl" → its session id; null for subagent files and anything else. */
export function sessionFileOf(relative: string): { readonly id: string; readonly relative: string } | null {
  const parts = relative.split(sep);
  const file = parts[1];
  if (parts.length !== 2 || !file || !SESSION_FILE.test(file)) return null;
  return { id: file.slice(0, -'.jsonl'.length), relative };
}

/** Collects changed sessions and reports each once per interval. */
export class ChangeBatch {
  private readonly dirty = new Map<string, string>();
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly onChanged: (id: string, path: string) => void,
    private readonly intervalMs = WATCH_BATCH_MS,
  ) {}

  add(id: string, path: string): void {
    if (this.dirty.size >= MAX_BATCH && !this.dirty.has(id)) return;
    this.dirty.set(id, path);
    // Not reset by later changes: a file written non-stop is still reported every interval.
    this.timer ??= setTimeout(() => this.flush(), this.intervalMs);
    this.timer.unref?.();
  }

  flush(): void {
    this.stop();
    const batch = [...this.dirty];
    this.dirty.clear();
    for (const [id, path] of batch) this.onChanged(id, path);
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}

/** Returns a stop function. If the OS can't watch recursively, logs it and relies on the timers. */
export function watchTranscripts(root: string, onChanged: (id: string, path: string) => void): () => void {
  const batch = new ChangeBatch(onChanged);
  try {
    const watcher = watch(root, { recursive: true, persistent: false }, (_event, filename) => {
      const found = typeof filename === 'string' ? sessionFileOf(filename) : null;
      if (found) batch.add(found.id, join(root, found.relative));
    });
    watcher.on('error', (err) => log.warn('transcript watcher failed', { error: String(err) }));
    return () => {
      batch.stop();
      watcher.close();
    };
  } catch (err) {
    log.warn('transcript watcher unavailable', { error: String(err) });
    return () => undefined;
  }
}
