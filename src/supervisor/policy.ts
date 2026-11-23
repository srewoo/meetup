// When the supervisor restarts meetUp (pure, unit-tested).
// - Exit code 0 is a deliberate stop (Quit, or a second copy that found meetUp
//   already running): stay stopped, like launchd's KeepAlive.SuccessfulExit=false.
// - Anything else is a crash: restart after a short pause, but give up after
//   too many crashes in a row so a broken install can't spin forever.

export const RESTART_DELAY_MS = 3_000;
export const CRASH_WINDOW_MS = 10 * 60_000;
export const MAX_CRASHES = 5;

export type Decision = { readonly kind: 'stop' } | { readonly kind: 'restart'; readonly delayMs: number } | { readonly kind: 'give-up' };

/**
 * @param code exit code, or null when the process was killed by a signal
 * @param recentCrashes epoch ms of earlier crashes (any age; old ones are ignored)
 */
export function decide(code: number | null, recentCrashes: readonly number[], now: number): Decision {
  if (code === 0) return { kind: 'stop' };
  const inWindow = recentCrashes.filter((t) => now - t < CRASH_WINDOW_MS).length + 1; // + this crash
  return inWindow >= MAX_CRASHES ? { kind: 'give-up' } : { kind: 'restart', delayMs: RESTART_DELAY_MS };
}
