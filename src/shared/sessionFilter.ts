import type { SessionView } from './types';

// The list's filter box: every word typed must appear somewhere in what the
// row shows (title, repo, worktree, status, model, PR number). Pure, so it is
// unit-tested directly.

/** The filter box appears once the list is long enough to need one. */
export const FILTER_MIN_SESSIONS = 6;

function haystack(s: SessionView): string {
  const pr = s.stats?.pr ? `pr #${s.stats.pr.number}` : '';
  return [s.title, s.repo, s.worktree ?? '', s.status, s.model ?? '', pr].join('\n').toLowerCase();
}

export function matchesFilter(s: SessionView, filter: string): boolean {
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const text = haystack(s);
  return words.every((w) => text.includes(w));
}

/** An agent waiting on the user is never filtered out of sight. */
export function filterSessions(sessions: readonly SessionView[], filter: string): readonly SessionView[] {
  if (!filter.trim()) return sessions;
  return sessions.filter((s) => s.pending !== null || s.phase === 'needs-you' || matchesFilter(s, filter));
}
