import type { SessionPhase, SessionView } from '../shared/types';

// Fires once when a pinned agent stops working (finished, needs you, or
// ended). Pure state machine; main.ts turns a hit into a notification.

export class FinishWatch {
  private readonly last = new Map<string, SessionPhase>();

  /** Returns the pinned sessions that just stopped working. */
  check(views: readonly SessionView[]): readonly SessionView[] {
    const hits: SessionView[] = [];
    const seen = new Set<string>();
    for (const v of views) {
      seen.add(v.id);
      const prev = this.last.get(v.id);
      this.last.set(v.id, v.phase);
      if (v.pinned && prev === 'working' && v.phase !== 'working') hits.push(v);
    }
    for (const id of this.last.keys()) if (!seen.has(id)) this.last.delete(id);
    return hits;
  }
}

/** Notification text for a finished pinned agent. */
export function finishMessage(v: SessionView): { readonly title: string; readonly body: string } {
  const where = v.worktree ? `${v.project} · ${v.worktree}` : v.project;
  const what = v.phase === 'needs-you' ? 'needs you' : v.phase === 'ended' ? 'ended' : 'finished';
  return { title: `${where}: agent ${what}`, body: `${v.title}\n${v.status}` };
}
