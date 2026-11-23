import { describe, expect, it } from 'vitest';
import { finishMessage, FinishWatch } from '../src/main/finishWatch';
import type { SessionView } from '../src/shared/types';

const v = (phase: SessionView['phase'], pinned = true, id = 's1'): SessionView =>
  ({ id, phase, pinned, title: 'Fix login', project: 'Api', worktree: 'QB-1', status: 'Done — your turn' }) as SessionView;

describe('FinishWatch', () => {
  it('fires once when a pinned agent goes from working to anything else', () => {
    const w = new FinishWatch();
    expect(w.check([v('working')])).toEqual([]);
    expect(w.check([v('done')]).map((x) => x.id)).toEqual(['s1']);
    expect(w.check([v('done')])).toEqual([]);
  });

  it('ignores unpinned agents and agents first seen already finished', () => {
    const w = new FinishWatch();
    w.check([v('working', false), v('done', true, 's2')]);
    expect(w.check([v('done', false), v('done', true, 's2')])).toEqual([]);
  });

  it('forgets sessions that disappeared', () => {
    const w = new FinishWatch();
    w.check([v('working')]);
    w.check([]);
    expect(w.check([v('done')])).toEqual([]);
  });

  it('says where and what happened', () => {
    expect(finishMessage(v('needs-you'))).toEqual({ title: 'Api · QB-1: agent needs you', body: 'Fix login\nDone — your turn' });
  });
});

describe('SessionStore pins', () => {
  it('pins and unpins a known session only', async () => {
    const { SessionStore } = await import('../src/main/sessionStore');
    const store = new SessionStore();
    store.apply({ payload: { session_id: 's1', hook_event_name: 'UserPromptSubmit', prompt: 'go' }, host: {} });
    store.setPinned('nope', true);
    expect(store.hasPinned()).toBe(false);
    store.setPinned('s1', true);
    expect(store.hasPinned()).toBe(true);
    expect(store.views()[0]?.pinned).toBe(true);
    store.setPinned('s1', false);
    expect(store.hasPinned()).toBe(false);
  });
});
