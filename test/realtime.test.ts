import { sep } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PushScheduler } from '../src/main/pushScheduler';
import { ChangeBatch, sessionFileOf } from '../src/main/transcriptWatch';
import { filterSessions, matchesFilter } from '../src/shared/sessionFilter';
import type { SessionView } from '../src/shared/types';
import { ageNote, isStale, STALE_AFTER_MS } from '../src/renderer/views/usage';
import { dayLabel, turnsLabel } from '../src/renderer/views/history';

const ID = '0f6b1c1e-3a51-4f0b-9c58-5c3a0d1e2f3a';

describe('transcript watcher', () => {
  it('accepts only main-thread transcripts: <project>/<session id>.jsonl', () => {
    expect(sessionFileOf(`-Users-me-app${sep}${ID}.jsonl`)).toEqual({ id: ID, relative: `-Users-me-app${sep}${ID}.jsonl` });
    expect(sessionFileOf(`-Users-me-app${sep}${ID}${sep}subagents${sep}agent-1.jsonl`)).toBeNull();
    expect(sessionFileOf(`-Users-me-app${sep}notes.jsonl`)).toBeNull();
    expect(sessionFileOf(`${ID}.jsonl`)).toBeNull();
  });

  describe('batching', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('reports a session once per interval however often its file is written', () => {
      const seen: string[] = [];
      const batch = new ChangeBatch((id) => seen.push(id), 1_000);
      for (let i = 0; i < 50; i++) batch.add('a', '/p/a.jsonl');
      batch.add('b', '/p/b.jsonl');
      expect(seen).toEqual([]);
      vi.advanceTimersByTime(1_000);
      expect(seen).toEqual(['a', 'b']);
    });

    it('is not starved by a file that never stops changing', () => {
      const seen: string[] = [];
      const batch = new ChangeBatch((id) => seen.push(id), 1_000);
      for (let ms = 0; ms < 3_000; ms += 100) {
        batch.add('a', '/p/a.jsonl');
        vi.advanceTimersByTime(100);
      }
      expect(seen.length).toBe(3);
      batch.stop();
    });
  });
});

describe('PushScheduler', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('sends the first change at once and groups the ones that follow', () => {
    const send = vi.fn();
    const pusher = new PushScheduler(send, () => 250);
    pusher.request();
    pusher.request();
    vi.advanceTimersByTime(0);
    expect(send).toHaveBeenCalledTimes(1); // no 250 ms wait for an agent that starts needing you
    pusher.request();
    pusher.request();
    vi.advanceTimersByTime(249);
    expect(send).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('slows down when the interval grows (hidden widget) and stops cleanly', () => {
    const send = vi.fn();
    let interval = 250;
    const pusher = new PushScheduler(send, () => interval);
    pusher.request();
    vi.advanceTimersByTime(0);
    interval = 1_000;
    pusher.request();
    vi.advanceTimersByTime(999);
    expect(send).toHaveBeenCalledTimes(1);
    pusher.stop();
    vi.advanceTimersByTime(5_000);
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe('list filter', () => {
  const s = (p: Partial<SessionView>): SessionView => ({ id: 'x', title: 'Fix login bug', repo: 'Api', worktree: 'ENGX-12', status: 'Running tests', model: 'claude-opus-5-5', stats: null, pending: null, phase: 'working', ...p }) as SessionView;

  it('needs every word, in any field, ignoring case', () => {
    expect(matchesFilter(s({}), 'api login')).toBe(true);
    expect(matchesFilter(s({}), 'ENGX opus')).toBe(true);
    expect(matchesFilter(s({}), 'api billing')).toBe(false);
    expect(matchesFilter(s({}), '   ')).toBe(true);
  });

  it('never hides an agent that is waiting on you', () => {
    const quiet = s({ id: 'a', title: 'Docs' });
    const asking = s({ id: 'b', title: 'Deploy', phase: 'needs-you' });
    expect(filterSessions([quiet, asking, s({ id: 'c' })], 'login').map((v) => v.id)).toEqual(['b', 'c']);
  });
});

describe('usage reading age', () => {
  const NOW = 1_800_000_000_000;
  const w = (asOf: number) => ({ usedPercent: 40, resetsAt: NOW + 3_600_000, asOf });

  it('is current for 15 minutes after a confirmed reading, then stale', () => {
    expect(isStale(w(NOW - 60_000), NOW)).toBe(false);
    expect(ageNote(w(NOW - 60_000), NOW)).toBe('');
    expect(isStale(w(NOW - STALE_AFTER_MS - 1), NOW)).toBe(true);
    expect(ageNote(w(NOW - 25 * 60_000), NOW)).toContain('25m ago');
  });

  it('says so when the age is unknown', () => {
    expect(isStale(w(0), NOW)).toBe(true);
    expect(ageNote(w(0), NOW)).toContain('age unknown');
  });
});

describe('history labels', () => {
  it('names today and yesterday, and counts turns in words', () => {
    const now = new Date(2026, 11, 24, 15).getTime();
    expect(dayLabel('2026-12-24', now)).toBe('Today');
    expect(dayLabel('2026-12-23', now)).toBe('Yesterday');
    expect(dayLabel('2026-12-01', now)).not.toMatch(/Today|Yesterday/);
    expect([turnsLabel(1), turnsLabel(3)]).toEqual(['1 turn', '3 turns']);
  });
});
