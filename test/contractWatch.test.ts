import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ContractWatch } from '../src/main/contractWatch';
import type { HookPayload } from '../src/shared/hookEvent';

const ev = (hook_event_name: string, extra: Partial<HookPayload> = {}): HookPayload => ({ session_id: 's1', hook_event_name, ...extra });

describe('ContractWatch', () => {
  const ignored = vi.fn();
  let watch: ContractWatch;
  beforeEach(() => {
    vi.useFakeTimers();
    ignored.mockClear();
    watch = new ContractWatch(ignored, { permission: 1000, answer: 2000, reply: 3000 });
  });
  afterEach(() => {
    watch.dispose();
    vi.useRealTimers();
  });

  it('permission: VS Code showing its own dialog means the decision was ignored', () => {
    watch.expect('s1', 'permission');
    watch.onEvent(ev('Notification', { notification_type: 'permission_prompt' }));
    expect(ignored).toHaveBeenCalledWith('s1', 'permission');
  });

  it('permission: the tool running satisfies it, and a timeout is silent', () => {
    watch.expect('s1', 'permission');
    watch.onEvent(ev('PostToolUse', { tool_name: 'Bash' }));
    vi.advanceTimersByTime(5000);
    expect(ignored).not.toHaveBeenCalled();
    watch.expect('s1', 'permission');
    vi.advanceTimersByTime(5000);
    expect(ignored).not.toHaveBeenCalled();
  });

  it('answer: PostToolUse for the question satisfies; silence times out as ignored', () => {
    watch.expect('s1', 'answer');
    watch.onEvent(ev('PostToolUse', { tool_name: 'AskUserQuestion' }));
    vi.advanceTimersByTime(5000);
    expect(ignored).not.toHaveBeenCalled();
    watch.expect('s1', 'answer');
    vi.advanceTimersByTime(2001);
    expect(ignored).toHaveBeenCalledWith('s1', 'answer');
  });

  it('reply: Claude going idle means the reply never reached it', () => {
    watch.expect('s1', 'reply');
    watch.onEvent(ev('Notification', { notification_type: 'idle_prompt' }));
    expect(ignored).toHaveBeenCalledWith('s1', 'reply');
    expect(ignored).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5000);
    expect(ignored).toHaveBeenCalledTimes(1); // timer was cleared
  });

  it('ignores other sessions and other notification types', () => {
    watch.expect('s1', 'reply');
    watch.onEvent(ev('Notification', { notification_type: 'idle_prompt', session_id: 's2' }));
    watch.onEvent(ev('Notification', { notification_type: 'other' }));
    expect(ignored).not.toHaveBeenCalled();
    watch.onEvent(ev('PreToolUse', { tool_name: 'Read' }));
    vi.advanceTimersByTime(5000);
    expect(ignored).not.toHaveBeenCalled();
  });

  it('a new expectation replaces the previous one for the session', () => {
    watch.expect('s1', 'answer');
    watch.expect('s1', 'reply');
    vi.advanceTimersByTime(2500);
    expect(ignored).not.toHaveBeenCalled();
    vi.advanceTimersByTime(600);
    expect(ignored).toHaveBeenCalledWith('s1', 'reply');
  });
});
