import { describe, expect, it } from 'vitest';
import { compareSessions, EARLIER_AFTER_MS, isEarlier, layoutList } from '../src/shared/listLayout';
import type { SessionView } from '../src/shared/types';

const NOW = 1_800_000_000_000;

const s = (id: string, over: Partial<SessionView> = {}): SessionView =>
  ({ id, title: id, repo: 'Api', project: 'Api', worktree: null, phase: 'working', waitingSince: null, pending: null, pinned: false, ...over }) as SessionView;

describe('compareSessions', () => {
  it('puts whoever needs you first, then finished agents by longest wait, then idle, working, ended', () => {
    const list = [
      s('working'),
      s('ended', { phase: 'ended' }),
      s('done-recent', { phase: 'done', waitingSince: NOW - 60_000 }),
      s('needs-you', { phase: 'needs-you', waitingSince: NOW }),
      s('done-old', { phase: 'done', waitingSince: NOW - 600_000 }),
      s('idle', { phase: 'waiting', waitingSince: NOW }),
    ];
    expect([...list].sort(compareSessions).map((v) => v.id)).toEqual(['needs-you', 'done-old', 'done-recent', 'idle', 'working', 'ended']);
  });
});

describe('isEarlier', () => {
  const old = NOW - EARLIER_AFTER_MS - 1;
  it('moves agents idle over an hour', () => {
    expect(isEarlier(s('a', { phase: 'done', waitingSince: old }), NOW)).toBe(true);
    expect(isEarlier(s('a', { phase: 'done', waitingSince: NOW - 60_000 }), NOW)).toBe(false);
  });

  it('never hides one that needs you, holds a prompt, works, or is pinned', () => {
    expect(isEarlier(s('a', { phase: 'needs-you', waitingSince: old }), NOW)).toBe(false);
    expect(isEarlier(s('a', { phase: 'done', waitingSince: old, pending: { kind: 'reply', id: 'p', lastMessage: '', expiresAt: 0 } }), NOW)).toBe(false);
    expect(isEarlier(s('a', { phase: 'working' }), NOW)).toBe(false);
    expect(isEarlier(s('a', { phase: 'done', waitingSince: old, pinned: true }), NOW)).toBe(false);
  });
});

describe('layoutList', () => {
  it('groups agents of the same repo where its most urgent member sits; singletons stay rows', () => {
    const sorted = [
      s('a1', { repo: 'Api', phase: 'needs-you', waitingSince: NOW }),
      s('w1', { repo: 'Web', phase: 'done', waitingSince: NOW }),
      s('a2', { repo: 'api', phase: 'working' }),
    ];
    const { items, earlier } = layoutList(sorted, NOW);
    expect(earlier).toEqual([]);
    expect(items.map((i) => (i.kind === 'row' ? i.session.id : `group:${i.sessions.map((m) => m.id).join(',')}`))).toEqual(['group:a1,a2', 'w1']);
  });

  it('pulls long-idle agents into Earlier and does not count them toward a group', () => {
    const sorted = [s('a1', { phase: 'done', waitingSince: NOW - EARLIER_AFTER_MS - 1 }), s('a2')];
    const { items, earlier } = layoutList(sorted, NOW);
    expect(earlier.map((v) => v.id)).toEqual(['a1']);
    expect(items).toEqual([{ kind: 'row', session: sorted[1] }]);
  });
});
