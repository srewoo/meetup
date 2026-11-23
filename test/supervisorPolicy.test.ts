import { describe, expect, it } from 'vitest';
import { CRASH_WINDOW_MS, decide, MAX_CRASHES, RESTART_DELAY_MS } from '../src/supervisor/policy';

const NOW = 1_800_000_000_000;

describe('supervisor policy', () => {
  it('stays stopped after a clean exit (Quit, or meetUp was already running)', () => {
    expect(decide(0, [], NOW)).toEqual({ kind: 'stop' });
  });

  it('restarts after a crash or a kill', () => {
    expect(decide(1, [], NOW)).toEqual({ kind: 'restart', delayMs: RESTART_DELAY_MS });
    expect(decide(null, [], NOW)).toEqual({ kind: 'restart', delayMs: RESTART_DELAY_MS });
  });

  it(`gives up on the ${MAX_CRASHES}th crash inside the window`, () => {
    const recent = Array.from({ length: MAX_CRASHES - 1 }, (_, i) => NOW - i * 1000);
    expect(decide(1, recent, NOW)).toEqual({ kind: 'give-up' });
  });

  it('forgets crashes older than the window', () => {
    const old = Array.from({ length: 10 }, () => NOW - CRASH_WINDOW_MS - 1);
    expect(decide(1, old, NOW).kind).toBe('restart');
  });
});
