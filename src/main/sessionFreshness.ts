import type { SessionPhase } from '../shared/types';
import type { TranscriptState } from './transcriptTurn';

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

/** A discovered session whose transcript moved this recently counts as working. */
const SEED_ACTIVE_MS = 3 * 60_000;
/** The model's reply must be this much newer than the last hook (clock and write-order slack). */
const RESUME_SLACK_MS = 2_000;
/** ...and the transcript must still be moving, or a turn the user interrupted would look alive. */
const RESUME_ACTIVE_MS = 60_000;

/** ended: a Stop hook was lost. resumed: the hook that started a turn was lost (or hooks aren't loaded). */
export type CatchUp = 'ended' | 'resumed' | null;

/** What the transcript knows that the hooks didn't tell us. */
export function catchUp(t: TranscriptState, phase: SessionPhase, hasPending: boolean, lastHookAt: number, now: number): CatchUp {
  if (hasPending) return null;
  if (phase === 'working') return t.turnEndedAt !== null && t.turnEndedAt > lastHookAt ? 'ended' : null;
  if (phase !== 'done' && phase !== 'waiting') return null;
  const replied = t.turnOpen && t.lastAssistantAt !== null && t.lastAssistantAt > lastHookAt + RESUME_SLACK_MS;
  return replied && now - t.modifiedAt < RESUME_ACTIVE_MS ? 'resumed' : null;
}

/** Status for a session found on disk before any hook from it. */
export function seedStatus(t: TranscriptState, now: number): { readonly status: string; readonly phase: SessionPhase } {
  if (t.turnEndedAt !== null) return { status: 'Done — your turn', phase: 'done' };
  if (t.turnOpen && now - t.modifiedAt < SEED_ACTIVE_MS) return { status: 'Working…', phase: 'working' };
  return { status: 'Idle', phase: 'waiting' };
}
