import { describe, expect, it } from 'vitest';
import { permissionOutput, questionOutput } from '../src/hook/decision';

describe('permissionOutput', () => {
  it('allows with the documented PermissionRequest shape', () => {
    expect(permissionOutput({ resolution: 'allow' })).toEqual({
      hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } },
    });
  });

  it('denies with a message for Claude', () => {
    const out = permissionOutput({ resolution: 'deny' }) as { hookSpecificOutput: { decision: { behavior: string; message: string } } };
    expect(out.hookSpecificOutput.decision.behavior).toBe('deny');
    expect(out.hookSpecificOutput.decision.message).toMatch(/meetUp/);
  });

  it('prints nothing on handoff so VS Code shows its own dialog', () => {
    expect(permissionOutput({ resolution: 'handoff' })).toBeNull();
    expect(permissionOutput({ resolution: 'answer', answers: { a: 'b' } })).toBeNull();
  });
});

describe('questionOutput', () => {
  const input = { questions: [{ question: 'Which stack?', header: 'Stack', options: [] }] };

  it('answers through updatedInput.answers, keeping the original input', () => {
    expect(questionOutput({ resolution: 'answer', answers: { 'Which stack?': 'Electron' } }, input)).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
        updatedInput: { ...input, answers: { 'Which stack?': 'Electron' } },
      },
    });
  });

  it('denies the tool when the user dismisses', () => {
    const out = questionOutput({ resolution: 'deny' }, input) as { hookSpecificOutput: { permissionDecision: string } };
    expect(out.hookSpecificOutput.permissionDecision).toBe('deny');
  });

  it('falls back (null) on handoff or a malformed tool input', () => {
    expect(questionOutput({ resolution: 'handoff' }, input)).toBeNull();
    expect(questionOutput({ resolution: 'answer', answers: {} }, 'not-an-object')).toBeNull();
  });
});

describe('serializeOutput', () => {
  it('escapes every non-ASCII character but stays equal JSON', async () => {
    const { serializeOutput } = await import('../src/hook/decision');
    const out = { answers: { 'Which café?': 'Ünïcode ✓ 🚀' } };
    const text = serializeOutput(out);
    expect(text).toMatch(/^[\x20-\x7e]*$/);
    expect(JSON.parse(text)).toEqual(out);
  });
});
