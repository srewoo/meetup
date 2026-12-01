import type { ContractKind, PendingPrompt, PermissionMode, SessionPhase } from '../shared/types';
import { clip } from './describeTool';

// Pure mappings from Claude Code's hook values to what a row says. Unknown
// values fall back to neutral wording, so new Claude Code values never break.

export interface StatusUpdate {
  readonly status: string;
  readonly phase: SessionPhase;
  readonly highlight: boolean;
}

/** Table lookup that also treats "" and inherited keys as unknown. */
function pick(table: Readonly<Record<string, string>>, key: string | undefined, fallback: string): string {
  return key && Object.hasOwn(table, key) ? (table[key] as string) : fallback;
}

const STOP_ERRORS: Readonly<Record<string, string>> = {
  rate_limit: 'rate limit hit',
  authentication_failed: 'sign-in failed',
  oauth_org_not_allowed: 'organization not allowed',
  account_on_hold: 'account on hold',
  billing_error: 'billing problem',
  invalid_request: 'invalid request',
  model_not_found: 'model not found',
  server_error: 'Claude API error',
  max_output_tokens: 'reply too long',
  cloud_credential_error: 'cloud credentials failed',
};

/** StopFailure: the turn ended on an API error, so the user has to act. */
export function stopFailureStatus(error: string | undefined): StatusUpdate {
  return { status: `Stopped · ${pick(STOP_ERRORS, error, 'API error')}`, phase: 'needs-you', highlight: true };
}

/** Notification types other than permission_prompt (handled with held prompts). */
export function notificationStatus(type: string | undefined, message: string | undefined): StatusUpdate | null {
  const msg = (fallback: string): string => clip(message?.trim() || fallback);
  switch (type) {
    case 'idle_prompt':
      return { status: 'Waiting for you', phase: 'waiting', highlight: false };
    case 'elicitation_dialog':
    case 'elicitation_url_dialog':
      return { status: msg('An MCP server needs your input'), phase: 'needs-you', highlight: true };
    case 'elicitation_complete':
    case 'elicitation_response':
      return { status: 'Continuing…', phase: 'working', highlight: false };
    case 'agent_needs_input':
      return { status: msg('Needs your input'), phase: 'needs-you', highlight: true };
    case 'auth_storage_failure':
      return { status: 'Sign-in problem — check Claude Code', phase: 'needs-you', highlight: true };
    case 'quota_auto_resume_fired':
      return { status: 'Limit reset — resuming', phase: 'working', highlight: false };
    case 'quota_auto_resume_stale':
    case 'quota_auto_resume_disabled':
      return { status: msg('Paused at a usage limit'), phase: 'needs-you', highlight: true };
    default:
      return null;
  }
}

const START: Readonly<Record<string, string>> = {
  resume: 'Resumed — ready',
  clear: 'Cleared — ready',
  compact: 'Context compacted',
  fork: 'Forked — ready',
};

export function startStatus(source: string | undefined): string {
  return pick(START, source, 'Ready');
}

const END: Readonly<Record<string, string>> = {
  clear: 'Cleared with /clear',
  logout: 'Logged out',
  prompt_input_exit: 'Exited',
  resume: 'Switched to another session',
};

export function endStatus(reason: string | undefined): string {
  return pick(END, reason, 'Session ended');
}

const MODES: ReadonlySet<string> = new Set(['plan', 'acceptEdits', 'auto', 'dontAsk', 'bypassPermissions']);

/**
 * undefined: field absent or unknown (keep what we had).
 * null: the normal "ask me" mode, which needs no badge.
 */
export function permissionModeOf(value: string | undefined): PermissionMode | null | undefined {
  if (value === 'default' || value === 'manual') return null;
  return value !== undefined && MODES.has(value) ? (value as PermissionMode) : undefined;
}

/** Status after a held prompt appears or clears; null = leave the status as is. */
export function pendingStatus(prompt: PendingPrompt | null, previous: PendingPrompt | null, statusAfter?: string): StatusUpdate | null {
  if (prompt?.kind === 'permission') return { status: `Needs permission · ${prompt.toolName}`, phase: 'needs-you', highlight: true };
  if (prompt?.kind === 'question') return { status: 'Has a question for you', phase: 'needs-you', highlight: true };
  if (prompt?.kind === 'reply') return { status: 'Done — reply here or in VS Code', phase: 'done', highlight: false };
  if (statusAfter) return { status: statusAfter, phase: 'working', highlight: true };
  // Cleared without an answer: hand back to the normal state.
  if (previous?.kind === 'reply') return { status: 'Done — your turn', phase: 'done', highlight: false };
  if (previous) return { status: 'Answer in VS Code', phase: 'needs-you', highlight: true };
  return null;
}

/** Claude Code did not act on what meetUp sent: point the user at VS Code. */
export function ignoredStatus(kind: ContractKind): StatusUpdate {
  const what = kind === 'permission' ? 'decision' : kind === 'answer' ? 'answer' : 'reply';
  return { status: `Claude Code ignored your ${what} — use VS Code`, phase: 'needs-you', highlight: true };
}
