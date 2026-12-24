import { describe, expect, it, vi } from 'vitest';
import { UsageStore } from '../src/main/usageStore';
import { usageBody } from '../src/hook/usageBody';
import { usageReportSchema } from '../src/shared/usage';
import { levelOf } from '../src/renderer/ring';

const NOW = 1_800_000_000_000;
const sec = (ms: number): number => Math.floor(ms / 1000);
const report = (five?: number, seven?: number) => ({
  rate_limits: {
    ...(five !== undefined ? { five_hour: { used_percentage: five, resets_at: sec(NOW + 3_600_000) } } : {}),
    ...(seven !== undefined ? { seven_day: { used_percentage: seven, resets_at: sec(NOW + 86_400_000) } } : {}),
  },
});

describe('UsageStore', () => {
  it('is empty until a report arrives', () => {
    expect(new UsageStore(() => NOW).view()).toBeNull();
  });

  it('keeps the latest windows and converts reset times to ms', () => {
    const store = new UsageStore(() => NOW);
    store.apply(report(86, 22));
    expect(store.view()).toEqual({
      fiveHour: { usedPercent: 86, resetsAt: sec(NOW + 3_600_000) * 1000, asOf: 0 },
      sevenDay: { usedPercent: 22, resetsAt: sec(NOW + 86_400_000) * 1000, asOf: 0 },
      spend: null,
    });
  });

  it('keeps the spend cap (API / Enterprise plans) even with no 5-hour or weekly window', () => {
    const store = new UsageStore(() => NOW);
    const spend_limit = { used_percentage: 62.8, resets_at: sec(NOW + 20 * 86_400_000), used_usd: 314.12, limit_usd: 500, period: 'monthly' };
    store.apply({ rate_limits: { spend_limit } });
    expect(store.view()).toEqual({
      fiveHour: null,
      sevenDay: null,
      spend: { usedPercent: 62.8, resetsAt: spend_limit.resets_at * 1000, asOf: 0, usedUsd: 314.12, limitUsd: 500, period: 'monthly' },
    });
  });

  it('keeps a window a later report omits, and only notifies on change', () => {
    const store = new UsageStore(() => NOW);
    const listener = vi.fn();
    store.onChange(listener);
    store.apply(report(10, 20));
    store.apply(report(10));
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.view()?.sevenDay?.usedPercent).toBe(20);
  });

  it('ignores a stale snapshot replayed by an idle session in the same window', () => {
    const store = new UsageStore(() => NOW);
    store.apply(report(40, 30)); // active session, fresh numbers
    store.apply(report(12, 21)); // idle session re-renders its old status line
    expect(store.view()).toMatchObject({ fiveHour: { usedPercent: 40 }, sevenDay: { usedPercent: 30 } });
  });

  it('takes the newer window after a reset, and ignores replays of the old one', () => {
    const store = new UsageStore(() => NOW);
    const at = (pct: number, resetMs: number) => ({ rate_limits: { five_hour: { used_percentage: pct, resets_at: sec(resetMs) } } });
    store.apply(at(95, NOW + 60_000)); // old window, about to reset
    store.apply(at(3, NOW + 5 * 3_600_000)); // new window after reset
    store.apply(at(95, NOW + 60_000)); // idle session replays the old window
    expect(store.view()?.fiveHour?.usedPercent).toBe(3);
  });

  it('notifies when a window resets, even with no new report', () => {
    vi.useFakeTimers({ now: NOW });
    try {
      const store = new UsageStore();
      const listener = vi.fn();
      store.onChange(listener);
      store.apply(report(50, 60));
      listener.mockClear();
      vi.advanceTimersByTime(3_600_000 + 1_000); // past the 5-hour reset
      expect(listener).toHaveBeenCalledTimes(1);
      expect(store.view()).toMatchObject({ fiveHour: null, sevenDay: { usedPercent: 60 } });
      vi.advanceTimersByTime(86_400_000); // past the weekly reset
      expect(listener).toHaveBeenCalledTimes(2);
      expect(store.view()).toBeNull();
      store.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not fire early for a reset beyond the setTimeout limit (monthly spend cap)', () => {
    vi.useFakeTimers({ now: NOW });
    try {
      const store = new UsageStore();
      const listener = vi.fn();
      store.onChange(listener);
      const resets_at = sec(NOW + 30 * 86_400_000);
      store.apply({ rate_limits: { spend_limit: { used_percentage: 10, resets_at } } });
      listener.mockClear();
      vi.advanceTimersByTime(25 * 86_400_000); // past the ~24.8-day timer cap
      expect(listener).not.toHaveBeenCalled();
      vi.advanceTimersByTime(5 * 86_400_000 + 1_000);
      expect(listener).toHaveBeenCalledTimes(1);
      store.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('drops windows whose reset time has passed', () => {
    let now = NOW;
    const store = new UsageStore(() => now);
    store.apply(report(50, 60));
    now = NOW + 2 * 3_600_000; // 5-hour window reset, weekly still live
    expect(store.view()).toMatchObject({ fiveHour: null, sevenDay: { usedPercent: 60 } });
    now = NOW + 2 * 86_400_000;
    expect(store.view()).toBeNull();
  });
});

describe('usageBody (status-line relay)', () => {
  it('forwards only the usage windows, nothing else from the status line', () => {
    const raw = JSON.stringify({ cwd: '/secret', transcript_path: '/x', cost: { total_cost_usd: 1 }, ...report(86, 22) });
    const body = usageBody(raw);
    expect(body).not.toContain('secret');
    expect(usageReportSchema.parse(JSON.parse(body ?? 'null'))).toEqual(report(86, 22));
  });

  it('forwards the spend cap and drops a malformed one without losing the other windows', () => {
    const spend_limit = { used_percentage: 40, resets_at: sec(NOW + 86_400_000), used_usd: 200, limit_usd: 500, period: 'monthly' };
    const ok = usageReportSchema.parse(JSON.parse(usageBody(JSON.stringify({ rate_limits: { spend_limit } })) ?? 'null'));
    expect(ok.rate_limits?.spend_limit).toEqual(spend_limit);
    const bad = usageReportSchema.parse({ ...report(10), rate_limits: { ...report(10).rate_limits, spend_limit: { used_percentage: 'x' } } });
    expect(bad.rate_limits?.five_hour?.used_percentage).toBe(10);
    expect(bad.rate_limits?.spend_limit).toBeUndefined();
  });

  it('sends nothing when Claude Code has no limits (other plans, before first response)', () => {
    expect(usageBody(JSON.stringify({ model: {} }))).toBeNull();
    expect(usageBody(JSON.stringify({ rate_limits: {} }))).toBeNull();
    expect(usageBody('not json')).toBeNull();
  });
});

describe('levelOf', () => {
  it('turns amber at 75% and red at 90%', () => {
    expect([0, 74, 75, 89, 90, 120].map((p) => levelOf(p))).toEqual(['ok', 'ok', 'warn', 'warn', 'crit', 'crit']);
  });
});

describe('UsageStore: newest fresh reading wins', () => {
  const WEEK_RESET = sec(NOW + 2 * 86_400_000);
  const from = (session_id: string, seven: number, apiMs: number) => ({
    session_id,
    rate_limits: { seven_day: { used_percentage: seven, resets_at: WEEK_RESET } },
    stats: { api_duration_ms: apiMs },
  });

  it('comes back down when a session that just heard from the API reports less (89% stuck until the reset)', () => {
    let now = NOW;
    const store = new UsageStore(() => now);
    store.apply(from('a', 89, 1_000));
    expect(store.view()?.sevenDay?.usedPercent).toBe(89);
    store.apply(from('b', 17, 500)); // b's first report: its age is unknown
    expect(store.view()?.sevenDay?.usedPercent).toBe(89);
    now += 5_000;
    store.apply(from('b', 17, 900)); // b made an API call since → its 17% is current
    expect(store.view()?.sevenDay).toEqual({ usedPercent: 17, resetsAt: WEEK_RESET * 1000, asOf: now });
  });

  it('ignores an idle session re-sending old numbers, higher or lower', () => {
    const store = new UsageStore(() => NOW);
    store.apply(from('a', 10, 100));
    store.apply(from('a', 40, 200)); // fresh
    store.apply(from('idle', 70, 100));
    store.apply(from('idle', 70, 100)); // unchanged, no API time: still unverified
    store.apply(from('idle2', 5, 100));
    expect(store.view()?.sevenDay?.usedPercent).toBe(40);
  });

  it('treats changed numbers from the same session as fresh even without stats', () => {
    const store = new UsageStore(() => NOW);
    const plain = (seven: number) => ({ session_id: 'a', rate_limits: { seven_day: { used_percentage: seven, resets_at: WEEK_RESET } } });
    store.apply(plain(50));
    store.apply(plain(20));
    expect(store.view()?.sevenDay?.usedPercent).toBe(20);
  });

  it('records when a reading was confirmed, and re-notifies at most once a minute for unchanged numbers', () => {
    let now = NOW;
    const store = new UsageStore(() => now);
    const changes = vi.fn();
    store.onChange(changes);
    store.apply(from('a', 30, 100));
    expect(store.view()?.sevenDay?.asOf).toBe(0); // first report: age unknown
    now += 1_000;
    store.apply(from('a', 30, 200));
    expect(store.view()?.sevenDay?.asOf).toBe(now);
    const calls = changes.mock.calls.length;
    now += 10_000;
    store.apply(from('a', 30, 300));
    expect(changes.mock.calls.length).toBe(calls); // same numbers, confirmed 10 s later: no redraw
    now += 60_000;
    store.apply(from('a', 30, 400));
    expect(changes.mock.calls.length).toBe(calls + 1);
    expect(store.view()?.sevenDay?.asOf).toBe(now);
  });

  it('never takes a window that has already reset', () => {
    const store = new UsageStore(() => NOW);
    store.apply({ session_id: 'a', rate_limits: { five_hour: { used_percentage: 99, resets_at: sec(NOW - 60_000) } } });
    expect(store.view()).toBeNull();
  });
});
