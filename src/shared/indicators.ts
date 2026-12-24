import type { SessionView } from './types';

// Pure helpers behind the widget's at-a-glance indicators, kept free of the
// DOM so they are unit-tested directly.

/**
 * Header dot: blinking green while agents work, grey and still when none do
 * (faint when nothing is running at all). Lime, also blinking, only while
 * someone needs you: lime is reserved for that.
 */
export type HeaderPulse = 'needs' | 'live' | 'quiet' | 'idle';

export function headerPulse(sessions: readonly Pick<SessionView, 'phase' | 'pending'>[]): HeaderPulse {
  const active = sessions.filter((s) => s.phase !== 'ended');
  if (active.length === 0) return 'idle';
  if (active.some((s) => s.phase === 'needs-you' || s.pending !== null)) return 'needs';
  if (active.some((s) => s.phase === 'working')) return 'live';
  return 'quiet';
}

/** CSS class for a pulse state; prefixed so it can't collide with component classes. */
export function pulseClass(pulse: HeaderPulse): string {
  return `pulse-${pulse}`;
}

/** Badge text in words ("3 failed"), not bare glyphs (✕ 3) that users read differently. */
export function countLabel(n: number, kind: 'failed' | 'blocked'): string {
  return `${n} ${kind}`;
}
