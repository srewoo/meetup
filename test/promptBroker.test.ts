import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Envelope } from '../src/shared/hookEvent';
import { ASKED_IN_VSCODE, PromptBroker } from '../src/main/promptBroker';
import { SessionStore } from '../src/main/sessionStore';

const permission: Envelope = {
  payload: { session_id: 's1', hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'rm -rf build' }, cwd: '/p' },
  host: {},
};
const question: Envelope = {
  payload: {
    session_id: 's1',
    hook_event_name: 'PreToolUse',
    tool_name: 'AskUserQuestion',
    tool_input: { questions: [{ question: 'Which?', header: 'H', options: [{ label: 'A', description: '' }] }] },
  },
  host: {},
};

function pendingId(store: SessionStore): string {
  const p = store.views()[0]?.pending;
  if (!p) throw new Error('no pending prompt');
  return p.id;
}

describe('PromptBroker', () => {
  let store: SessionStore;
  let broker: PromptBroker;
  beforeEach(() => {
    vi.useFakeTimers();
    store = new SessionStore();
    broker = new PromptBroker(store, 60_000);
  });
  afterEach(() => vi.useRealTimers());

  it('holds a permission until the user allows it, then clears it', async () => {
    const reply = broker.request(permission, new AbortController().signal);
    const view = store.views()[0];
    expect(view?.pending).toMatchObject({ kind: 'permission', toolName: 'Bash', summary: 'rm -rf build' });
    expect(view?.phase).toBe('needs-you');
    expect(broker.resolve('s1', pendingId(store), { kind: 'allow' })).toBe(true);
    await expect(reply).resolves.toEqual({ resolution: 'allow' });
    expect(store.views()[0]?.pending).toBeNull();
    expect(store.views()[0]?.status).toBe('Allowed ✓');
  });

  it('hands off to VS Code when the hold window expires', async () => {
    const reply = broker.request(permission, new AbortController().signal);
    vi.advanceTimersByTime(60_001);
    await expect(reply).resolves.toEqual({ resolution: 'handoff' });
    expect(store.views()[0]?.pending).toBeNull();
  });

  it('releases when the hook connection drops', async () => {
    const abort = new AbortController();
    const reply = broker.request(permission, abort.signal);
    abort.abort();
    await expect(reply).resolves.toEqual({ resolution: 'handoff' });
  });

  it('answers questions and rejects mismatched or foreign resolutions', async () => {
    const reply = broker.request(question, new AbortController().signal);
    const id = pendingId(store);
    expect(broker.resolve('other-session', id, { kind: 'answer', answers: { Which: 'A' } })).toBe(false);
    expect(broker.resolve('s1', id, { kind: 'allow' })).toBe(false); // allow is not valid for a question
    expect(broker.resolve('s1', id, { kind: 'answer', answers: { 'Which?': 'A' } })).toBe(true);
    await expect(reply).resolves.toEqual({ resolution: 'answer', answers: { 'Which?': 'A' } });
  });

  it('hands off immediately on a malformed AskUserQuestion input', async () => {
    const bad: Envelope = { ...question, payload: { ...question.payload, tool_input: { questions: 'nope' } } };
    await expect(broker.request(bad, new AbortController().signal)).resolves.toEqual({ resolution: 'handoff' });
    expect(store.views()[0]?.pending).toBeNull();
  });

  it('reports real decisions (never handoffs) through onDecision', async () => {
    const onDecision = vi.fn();
    const b = new PromptBroker(store, { holdMs: 60_000, replyHoldMs: 60_000, replyEnabled: () => true, onDecision });
    const first = b.request(permission, new AbortController().signal);
    b.resolve('s1', pendingId(store), { kind: 'allow' });
    await first;
    expect(onDecision).toHaveBeenCalledWith('s1', { resolution: 'allow' });
    const second = b.request(permission, new AbortController().signal);
    b.resolve('s1', pendingId(store), { kind: 'handoff' });
    await second;
    expect(onDecision).toHaveBeenCalledTimes(1);
  });

  it('sends prompts straight to VS Code when nobody is watching the widget', async () => {
    let watching = false;
    const b = new PromptBroker(store, { holdMs: 60_000, replyHoldMs: 60_000, replyEnabled: () => true, isWatching: () => watching });
    await expect(b.request(permission, new AbortController().signal)).resolves.toEqual({ resolution: 'handoff' });
    expect(store.views()[0]?.pending).toBeNull();
    expect(store.views()[0]?.status).toBe(ASKED_IN_VSCODE);
    watching = true;
    const held = b.request(permission, new AbortController().signal);
    expect(store.views()[0]?.pending?.kind).toBe('permission');
    b.releaseAll();
    await held;
  });

  it('reads the hold length on every prompt', async () => {
    let holdMs = 60_000;
    const b = new PromptBroker(store, { holdMs: () => holdMs, replyHoldMs: 60_000, replyEnabled: () => true });
    holdMs = 10_000;
    const reply = b.request(permission, new AbortController().signal);
    vi.advanceTimersByTime(10_001);
    await expect(reply).resolves.toEqual({ resolution: 'handoff' });
  });

  it('releaseAll hands every held prompt back', async () => {
    const a = broker.request(permission, new AbortController().signal);
    broker.releaseAll();
    await expect(a).resolves.toEqual({ resolution: 'handoff' });
  });
});
