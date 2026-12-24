import { randomUUID } from 'node:crypto';
import { askQuestionInputSchema, type BrokerReply, type Envelope } from '../shared/hookEvent';
import type { PendingPrompt, PromptResolution } from '../shared/types';
import { alwaysAllowFrom, type AlwaysAllow } from './alwaysAllow';
import { clip, describeTool } from './describeTool';
import type { SessionStore } from './sessionStore';

// Holds blocking prompts — permissions, questions, and the "reply" box on a
// finished agent — until the user decides in the widget, hands off to VS Code,
// or the hold window expires. Every exit path clears the pending prompt from
// the session so the UI never shows a stale one.

interface Waiting {
  readonly sessionId: string;
  readonly kind: PendingPrompt['kind'];
  /** The rule "always allow" would add (permissions only). */
  readonly always: AlwaysAllow | null;
  readonly finish: (reply: BrokerReply) => void;
}

export interface BrokerOptions {
  /** Read on every prompt so a changed preference applies immediately. */
  readonly holdMs: number | (() => number);
  readonly replyHoldMs: number;
  /** Whether finished agents should wait for a reply (user preference). */
  readonly replyEnabled: () => boolean;
  /** Fired when a real decision (not a handoff) is sent back to the hook. */
  readonly onDecision?: (sessionId: string, reply: BrokerReply) => void;
  /**
   * False when nobody can see the widget (hidden, or the user is away). Then
   * permissions and questions go straight to VS Code instead of waiting out
   * the hold, because VS Code's own dialog never expires.
   */
  readonly isWatching?: () => boolean;
}

/** Status shown on a row after its prompt went to VS Code. */
export const ASKED_IN_VSCODE = 'Asked in VS Code';

/** Which resolutions are valid for which prompt kind. */
const VALID: Readonly<Record<PromptResolution['kind'], ReadonlySet<PendingPrompt['kind']>>> = {
  allow: new Set(['permission']),
  deny: new Set(['permission', 'question']),
  answer: new Set(['question']),
  reply: new Set(['reply']),
  handoff: new Set(['permission', 'question', 'reply']),
};

export class PromptBroker {
  private readonly waiting = new Map<string, Waiting>();
  private readonly opts: BrokerOptions;

  constructor(
    private readonly store: SessionStore,
    opts: BrokerOptions | number,
  ) {
    this.opts = typeof opts === 'number' ? { holdMs: opts, replyHoldMs: opts, replyEnabled: () => true } : opts;
  }

  /** Returns a promise that settles with the user's decision. */
  request(envelope: Envelope, signal: AbortSignal): Promise<BrokerReply> {
    const { payload } = envelope;
    this.store.apply(envelope);
    const always = payload.hook_event_name === 'PermissionRequest' ? alwaysAllowFrom((payload as Record<string, unknown>).permission_suggestions) : null;
    const prompt = this.buildPrompt(envelope, always);
    if (!prompt) return Promise.resolve({ resolution: 'handoff' });
    if (prompt.kind !== 'reply' && this.opts.isWatching?.() === false) {
      this.store.setPending(payload.session_id, null, ASKED_IN_VSCODE);
      return Promise.resolve({ resolution: 'handoff' });
    }

    this.store.setPending(payload.session_id, prompt);

    return new Promise<BrokerReply>((resolve) => {
      let settled = false;
      const finish = (reply: BrokerReply, statusAfter?: string): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.waiting.delete(prompt.id);
        this.store.setPending(payload.session_id, null, statusAfter);
        if (reply.resolution !== 'handoff') this.opts.onDecision?.(payload.session_id, reply);
        resolve(reply);
      };
      const timedOut = prompt.kind === 'reply' ? undefined : ASKED_IN_VSCODE;
      const timer = setTimeout(() => finish({ resolution: 'handoff' }, timedOut), prompt.expiresAt - Date.now());
      signal.addEventListener('abort', () => finish({ resolution: 'handoff' }), { once: true });
      this.waiting.set(prompt.id, {
        sessionId: payload.session_id,
        kind: prompt.kind,
        always,
        finish: (reply) => finish(reply, statusAfterReply(reply)),
      });
    });
  }

  resolve(sessionId: string, promptId: string, resolution: PromptResolution): boolean {
    const w = this.waiting.get(promptId);
    if (w?.sessionId !== sessionId || !VALID[resolution.kind].has(w.kind)) return false;
    w.finish(toReply(resolution, w.always));
    return true;
  }

  /** Releases every held prompt back to VS Code (used on app quit). */
  releaseAll(): void {
    for (const w of [...this.waiting.values()]) w.finish({ resolution: 'handoff' });
  }

  private buildPrompt(envelope: Envelope, always: AlwaysAllow | null): PendingPrompt | null {
    const { payload } = envelope;
    const id = randomUUID();
    const hold = this.opts.holdMs;
    const expiresAt = Date.now() + (typeof hold === 'number' ? hold : hold());
    if (payload.hook_event_name === 'PreToolUse' && payload.tool_name === 'AskUserQuestion') {
      const parsed = askQuestionInputSchema.safeParse(payload.tool_input);
      if (!parsed.success) return null; // unknown shape → let VS Code handle it
      return { kind: 'question', id, questions: parsed.data.questions, expiresAt };
    }
    if (payload.hook_event_name === 'PermissionRequest') {
      const toolName = payload.tool_name ?? 'tool';
      const d = describeTool(toolName, payload.tool_input);
      return { kind: 'permission', id, toolName, summary: d.detail || d.status, always: always && { rule: always.rule, saved: always.saved }, expiresAt };
    }
    if (payload.hook_event_name === 'Stop' && !payload.agent_id && this.opts.replyEnabled()) {
      const lastMessage = clip(payload.last_assistant_message ?? '', 220);
      return { kind: 'reply', id, lastMessage, expiresAt: Date.now() + this.opts.replyHoldMs };
    }
    return null;
  }
}

function toReply(r: PromptResolution, always: AlwaysAllow | null): BrokerReply {
  switch (r.kind) {
    case 'allow':
      return r.always && always ? { resolution: 'allow', permissions: always.updates.map((u) => ({ ...u })) } : { resolution: 'allow' };
    case 'answer':
      return { resolution: 'answer', answers: { ...r.answers } };
    case 'deny':
      return r.message?.trim() ? { resolution: 'deny', message: r.message.trim() } : { resolution: 'deny' };
    case 'reply':
      return { resolution: 'reply', message: r.text };
    default:
      return { resolution: r.kind };
  }
}

function statusAfterReply(reply: BrokerReply): string | undefined {
  switch (reply.resolution) {
    case 'allow':
      return reply.permissions?.length ? 'Allowed ✓ · won’t ask again' : 'Allowed ✓';
    case 'deny':
      return reply.message ? 'Denied ✕ · told Claude why' : 'Denied ✕';
    case 'answer':
      return 'Answered ✓';
    case 'reply':
      return 'Replied ✓';
    default:
      return undefined;
  }
}
