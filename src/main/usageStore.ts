import type { SpendWindow, UsageReport, UsageView, UsageWindow } from '../shared/usage';
import { loadUsage, saveUsage } from './usageFile';
import { ReportMemory, type Trust } from './usageTrust';

// Latest plan-usage numbers. Limits are per account, not per session, but each
// session only knows the numbers from its own last API response, and an idle
// session still re-renders its status line (and relays those old numbers).
// So "last report wins" would flip the widget back to stale data, and "highest
// wins" (meetUp up to 0.3) could never come back down: when a limit was raised
// or a session sent one bad reading, the ring stayed wrong until the reset.
// Instead the newest *fresh* reading wins (usageTrust.ts): a session that just
// heard from the API replaces the value, up or down. Anything else only fills
// a gap or starts a newer window. A window whose reset time has passed is
// dropped (Claude Code does the same), so the widget never shows a stale 98%.

/** Reset times this close together are the same window (guards rounding jitter). */
const SAME_WINDOW_MS = 60_000;

/** Longest delay setTimeout honours (2^31 - 1 ms); longer ones fire at once. */
const MAX_TIMER_MS = 2_147_483_647;

/** A re-confirmed reading with unchanged numbers only redraws the widget this often. */
const CONFIRM_NOTIFY_MS = 60_000;

/** Which of two snapshots of the same limit to show. */
export function pick<W extends UsageWindow>(current: W | null, incoming: W | null, trust: Trust, now: number): W | null {
  if (!incoming || incoming.resetsAt <= now) return current;
  if (!current || current.resetsAt <= now) return incoming;
  const sameWindow = Math.abs(incoming.resetsAt - current.resetsAt) <= SAME_WINDOW_MS;
  if (!sameWindow) return incoming.resetsAt > current.resetsAt ? incoming : current; // a later reset = a newer window
  if (trust === 'fresh') return incoming;
  // No session id (an old relay): nothing says which is newer, so usage only moves forward.
  if (trust === 'anonymous') return incoming.usedPercent >= current.usedPercent ? incoming : current;
  return current;
}

type Limits = NonNullable<UsageReport['rate_limits']>;
type RawWindow = NonNullable<Limits['five_hour']>;
type RawSpend = NonNullable<Limits['spend_limit']>;

function toWindow(raw: RawWindow | undefined, asOf: number): UsageWindow | null {
  return raw ? { usedPercent: raw.used_percentage, resetsAt: raw.resets_at * 1000, asOf } : null;
}

function toSpend(raw: RawSpend | undefined, asOf: number): SpendWindow | null {
  if (!raw) return null;
  return {
    usedPercent: raw.used_percentage,
    resetsAt: raw.resets_at * 1000,
    asOf,
    usedUsd: raw.used_usd ?? null,
    limitUsd: raw.limit_usd ?? null,
    period: raw.period ?? null,
  };
}

export class UsageStore {
  private fiveHour: UsageWindow | null = null;
  private sevenDay: UsageWindow | null = null;
  private spend: SpendWindow | null = null;
  private readonly listeners = new Set<() => void>();
  private timer: NodeJS.Timeout | null = null;
  private readonly memory = new ReportMemory();
  /** Newest asOf the listeners were told about. */
  private notifiedAsOf = 0;

  /** file: where the last windows are kept across restarts (null = memory only). */
  constructor(
    private readonly now: () => number = Date.now,
    private readonly file: string | null = null,
  ) {
    const saved = file ? loadUsage(file) : null;
    if (!saved) return;
    this.fiveHour = saved.fiveHour;
    this.sevenDay = saved.sevenDay;
    this.spend = saved.spend;
    this.notifiedAsOf = asOfOf(saved.fiveHour, saved.sevenDay, saved.spend);
    this.scheduleReset();
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  apply(report: UsageReport): void {
    const limits = report.rate_limits;
    const trust = this.memory.judge(report);
    const t = this.now();
    // Only a fresh reading knows its own age.
    const at = (kind: keyof typeof trust): number => (trust[kind] === 'fresh' ? t : 0);
    // A report missing a window keeps the last known value until it expires.
    const fiveHour = pick(this.fiveHour, toWindow(limits?.five_hour, at('five_hour')), trust.five_hour, t);
    const sevenDay = pick(this.sevenDay, toWindow(limits?.seven_day, at('seven_day')), trust.seven_day, t);
    const spend = pick(this.spend, toSpend(limits?.spend_limit, at('spend_limit')), trust.spend_limit, t);
    const changed = !(same(fiveHour, this.fiveHour) && same(sevenDay, this.sevenDay) && sameSpend(spend, this.spend));
    const confirmed = asOfOf(fiveHour, sevenDay, spend) - this.notifiedAsOf >= CONFIRM_NOTIFY_MS;
    this.fiveHour = fiveHour;
    this.sevenDay = sevenDay;
    this.spend = spend;
    if (!changed && !confirmed) return;
    this.notifiedAsOf = asOfOf(fiveHour, sevenDay, spend);
    if (this.file) saveUsage(this.file, { fiveHour, sevenDay, spend });
    this.notify();
  }

  /** Stops the reset timer (app quit). */
  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private notify(): void {
    this.scheduleReset();
    for (const l of this.listeners) l();
  }

  /**
   * Wakes at the next reset so the footer drops that window even when every
   * session is idle and no report (or other redraw) would otherwise come.
   */
  private scheduleReset(): void {
    this.dispose();
    const t = this.now();
    const upcoming = [this.fiveHour, this.sevenDay, this.spend]
      .map((w) => w?.resetsAt ?? Infinity)
      .filter((at) => at > t);
    if (upcoming.length === 0) return;
    const at = Math.min(...upcoming);
    const delay = at - t + 1; // +1: view() treats resetsAt itself as still live
    if (delay > MAX_TIMER_MS) {
      // setTimeout overflows past ~24.8 days and fires at once; re-check later.
      this.timer = setTimeout(() => this.scheduleReset(), MAX_TIMER_MS);
    } else {
      this.timer = setTimeout(() => this.notify(), delay);
    }
    this.timer.unref?.();
  }

  /** null when nothing current is known (e.g. a plan without usage limits). */
  view(): UsageView | null {
    const t = this.now();
    const live = <W extends UsageWindow>(w: W | null): W | null => (w && w.resetsAt > t ? w : null);
    const fiveHour = live(this.fiveHour);
    const sevenDay = live(this.sevenDay);
    const spend = live(this.spend);
    return fiveHour || sevenDay || spend ? { fiveHour, sevenDay, spend } : null;
  }
}

/** Newest confirmation time among the windows. */
function asOfOf(...windows: readonly (UsageWindow | null)[]): number {
  return Math.max(0, ...windows.map((w) => w?.asOf ?? 0));
}

/** Same numbers (asOf aside). */
function same(a: UsageWindow | null, b: UsageWindow | null): boolean {
  return a === b || (a !== null && b !== null && a.usedPercent === b.usedPercent && a.resetsAt === b.resetsAt);
}

function sameSpend(a: SpendWindow | null, b: SpendWindow | null): boolean {
  return same(a, b) && a?.usedUsd === b?.usedUsd && a?.limitUsd === b?.limitUsd && a?.period === b?.period;
}
