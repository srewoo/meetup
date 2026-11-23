import { describe, expect, it } from 'vitest';
import { SessionStore } from '../src/main/sessionStore';
import { endStatus, notificationStatus, permissionModeOf, startStatus, stopFailureStatus } from '../src/main/sessionText';
import type { Envelope, HookPayload } from '../src/shared/hookEvent';

// Hook events beyond the basic turn: API failures, compaction, auto-mode
// denials, model switches, notification types, permission modes, start/end reasons.

const ev = (hook_event_name: string, extra: Partial<HookPayload> = {}): Envelope => ({
  payload: { session_id: 's1', hook_event_name, cwd: '/tmp/demo', ...extra } as HookPayload,
  host: {},
});
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const none = (): Promise<null> => Promise.resolve(null);
const fresh = (tokens: () => Promise<number | null> = none): SessionStore => new SessionStore(none, none, Date.now, tokens);
const view = (store: SessionStore) => store.views()[0];

describe('StopFailure', () => {
  it('ends a turn that died on an API error instead of leaving it at "Thinking…"', () => {
    const store = fresh();
    store.apply(ev('UserPromptSubmit', { prompt: 'go' }));
    store.apply(ev('PreToolUse', { tool_name: 'Read', tool_input: { file_path: '/a.ts' }, tool_use_id: 't1' }));
    store.apply(ev('StopFailure', { error: 'rate_limit', error_details: '429 Too Many Requests' }));
    expect(view(store)).toMatchObject({ status: 'Stopped · rate limit hit', phase: 'needs-you', statusHighlight: true });
    expect(view(store)?.steps.every((s) => s.status !== 'running')).toBe(true);
  });

  it('words unknown and missing error types neutrally', () => {
    expect(stopFailureStatus('something_new').status).toBe('Stopped · API error');
    expect(stopFailureStatus(undefined).status).toBe('Stopped · API error');
    expect(stopFailureStatus('toString').status).toBe('Stopped · API error');
    expect(stopFailureStatus('max_output_tokens').status).toBe('Stopped · reply too long');
  });
});

describe('compaction', () => {
  it('shows compaction and drops the old context fill', () => {
    const store = fresh();
    store.apply(ev('SessionStart'));
    store.setContext('s1', { used_percentage: 95, window_size: 200_000 });
    store.apply(ev('PreCompact', { trigger: 'auto' }));
    expect(view(store)).toMatchObject({ status: 'Auto-compacting context…', phase: 'working' });
    store.apply(ev('PostCompact', { trigger: 'auto' }));
    expect(view(store)).toMatchObject({ status: 'Context compacted', phase: 'working', context: null });
  });

  it('a manual /compact leaves the agent idle', () => {
    const store = fresh();
    store.apply(ev('PreCompact', { trigger: 'manual' }));
    store.apply(ev('PostCompact', { trigger: 'manual' }));
    expect(view(store)).toMatchObject({ status: 'Context compacted', phase: 'waiting' });
  });

  it('ignores the stale pre-compaction transcript count before the next reply', async () => {
    const store = fresh(() => Promise.resolve(190_000));
    store.apply(ev('PostCompact', { trigger: 'manual' }));
    store.apply(ev('UserPromptSubmit', { prompt: 'next', transcript_path: '/t.jsonl' }));
    await flush();
    expect(view(store)?.context).toBeNull();
  });

  it('trusts the transcript again once Claude has replied', async () => {
    const store = fresh(() => Promise.resolve(20_000));
    store.apply(ev('PostCompact', { trigger: 'manual' }));
    store.apply(ev('Stop', { transcript_path: '/t.jsonl' }));
    await flush();
    expect(view(store)?.context).toMatchObject({ tokens: 20_000, exact: false });
  });
});

describe('PermissionDenied', () => {
  it('marks the step blocked and keeps the agent working', () => {
    const store = fresh();
    store.apply(ev('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'rm -rf /tmp/build' }, tool_use_id: 't9' }));
    store.apply(ev('PermissionDenied', { tool_name: 'Bash', tool_input: { command: 'rm -rf /tmp/build' }, tool_use_id: 't9', reason: 'x' }));
    const v = view(store);
    expect(v).toMatchObject({ status: 'Auto mode blocked Bash', phase: 'working' });
    expect(v?.steps).toHaveLength(1);
    expect(v?.steps[0]).toMatchObject({ id: 't9', status: 'failed' });
    expect(v?.steps[0]?.label).toMatch(/^Blocked: /);
    expect(v?.terminal?.output).toBe('blocked');
  });

  it('adds a blocked step when no PreToolUse came first', () => {
    const store = fresh();
    store.apply(ev('PermissionDenied', { tool_name: 'Write', tool_input: { file_path: '/etc/x' }, tool_use_id: 't1' }));
    expect(view(store)?.steps[0]).toMatchObject({ id: 't1', status: 'failed' });
  });
});

describe('PostModelSwitch', () => {
  it('updates the model straight away', () => {
    const store = fresh();
    store.apply(ev('SessionStart', { model: 'claude-sonnet-5-5' }));
    store.apply(ev('PostModelSwitch', { to_model: 'claude-opus-5-5' }));
    expect(view(store)?.model).toBe('claude-opus-5-5');
    store.apply(ev('PostModelSwitch', { to_model: 'bad id with spaces' }));
    expect(view(store)?.model).toBe('claude-opus-5-5');
  });
});

describe('Notification types', () => {
  it('MCP input and agent input need the user', () => {
    const store = fresh();
    store.apply(ev('UserPromptSubmit', { prompt: 'x' }));
    store.apply(ev('Notification', { notification_type: 'elicitation_dialog', message: 'GitHub needs a repo name' }));
    expect(view(store)).toMatchObject({ status: 'GitHub needs a repo name', phase: 'needs-you', statusHighlight: true });
    store.apply(ev('Notification', { notification_type: 'elicitation_complete' }));
    expect(view(store)).toMatchObject({ phase: 'working' });
  });

  it('maps quota and auth notices, and ignores unknown types', () => {
    expect(notificationStatus('quota_auto_resume_fired', undefined)?.phase).toBe('working');
    expect(notificationStatus('quota_auto_resume_disabled', '')).toMatchObject({ status: 'Paused at a usage limit', phase: 'needs-you' });
    expect(notificationStatus('auth_storage_failure', undefined)?.phase).toBe('needs-you');
    expect(notificationStatus('agent_needs_input', undefined)?.status).toBe('Needs your input');
    expect(notificationStatus('auth_success', 'ok')).toBeNull();
    expect(notificationStatus(undefined, 'x')).toBeNull();
  });

  it('keeps the existing idle and permission handling', () => {
    const store = fresh();
    store.apply(ev('Notification', { notification_type: 'idle_prompt' }));
    expect(view(store)).toMatchObject({ status: 'Waiting for you', phase: 'waiting' });
    store.apply(ev('Notification', { notification_type: 'permission_prompt', message: 'Claude needs your permission to use Bash' }));
    expect(view(store)).toMatchObject({ phase: 'needs-you' });
  });
});

describe('permission mode', () => {
  it('shows non-default modes, clears on default, and ignores unknown values and subagents', () => {
    const store = fresh();
    store.apply(ev('UserPromptSubmit', { prompt: 'x', permission_mode: 'bypassPermissions' }));
    expect(view(store)?.permissionMode).toBe('bypassPermissions');
    store.apply(ev('PreToolUse', { tool_name: 'Read', permission_mode: 'mystery' }));
    expect(view(store)?.permissionMode).toBe('bypassPermissions');
    store.apply(ev('PreToolUse', { tool_name: 'Read', agent_id: 'a1', permission_mode: 'plan' }));
    expect(view(store)?.permissionMode).toBe('bypassPermissions');
    store.apply(ev('PostToolUse', { tool_name: 'Read', permission_mode: 'default' }));
    expect(view(store)?.permissionMode).toBeNull();
  });

  it('normalises values', () => {
    expect(permissionModeOf('manual')).toBeNull();
    expect(permissionModeOf('auto')).toBe('auto');
    expect(permissionModeOf(undefined)).toBeUndefined();
    expect(permissionModeOf('__proto__')).toBeUndefined();
  });
});

describe('start and end reasons', () => {
  it('says why a session started or ended', () => {
    const store = fresh();
    store.apply(ev('SessionStart', { source: 'resume' }));
    expect(view(store)?.status).toBe('Resumed — ready');
    store.apply(ev('SessionEnd', { reason: 'logout' }));
    expect(view(store)).toMatchObject({ status: 'Logged out', phase: 'ended' });
  });

  it('falls back for unknown values', () => {
    expect(startStatus('startup')).toBe('Ready');
    expect(startStatus('new_thing')).toBe('Ready');
    expect(endStatus('other')).toBe('Session ended');
    expect(endStatus(undefined)).toBe('Session ended');
  });
});
