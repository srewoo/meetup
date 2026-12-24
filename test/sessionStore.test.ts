import { describe, expect, it, vi } from 'vitest';
import type { Envelope, HookPayload } from '../src/shared/hookEvent';
import { SessionStore } from '../src/main/sessionStore';

const ev = (p: Partial<HookPayload> & { hook_event_name: string }, id = 's1'): Envelope => ({
  payload: { session_id: id, cwd: '/Users/me/polish', ...p },
  host: { termProgram: 'vscode' },
});

describe('SessionStore', () => {
  it('builds a session view from a prompt and tool calls', () => {
    const store = new SessionStore();
    store.apply(ev({ hook_event_name: 'UserPromptSubmit', prompt: 'Watch videos and render the hook' }));
    store.apply(ev({ hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: '/t/transcript.md' }, tool_use_id: 't1' }));
    const [v] = store.views();
    expect(v?.project).toBe('Polish');
    expect(v?.title).toBe('Watch videos and render the hook');
    expect(v?.status).toBe('Reading transcript.md');
    expect(v?.phase).toBe('working');
    expect(v?.steps[0]).toMatchObject({ label: 'Read transcript.md', status: 'running' });

    store.apply(ev({ hook_event_name: 'PostToolUse', tool_name: 'Read', tool_use_id: 't1' }));
    expect(store.views()[0]?.steps[0]?.status).toBe('done');
  });

  it('captures the last Bash command and its last output line', () => {
    const store = new SessionStore();
    store.apply(ev({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'npm test' }, tool_use_id: 'b' }));
    store.apply(ev({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'b', tool_response: { stdout: 'a\nb\n12 passed\n' } }));
    expect(store.views()[0]?.terminal).toEqual({ command: 'npm test', output: '12 passed' });
  });

  it('shows task progress instead of raw steps when tasks exist', () => {
    const store = new SessionStore();
    store.apply(ev({ hook_event_name: 'PreToolUse', tool_name: 'TaskCreate', tool_input: { subject: 'Draft', activeForm: 'Drafting' } }));
    store.apply(ev({ hook_event_name: 'PreToolUse', tool_name: 'TaskUpdate', tool_input: { taskId: '1', status: 'in_progress' } }));
    const v = store.views()[0];
    expect(v).toMatchObject({ progressDone: 0, progressTotal: 1, progressLabel: 'Drafting' });
    expect(v?.steps[0]).toMatchObject({ label: 'Drafting', status: 'running' });
  });

  it('moves through done and ended, then prunes ended sessions', () => {
    const store = new SessionStore();
    store.apply(ev({ hook_event_name: 'Stop' }));
    expect(store.views()[0]?.phase).toBe('done');
    store.apply(ev({ hook_event_name: 'SessionEnd', reason: 'other' }));
    expect(store.views()[0]?.phase).toBe('ended');
    store.prune(Date.now() + 3 * 60_000);
    expect(store.views()).toHaveLength(0);
  });

  it('exposes every accepted payload to event listeners', () => {
    const store = new SessionStore();
    const seen = vi.fn();
    store.onEvent(seen);
    store.apply(ev({ hook_event_name: 'Stop' }));
    expect(seen).toHaveBeenCalledWith(expect.objectContaining({ session_id: 's1', hook_event_name: 'Stop' }));
  });

  it('markIgnored drops the pending prompt and sends the user to VS Code', () => {
    const store = new SessionStore();
    store.apply(ev({ hook_event_name: 'Stop' }));
    store.setPending('s1', { kind: 'permission', id: 'p', toolName: 'Bash', summary: '', always: null, expiresAt: 0 });
    store.markIgnored('s1', 'permission');
    const v = store.views()[0];
    expect(v?.pending).toBeNull();
    expect(v?.phase).toBe('needs-you');
    expect(v?.status).toBe('Claude Code ignored your decision — use VS Code');
    expect(() => store.markIgnored('nope', 'reply')).not.toThrow();
  });

  it('does not resurrect a crossed-off session on a late SessionEnd', () => {
    const store = new SessionStore();
    store.apply(ev({ hook_event_name: 'Stop' }));
    store.dismiss('s1');
    store.apply(ev({ hook_event_name: 'SessionEnd' }));
    expect(store.views()).toHaveLength(0);
  });

  it('notifies listeners and bounds the number of sessions', () => {
    const store = new SessionStore();
    const listener = vi.fn();
    store.onChange(listener);
    for (let i = 0; i < 60; i++) store.apply(ev({ hook_event_name: 'SessionStart' }, `s${i}`));
    expect(listener).toHaveBeenCalledTimes(60);
    expect(store.views().length).toBeLessThanOrEqual(50);
  });

  it('gives every live agent a distinct colour and reuses freed ones', () => {
    const store = new SessionStore();
    for (const id of ['a', 'b', 'c']) store.apply(ev({ hook_event_name: 'SessionStart' }, id));
    const colors = (): number[] => store.views().map((v) => v.colorIndex).sort();
    expect(colors()).toEqual([0, 1, 2]);
    store.dismiss('b');
    store.apply(ev({ hook_event_name: 'SessionStart' }, 'd'));
    expect(store.views().find((v) => v.id === 'd')?.colorIndex).toBe(1);
  });

  it('exposes jump location only for sessions with a cwd', () => {
    const store = new SessionStore();
    store.apply({ payload: { session_id: 'x', hook_event_name: 'SessionStart' }, host: {} });
    expect(store.location('x')).toBeNull();
    store.apply(ev({ hook_event_name: 'SessionStart' }));
    expect(store.location('s1')).toEqual({ cwd: '/Users/me/polish', host: { termProgram: 'vscode' } });
  });
});
