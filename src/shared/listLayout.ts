import type { SessionPhase, SessionView } from './types';

// Order and shape of the agent list (pure, so it is unit-tested directly):
// - whoever needs you first, then finished agents by how long they've waited;
// - agents that have sat idle a long time move to a collapsed "Earlier" section;
// - agents in the same repository (worktrees included) share a group.

/** Idle this long (and not pinned or holding a prompt) → "Earlier". */
export const EARLIER_AFTER_MS = 60 * 60_000;

const RANK: Readonly<Record<SessionPhase, number>> = { 'needs-you': 0, done: 1, waiting: 2, working: 3, ended: 4 };
const NEVER = Number.MAX_SAFE_INTEGER;

/** Needs you → done (longest wait first) → idle → working → ended. */
export function compareSessions(a: SessionView, b: SessionView): number {
  const byPhase = RANK[a.phase] - RANK[b.phase];
  if (byPhase !== 0) return byPhase;
  const byWait = (a.waitingSince ?? NEVER) - (b.waitingSince ?? NEVER);
  if (byWait !== 0) return byWait;
  return a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
}

export function isEarlier(s: SessionView, now: number): boolean {
  if (s.pinned || s.pending !== null || (s.phase !== 'done' && s.phase !== 'waiting')) return false;
  return s.waitingSince !== null && now - s.waitingSince > EARLIER_AFTER_MS;
}

export type ListItem =
  | { readonly kind: 'row'; readonly session: SessionView }
  | { readonly kind: 'group'; readonly key: string; readonly repo: string; readonly sessions: readonly SessionView[] };

export interface ListLayout {
  readonly items: readonly ListItem[];
  readonly earlier: readonly SessionView[];
}

export const groupKey = (s: SessionView): string => s.repo.toLowerCase();

/**
 * `sessions` must already be sorted with compareSessions. A group sits where
 * its most urgent member would, so a repo with an agent waiting on you rises.
 */
export function layoutList(sessions: readonly SessionView[], now: number): ListLayout {
  const earlier = sessions.filter((s) => isEarlier(s, now));
  const current = sessions.filter((s) => !isEarlier(s, now));
  const byRepo = new Map<string, SessionView[]>();
  for (const s of current) {
    const members = byRepo.get(groupKey(s)) ?? [];
    members.push(s);
    byRepo.set(groupKey(s), members);
  }
  const items: ListItem[] = [];
  const placed = new Set<string>();
  for (const s of current) {
    const key = groupKey(s);
    const members = byRepo.get(key) ?? [s];
    if (members.length < 2) items.push({ kind: 'row', session: s });
    else if (!placed.has(key)) items.push({ kind: 'group', key, repo: s.repo, sessions: members });
    placed.add(key);
  }
  return { items, earlier };
}
