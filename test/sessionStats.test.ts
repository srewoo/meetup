import { describe, expect, it } from 'vitest';
import { usageBody } from '../src/hook/usageBody';
import { SessionStore } from '../src/main/sessionStore';
import { cacheLong, cacheShort, fmtCost, fmtDuration, fmtLines, spendAmount } from '../src/renderer/views/format';
import { toStats, type SessionStats } from '../src/shared/sessionStats';
import { usageReportSchema } from '../src/shared/usage';

// Per-session facts from the status line: extraction (statusline.js), the
// /usage schema, the store, and the text the widget shows.

const NOW = 1_800_000_000_000;
const statusLine = {
  session_id: 'cli-1',
  session_name: 'auth refactor',
  cwd: '/Users/me/secret-project',
  transcript_path: '/Users/me/.claude/projects/x.jsonl',
  workspace: { current_dir: '/Users/me/secret-project', project_dir: '/Users/me/secret-project', git_worktree: 'feature-xyz' },
  cost: { total_cost_usd: 0.4213, total_duration_ms: 725_000, total_api_duration_ms: 130_000, total_lines_added: 156, total_lines_removed: 23 },
  prompt_cache: { warm: true, expires_at: Math.floor((NOW + 240_000) / 1000), hit_ratio: 0.9 },
  effort: { level: 'high' },
  fast_mode: true,
  thinking: { enabled: true },
  pr: { number: 1234, url: 'https://github.com/acme/app/pull/1234', review_state: 'pending' },
  agent: { name: 'security-reviewer' },
};

const relay = (input: unknown) => usageReportSchema.parse(JSON.parse(usageBody(JSON.stringify(input)) ?? 'null'));

describe('stats extraction (statusline.js)', () => {
  it('relays the facts and never the paths', () => {
    const body = usageBody(JSON.stringify(statusLine)) ?? '';
    expect(body).not.toContain('/Users/me');
    expect(relay(statusLine).stats).toEqual({
      name: 'auth refactor',
      cost_usd: 0.4213,
      duration_ms: 725_000,
      api_duration_ms: 130_000,
      lines_added: 156,
      lines_removed: 23,
      effort: 'high',
      fast_mode: true,
      thinking: true,
      cache_warm: true,
      cache_expires_at: statusLine.prompt_cache.expires_at,
      pr: { number: 1234, url: 'https://github.com/acme/app/pull/1234', review_state: 'pending' },
      worktree: 'feature-xyz',
      agent: 'security-reviewer',
    });
  });

  it('drops a non-https PR link and wrongly typed fields instead of the whole report', () => {
    const odd = { ...statusLine, pr: { number: 1, url: 'javascript:alert(1)' }, cost: { total_cost_usd: 'lots', total_lines_added: 3 }, effort: { level: 'x y' } };
    const stats = relay(odd).stats;
    expect(stats?.pr).toBeUndefined();
    expect(stats?.cost_usd).toBeUndefined();
    expect(stats?.effort).toBeUndefined();
    expect(stats?.lines_added).toBe(3);
  });

  it('sends nothing per-session without a session id', () => {
    const { session_id: _drop, ...anon } = statusLine;
    expect(usageBody(JSON.stringify(anon))).toBeNull();
  });

  it('a malformed stats block is dropped on its own; the limits still arrive', () => {
    const parsed = usageReportSchema.parse({
      session_id: 's',
      rate_limits: { five_hour: { used_percentage: 5, resets_at: 1_900_000_000 } },
      stats: { cost_usd: -1, pr: { number: 1, url: 'http://insecure' } },
    });
    expect(parsed.stats).toBeUndefined();
    expect(parsed.rate_limits?.five_hour?.used_percentage).toBe(5);
  });
});

describe('SessionStore.setStats', () => {
  const none = (): Promise<null> => Promise.resolve(null);

  it('attaches stats to a known session, renames it, and exposes the PR link', () => {
    const store = new SessionStore(none, none);
    store.apply({ payload: { session_id: 'cli-1', hook_event_name: 'UserPromptSubmit', prompt: 'fix the login bug' }, host: {} });
    expect(store.views()[0]?.title).toBe('fix the login bug');
    store.setStats('cli-1', relay(statusLine).stats ?? {});
    const v = store.views()[0];
    expect(v?.title).toBe('auth refactor');
    expect(v?.stats).toMatchObject({ costUsd: 0.4213, linesAdded: 156, fastMode: true, cacheWarm: true, worktree: 'feature-xyz' });
    expect(v?.stats?.cacheExpiresAt).toBe(statusLine.prompt_cache.expires_at * 1000);
    expect(store.prUrl('cli-1')).toBe('https://github.com/acme/app/pull/1234');
  });

  it('never creates a session, and only notifies on change', () => {
    const store = new SessionStore(none, none);
    store.setStats('ghost', { cost_usd: 1 });
    expect(store.views()).toHaveLength(0);
    expect(store.prUrl('ghost')).toBeNull();
    store.apply({ payload: { session_id: 's', hook_event_name: 'SessionStart' }, host: {} });
    let changes = 0;
    store.onChange(() => changes++);
    store.setStats('s', { cost_usd: 1 });
    store.setStats('s', { cost_usd: 1 });
    expect(changes).toBe(1);
  });
});

describe('fact formatting', () => {
  const stats = (over: Partial<SessionStats> = {}): SessionStats => ({ ...toStats({}), ...over });

  it('formats cost, duration and lines', () => {
    expect([0, 0.004, 0.4213, 12.5, 250.4].map(fmtCost)).toEqual(['$0.00', '<$0.01', '$0.42', '$12.50', '$250']);
    expect([45_000, 725_000, 3_900_000].map(fmtDuration)).toEqual(['45s', '12m', '1h 5m']);
    expect(fmtLines(stats({ linesAdded: 156, linesRemoved: 23 }))).toBe('+156 −23');
    expect(fmtLines(stats())).toBeNull();
  });

  it('counts the prompt cache down and says when it went cold', () => {
    expect(cacheShort(NOW + 240_000, true, NOW)).toBe('cache 4m');
    expect(cacheShort(NOW + 40_000, true, NOW)).toBe('cache 40s');
    expect(cacheShort(NOW - 1, true, NOW)).toBe('cache cold');
    expect(cacheShort(NOW + 240_000, false, NOW)).toBe('cache cold');
    expect(cacheShort(null, true, NOW)).toBe('cache warm');
    expect(cacheLong(NOW - 1, true, NOW)).toMatch(/expired/);
    expect(cacheLong(NOW + 60_000, true, NOW)).toMatch(/warm until/);
  });

  it('describes spend', () => {
    expect(spendAmount(314.12, 500)).toBe('$314 of $500');
    expect(spendAmount(42.5, 100)).toBe('$42.50 of $100');
    expect(spendAmount(3, null)).toBe('$3.00');
    expect(spendAmount(null, 500)).toBeNull();
  });
});
