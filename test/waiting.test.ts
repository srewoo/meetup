import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionStore } from '../src/main/sessionStore';
import { PhaseClock } from '../src/main/sessionParts';
import type { Envelope, HookPayload } from '../src/shared/hookEvent';
import { waitingLevel, waitingShort } from '../src/renderer/views/format';

const ev = (hook_event_name: string, extra: Partial<HookPayload> = {}, id = 's1'): Envelope => ({
  payload: { session_id: id, hook_event_name, cwd: '/tmp/demo', ...extra } as HookPayload,
  host: {},
});

afterEach(() => vi.useRealTimers());

describe('PhaseClock', () => {
  it('starts when the agent starts waiting and keeps counting from needs-you to done', () => {
    let t = 1000;
    const c = new PhaseClock(() => t);
    expect(c.waitingSince('working')).toBeNull();
    t = 2000;
    expect(c.waitingSince('needs-you')).toBe(2000);
    t = 3000;
    expect(c.waitingSince('done')).toBe(2000);
    t = 4000;
    expect(c.waitingSince('working')).toBeNull();
    t = 5000;
    expect(c.waitingSince('done')).toBe(5000);
  });
});

describe('waiting order in the store', () => {
  it('lists the agent that has waited longest first', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    const store = new SessionStore();
    store.apply(ev('UserPromptSubmit', { prompt: 'zeta task' }, 'old'));
    store.apply(ev('UserPromptSubmit', { prompt: 'alpha task' }, 'new'));
    store.views();
    store.apply(ev('Stop', {}, 'old'));
    store.views(); // the clock starts when the widget first shows the phase
    vi.setSystemTime(1_300_000);
    store.apply(ev('Stop', {}, 'new'));
    const views = store.views();
    expect(views.map((v) => v.id)).toEqual(['old', 'new']);
    expect(views[0]?.waitingSince).toBe(1_000_000);
  });
});

describe('waitingShort / waitingLevel', () => {
  it('hides under a minute, then shows minutes and hours with rising urgency', () => {
    expect(waitingShort(0, 59_000)).toBeNull();
    expect(waitingShort(0, 12 * 60_000)).toBe('12m');
    expect(waitingShort(0, 65 * 60_000)).toBe('1h 5m');
    expect(waitingLevel(0, 4 * 60_000)).toBe('');
    expect(waitingLevel(0, 5 * 60_000)).toBe('warn');
    expect(waitingLevel(0, 30 * 60_000)).toBe('crit');
  });
});
