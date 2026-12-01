import type { SessionStats } from '../../shared/sessionStats';
import type { PermissionMode } from '../../shared/types';

// Pure text for the per-session facts (no DOM, so it is unit-tested directly).

export function fmtCost(usd: number): string {
  if (usd > 0 && usd < 0.01) return '<$0.01';
  return usd < 100 ? `$${usd.toFixed(2)}` : `$${Math.round(usd)}`;
}

export function fmtDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

/** "+156 −23", or null when nothing changed. */
export function fmtLines(st: SessionStats): string | null {
  const add = st.linesAdded ?? 0;
  const del = st.linesRemoved ?? 0;
  return add + del > 0 ? `+${add} −${del}` : null;
}

const clock = (ms: number): string => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** Short countdown, e.g. "cache 4m" / "cache 40s" / "cache cold". */
export function cacheShort(expiresAt: number | null, warm: boolean, now: number): string {
  if (!warm) return 'cache cold';
  if (expiresAt === null) return 'cache warm';
  const left = Math.ceil((expiresAt - now) / 1000);
  if (left <= 0) return 'cache cold';
  return left < 60 ? `cache ${left}s` : `cache ${Math.ceil(left / 60)}m`;
}

export function cacheLong(expiresAt: number | null, warm: boolean, now: number): string {
  const cold = !warm || (expiresAt !== null && expiresAt <= now);
  if (cold) return 'Prompt cache has expired: the next message re-sends the whole context at full price';
  const until = expiresAt !== null ? ` until ${clock(expiresAt)}` : '';
  return `Prompt cache is warm${until}: replying before then costs much less`;
}

export interface ModeInfo {
  readonly short: string;
  readonly long: string;
  readonly level: 'info' | 'warn' | 'crit';
}

export const MODES: Readonly<Record<PermissionMode, ModeInfo>> = {
  plan: { short: 'Plan', long: 'Plan mode: Claude plans but does not edit or run anything', level: 'info' },
  dontAsk: { short: 'No asks', long: 'Don’t-ask mode: anything not pre-approved is denied without asking', level: 'info' },
  acceptEdits: { short: 'Auto-edit', long: 'Accept-edits mode: file edits happen without asking', level: 'warn' },
  auto: { short: 'Auto', long: 'Auto mode: a classifier approves actions instead of you', level: 'warn' },
  bypassPermissions: { short: 'Bypass', long: 'Bypass mode: every action runs without asking', level: 'crit' },
};

/** Spend reset: a date ("Mar 1"), since spend periods run for weeks. */
export function spendReset(resetsAt: number): string {
  return new Date(resetsAt).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

/** "$314 of $500", or null without dollar amounts. */
export function spendAmount(usedUsd: number | null, limitUsd: number | null): string | null {
  if (usedUsd === null) return null;
  return limitUsd !== null ? `${fmtCost(usedUsd)} of ${fmtCost(limitUsd)}` : fmtCost(usedUsd);
}

/** Amber once a waiting agent has sat for 5 minutes, red after 30. */
export const WAIT_WARN_MS = 5 * 60_000;
export const WAIT_CRIT_MS = 30 * 60_000;

/** "12m" / "1h 5m" an agent has waited on the user; null under a minute. */
export function waitingShort(since: number, now: number): string | null {
  const ms = now - since;
  return ms < 60_000 ? null : fmtDuration(ms);
}

export function waitingLevel(since: number, now: number): '' | 'warn' | 'crit' {
  const ms = now - since;
  return ms >= WAIT_CRIT_MS ? 'crit' : ms >= WAIT_WARN_MS ? 'warn' : '';
}

/** A working agent with no hook or transcript activity this long may be stuck. */
export const QUIET_AFTER_MS = 10 * 60_000;

/** "quiet 12m" once a working agent has shown no activity for 10 minutes; else null. */
export function quietShort(since: number, now: number): string | null {
  const ms = now - since;
  return ms < QUIET_AFTER_MS ? null : `quiet ${fmtDuration(ms)}`;
}
