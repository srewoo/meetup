import type { BrokerReply } from '../shared/brokerReply';

// Pure translation from the widget's decision to Claude Code's hook output
// contract. Returning null means "print nothing": Claude Code then falls back
// to its normal behaviour in VS Code / the terminal (fail-open).

export type HookOutput = Readonly<Record<string, unknown>>;

const DEFAULT_DENY = 'The user denied this from the meetUp widget.';

export function permissionOutput(reply: BrokerReply): HookOutput | null {
  if (reply.resolution === 'allow') {
    // "Always allow": the rule Claude Code itself suggested, echoed back.
    const always = reply.permissions?.length ? { updatedPermissions: reply.permissions } : {};
    return {
      hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow', ...always } },
    };
  }
  if (reply.resolution === 'deny') {
    const note = reply.message?.trim();
    return {
      hookSpecificOutput: {
        hookEventName: 'PermissionRequest',
        decision: { behavior: 'deny', message: note ? `The user denied this from meetUp and said: ${note}` : DEFAULT_DENY },
      },
    };
  }
  return null;
}

export function questionOutput(reply: BrokerReply, toolInput: unknown): HookOutput | null {
  if (reply.resolution === 'answer' && reply.answers && isRecord(toolInput)) {
    return {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
        updatedInput: { ...toolInput, answers: reply.answers },
      },
    };
  }
  if (reply.resolution === 'deny') {
    return {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: 'The user dismissed this question from the meetUp widget.',
      },
    };
  }
  return null;
}

/**
 * Stop hook: blocking the stop with a reason makes Claude continue with that
 * reason as its next instruction (verified with Claude Code 2.1.323).
 */
export function replyOutput(reply: BrokerReply): HookOutput | null {
  const text = reply.resolution === 'reply' ? reply.message?.trim() : '';
  if (!text) return null;
  return { decision: 'block', reason: `The user replied from the meetUp widget:\n\n${text}` };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * JSON for stdout with every non-ASCII character written as a \uXXXX escape.
 * The result is still valid JSON for the same value, but it survives any
 * console code page or shell re-encoding (Windows Git Bash / PowerShell).
 */
export function serializeOutput(out: HookOutput): string {
  return JSON.stringify(out).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}
