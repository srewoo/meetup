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

/**
 * Fires when any agent starts needing the user (permission, question, API
 * error). Pure state machine; main.ts decides whether to notify (only when
 * the widget can't be seen). A session seen for the first time doesn't fire,
 * so a restart doesn't replay every waiting agent at once.
 */
export class NeedsYouWatch {
  private readonly last = new Map<string, SessionPhase>();

  check(views: readonly SessionView[]): readonly SessionView[] {
    const hits: SessionView[] = [];
    const seen = new Set<string>();
    for (const v of views) {
      seen.add(v.id);
      const prev = this.last.get(v.id);
      this.last.set(v.id, v.phase);
      if (prev !== undefined && prev !== 'needs-you' && v.phase === 'needs-you') hits.push(v);
    }
    for (const id of this.last.keys()) if (!seen.has(id)) this.last.delete(id);
    return hits;
  }
}

/** One notification for every agent that just started needing the user. */
export function needsYouMessage(hits: readonly SessionView[]): { readonly title: string; readonly body: string } {
  const [first] = hits;
  if (hits.length === 1 && first) {
    const where = first.worktree ? `${first.project} · ${first.worktree}` : first.project;
    return { title: `${where}: agent needs you`, body: `${first.title}\n${first.status}` };
  }
  return { title: `${hits.length} agents need you`, body: hits.map((v) => `${v.project}: ${v.status}`).join('\n') };
}
