import { describe, expect, it } from 'vitest';
import { countLabel, headerPulse, pulseClass } from '../src/shared/indicators';
import type { SessionView } from '../src/shared/types';

type S = Pick<SessionView, 'phase' | 'pending'>;
const s = (phase: SessionView['phase'], pending: SessionView['pending'] = null): S => ({ phase, pending });

describe('headerPulse', () => {
  it('is idle with no sessions or only ended ones', () => {
    expect(headerPulse([])).toBe('idle');
    expect(headerPulse([s('ended')])).toBe('idle');
  });

  it('is "needs" (lime) when any agent needs you, even alongside working ones', () => {
    expect(headerPulse([s('working'), s('needs-you')])).toBe('needs');
  });

  it('is "needs" when a prompt is pending on an otherwise working agent', () => {
    expect(headerPulse([s('working', {} as SessionView['pending'])])).toBe('needs');
  });

  it('is a "live" (green, blinking) pulse while agents only work', () => {
    expect(headerPulse([s('working'), s('done')])).toBe('live');
  });

  it('is "quiet" when agents exist but none work or need you', () => {
    expect(headerPulse([s('done'), s('waiting'), s('ended')])).toBe('quiet');
  });

  it('ignores a needs-you phase on an ended session', () => {
    expect(headerPulse([s('ended', {} as SessionView['pending']), s('done')])).toBe('quiet');
  });
});

describe('pulseClass', () => {
  it('prefixes every state so none collides with a component class like .quiet', () => {
    expect(pulseClass('quiet')).toBe('pulse-quiet');
    expect(pulseClass('needs')).toBe('pulse-needs');
  });
});

describe('countLabel', () => {
  it('uses words, not glyphs', () => {
    expect(countLabel(3, 'failed')).toBe('3 failed');
    expect(countLabel(1, 'blocked')).toBe('1 blocked');
  });
});
