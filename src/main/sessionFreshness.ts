import type { SessionPhase } from '../shared/types';

// How current a session's data is: when its transcript last changed, compared
// with the last hook meetUp received. Feeds two warnings in the widget:
// "quiet" (a working agent with no activity at all) and "no hooks" (the
// transcript moves but hooks never arrive, e.g. hooks not loaded in it).

/** Transcript writes this far past the last hook mean hooks aren't reaching meetUp. */
export const SILENT_AFTER_MS = 5 * 60_000;

export class Freshness {
  private transcriptAt: number | null = null;

  /** Latest transcript mtime. Returns true if it moved forward. */
  seen(modifiedAt: number): boolean {
    if (this.transcriptAt !== null && modifiedAt <= this.transcriptAt) return false;
    this.transcriptAt = modifiedAt;
    return true;
  }

  /** Last sign of life while the agent works (hook or transcript write); null otherwise. */
  quietSince(phase: SessionPhase, lastHookAt: number): number | null {
    return phase === 'working' ? Math.max(lastHookAt, this.transcriptAt ?? 0) : null;
  }

  hooksSilent(lastHookAt: number): boolean {
    return this.transcriptAt !== null && this.transcriptAt - lastHookAt > SILENT_AFTER_MS;
  }
}
