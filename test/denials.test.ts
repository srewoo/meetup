import { describe, expect, it } from 'vitest';
import { SessionStore } from '../src/main/sessionStore';
import { envelopeSchema, type Envelope, type HookPayload } from '../src/shared/hookEvent';

const ev = (hook_event_name: string, extra: Partial<HookPayload> = {}): Envelope => ({
  payload: { session_id: 's1', hook_event_name, cwd: '/tmp/demo', ...extra } as HookPayload,
  host: {},
});
const pre = (id: string, command: string, extra: Partial<HookPayload> = {}): Envelope =>
  ev('PreToolUse', { tool_name: 'Bash', tool_use_id: id, tool_input: { command }, permission_mode: 'dontAsk', ...extra });
const view = (store: SessionStore) => store.views()[0];

describe('blocked tool calls', () => {
  it("counts don't-ask calls that never ran by the time the turn stopped", () => {
    const store = new SessionStore();
    store.apply(ev('UserPromptSubmit', { prompt: 'go' }));
    store.apply(pre('t1', 'npm run build'));
    store.apply(pre('t2', 'npm run lint'));
    store.apply(pre('t3', 'ls -la'));
    store.apply(ev('PostToolUse', { tool_name: 'Bash', tool_use_id: 't3' })); // this one ran
    expect(view(store)?.blocked).toBe(0); // still in flight until the turn ends
    store.apply(ev('Stop'));
    expect(view(store)?.blocked).toBe(2);
    expect(view(store)?.denials).toEqual([expect.objectContaining({ rule: 'Bash(npm run *)', count: 2 })]);
    expect(store.hasDenialRule('s1', 'Bash(npm run *)')).toBe(true);
    expect(store.hasDenialRule('s1', 'Bash(rm *)')).toBe(false);
  });

  it('does not count calls in other modes, failed calls, or an interrupted turn', () => {
    const store = new SessionStore();
    store.apply(pre('a', 'npm test', { permission_mode: 'default' }));
    store.apply(pre('b', 'npm test'));
    store.apply(ev('PostToolUseFailure', { tool_name: 'Bash', tool_use_id: 'b', error: 'Exit code 1' }));
    store.apply(pre('c', 'npm test'));
    store.apply(ev('UserPromptSubmit', { prompt: 'stop that' })); // interrupted: no Stop came
    store.apply(ev('Stop'));
    expect(view(store)?.blocked).toBe(0);
  });

  it("settles a subagent's calls at its own SubagentStop", () => {
    const store = new SessionStore();
    store.apply(pre('x', 'curl https://a.b', { agent_id: 'A1' }));
    store.apply(ev('Stop')); // the parent's turn: not the helper's
    expect(view(store)?.blocked).toBe(0);
    store.apply(ev('SubagentStop', { agent_id: 'A1' }));
    expect(view(store)?.denials[0]).toMatchObject({ rule: 'Bash(curl *)', count: 1 });
  });

  it('counts auto-mode PermissionDenied directly', () => {
    const store = new SessionStore();
    store.apply(ev('PermissionDenied', { tool_name: 'Bash', tool_use_id: 'd', tool_input: { command: 'rm -rf build' }, reason: '[Irreversible Local Destruction]' }));
    expect(view(store)).toMatchObject({ blocked: 1, denials: [{ rule: 'Bash(rm *)', count: 1 }] });
  });
});

describe('hook payload schema', () => {
  it('accepts the full PostToolUseFailure error text (it used to be capped at 64 chars)', () => {
    const error = `Exit code 1\n${'x'.repeat(500)}`;
    const parsed = envelopeSchema.safeParse(ev('PostToolUseFailure', { tool_name: 'Bash', error }));
    expect(parsed.success).toBe(true);
  });
});
