import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { permissionOutput } from '../src/hook/decision';
import { alwaysAllowFrom } from '../src/main/alwaysAllow';
import { PromptBroker } from '../src/main/promptBroker';
import { SessionStore } from '../src/main/sessionStore';
import { brokerReplySchema } from '../src/shared/brokerReply';
import type { Envelope } from '../src/shared/hookEvent';

const local = { type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'npm run *' }], behavior: 'allow', destination: 'localSettings' };
const session = { ...local, destination: 'session' };

describe('alwaysAllowFrom (Claude Code’s own suggestions)', () => {
  it('offers the rule saved for this project, with the text the user would write', () => {
    expect(alwaysAllowFrom([session, local])).toEqual({ updates: [local], rule: 'Bash(npm run *)', saved: true });
  });

  it('falls back to a session-only rule, and writes a bare tool name without parentheses', () => {
    const mcp = { type: 'addRules', rules: [{ toolName: 'mcp__github__get_issue' }], behavior: 'allow', destination: 'session' };
    expect(alwaysAllowFrom([mcp])).toMatchObject({ rule: 'mcp__github__get_issue', saved: false });
  });

  it('offers nothing when Claude Code suggests nothing usable', () => {
    expect(alwaysAllowFrom(undefined)).toBeNull();
    expect(alwaysAllowFrom([])).toBeNull();
    expect(alwaysAllowFrom([{ type: 'setMode', mode: 'bypassPermissions', destination: 'session' }])).toBeNull();
    expect(alwaysAllowFrom([{ ...local, behavior: 'deny' }])).toBeNull();
    expect(alwaysAllowFrom([{ ...local, destination: 'userSettings' }])).toBeNull(); // never user-wide from one click
    expect(alwaysAllowFrom([{ ...local, rules: [{ toolName: 'Bash(rm *) && x' }] }])).toBeNull();
  });

  it('drops fields it does not know, so only the validated shape is echoed back', () => {
    expect(alwaysAllowFrom([{ ...local, surprise: { nested: true } }])?.updates).toEqual([local]);
  });
});

describe('Always allow, end to end', () => {
  const request = (suggestions?: unknown): Envelope => ({
    payload: { session_id: 's1', hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'npm run build' }, cwd: '/p', ...(suggestions ? { permission_suggestions: suggestions } : {}) },
    host: {},
  });
  let store: SessionStore;
  let broker: PromptBroker;
  beforeEach(() => {
    vi.useFakeTimers();
    store = new SessionStore();
    broker = new PromptBroker(store, 60_000);
  });
  afterEach(() => vi.useRealTimers());

  it('shows the rule on the prompt and sends it back as updatedPermissions', async () => {
    const reply = broker.request(request([local]), new AbortController().signal);
    const pending = store.views()[0]?.pending;
    expect(pending).toMatchObject({ kind: 'permission', always: { rule: 'Bash(npm run *)', saved: true } });
    broker.resolve('s1', pending?.id ?? '', { kind: 'allow', always: true });
    const sent = brokerReplySchema.parse(await reply);
    expect(permissionOutput(sent)).toEqual({
      hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow', updatedPermissions: [local] } },
    });
    expect(store.views()[0]?.status).toBe('Allowed ✓ · won’t ask again');
  });

  it('a plain Allow adds no rule, and "always" without a suggestion is a plain Allow', async () => {
    const once = broker.request(request([local]), new AbortController().signal);
    broker.resolve('s1', store.views()[0]?.pending?.id ?? '', { kind: 'allow' });
    expect(permissionOutput(await once)).toEqual({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } } });

    const none = broker.request(request(), new AbortController().signal);
    expect(store.views()[0]?.pending).toMatchObject({ always: null });
    broker.resolve('s1', store.views()[0]?.pending?.id ?? '', { kind: 'allow', always: true });
    expect(await none).toEqual({ resolution: 'allow' });
  });
});
