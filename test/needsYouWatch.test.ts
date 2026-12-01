import { describe, expect, it } from 'vitest';
import { NeedsYouWatch, needsYouMessage } from '../src/main/finishWatch';
import type { SessionPhase, SessionView } from '../src/shared/types';

const v = (id: string, phase: SessionPhase): SessionView =>
  ({ id, phase, project: 'Polish', worktree: null, title: 'Fix login', status: 'Needs permission · Bash' }) as SessionView;

describe('NeedsYouWatch', () => {
  it('fires once when an agent starts needing the user', () => {
    const w = new NeedsYouWatch();
    expect(w.check([v('a', 'working')])).toEqual([]);
    expect(w.check([v('a', 'needs-you')]).map((s) => s.id)).toEqual(['a']);
    expect(w.check([v('a', 'needs-you')])).toEqual([]);
    w.check([v('a', 'working')]);
    expect(w.check([v('a', 'needs-you')])).toHaveLength(1);
  });

  it('does not fire for a session seen for the first time', () => {
    const w = new NeedsYouWatch();
    expect(w.check([v('a', 'needs-you')])).toEqual([]);
  });

  it('forgets dismissed sessions', () => {
    const w = new NeedsYouWatch();
    w.check([v('a', 'working')]);
    w.check([]);
    expect(w.check([v('a', 'needs-you')])).toEqual([]);
  });

  it('words one or several agents', () => {
    expect(needsYouMessage([v('a', 'needs-you')]).title).toBe('Polish: agent needs you');
    expect(needsYouMessage([v('a', 'needs-you'), v('b', 'needs-you')]).title).toBe('2 agents need you');
  });
});
