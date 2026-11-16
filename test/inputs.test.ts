import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { permissionOutput, questionOutput, replyOutput } from '../src/hook/decision';
import { modeFor } from '../src/hook/mode';
import { PromptBroker } from '../src/main/promptBroker';
import { SessionStore } from '../src/main/sessionStore';
import type { Envelope } from '../src/shared/hookEvent';

const stop = (extra: Record<string, unknown> = {}): Envelope => ({
  payload: { session_id: 's1', hook_event_name: 'Stop', cwd: '/p', last_assistant_message: 'All tests pass.', ...extra },
  host: {},
});
const permission: Envelope = {
  payload: { session_id: 's1', hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'npm i' } },
  host: {},
};

describe('hook outputs for typed input', () => {
  it('deny with a note passes the note to Claude', () => {
    const out = permissionOutput({ resolution: 'deny', message: 'use pnpm instead' }) as { hookSpecificOutput: { decision: { message: string } } };
    expect(out.hookSpecificOutput.decision.message).toContain('use pnpm instead');
  });

  it('a typed answer goes through updatedInput.answers like a picked one', () => {
    const input = { questions: [{ question: 'Fruit?', options: [] }] };
    const out = questionOutput({ resolution: 'answer', answers: { 'Fruit?': 'Mango, typed' } }, input) as {
      hookSpecificOutput: { updatedInput: { answers: Record<string, string> } };
    };
    expect(out.hookSpecificOutput.updatedInput.answers).toEqual({ 'Fruit?': 'Mango, typed' });
  });

  it('a reply blocks the stop with the user text as the reason', () => {
    const out = replyOutput({ resolution: 'reply', message: 'now add tests' }) as { decision: string; reason: string };
    expect(out.decision).toBe('block');
    expect(out.reason).toContain('now add tests');
  });

  it('no reply (Done / timeout / blank) lets the agent stop normally', () => {
    expect(replyOutput({ resolution: 'handoff' })).toBeNull();
    expect(replyOutput({ resolution: 'reply', message: '   ' })).toBeNull();
  });
});

describe('modeFor', () => {
  it('holds Stop only for interactive main-agent sessions', () => {
    const p = { hook_event_name: 'Stop' };
    expect(modeFor(p, {})).toBe('reply');
    expect(modeFor(p, { entrypoint: 'cli' })).toBe('reply');
    expect(modeFor(p, { entrypoint: 'sdk-cli' })).toBe('event'); // claude -p
    expect(modeFor({ ...p, agent_id: 'a1' }, {})).toBe('event');
  });
});

describe('PromptBroker reply box', () => {
  let store: SessionStore;
  let enabled: boolean;
  let broker: PromptBroker;
  beforeEach(() => {
    vi.useFakeTimers();
    store = new SessionStore(() => Promise.resolve(null));
    enabled = true;
    broker = new PromptBroker(store, { holdMs: 60_000, replyHoldMs: 30_000, replyEnabled: () => enabled });
  });
  afterEach(() => vi.useRealTimers());

  const pendingId = (): string => store.views()[0]?.pending?.id ?? '';

  it('shows what the agent said and sends the reply', async () => {
    const reply = broker.request(stop(), new AbortController().signal);
    expect(store.views()[0]?.pending).toMatchObject({ kind: 'reply', lastMessage: 'All tests pass.' });
    expect(broker.resolve('s1', pendingId(), { kind: 'allow' })).toBe(false); // wrong kind
    expect(broker.resolve('s1', pendingId(), { kind: 'reply', text: 'now commit' })).toBe(true);
    await expect(reply).resolves.toEqual({ resolution: 'reply', message: 'now commit' });
    expect(store.views()[0]).toMatchObject({ status: 'Replied ✓', phase: 'working' });
  });

  it('times out after the reply window and returns to "Done — your turn"', async () => {
    const reply = broker.request(stop(), new AbortController().signal);
    vi.advanceTimersByTime(30_001);
    await expect(reply).resolves.toEqual({ resolution: 'handoff' });
    expect(store.views()[0]).toMatchObject({ status: 'Done — your turn', phase: 'done', pending: null });
  });

  it('does not hold when the user turned the reply box off', async () => {
    enabled = false;
    await expect(broker.request(stop(), new AbortController().signal)).resolves.toEqual({ resolution: 'handoff' });
    expect(store.views()[0]?.phase).toBe('done');
  });

  it('deny carries the typed note; handoff restores a sensible status', async () => {
    const r1 = broker.request(permission, new AbortController().signal);
    broker.resolve('s1', pendingId(), { kind: 'deny', message: ' use pnpm ' });
    await expect(r1).resolves.toEqual({ resolution: 'deny', message: 'use pnpm' });
    const r2 = broker.request(permission, new AbortController().signal);
    broker.resolve('s1', pendingId(), { kind: 'handoff' });
    await r2;
    expect(store.views()[0]).toMatchObject({ status: 'Answer in VS Code', phase: 'needs-you', pending: null });
  });
});
