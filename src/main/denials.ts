import type { HookPayload } from '../shared/hookEvent';
import type { DenialView } from '../shared/types';
import { allowRuleFor } from './allowRule';

// Tool calls the permission system refused, grouped by the rule that would
// have allowed them, so a repeat offender ("Bash(npm run *) ×6") is visible.
//
// - Auto mode: Claude Code fires PermissionDenied — counted directly.
// - Don't-ask mode: a refused call fires PreToolUse and then nothing, neither
//   PostToolUse nor PostToolUseFailure (https://code.claude.com/docs/en/hooks).
//   So a don't-ask call with no result by the time its turn (or subagent)
//   stops was denied. An interrupted turn has no Stop; the next prompt clears it.

const MAX_AWAITING = 100;
const MAX_RULES = 30;
const SHOWN = 5;

interface Awaiting {
  readonly rule: string;
  readonly agentId: string | null;
}

export class DenialTracker {
  private readonly awaiting = new Map<string, Awaiting>();
  private readonly rules = new Map<string, { count: number; lastAt: number }>();
  private count = 0;

  /** Feed every hook event of the session (parent and subagents). */
  apply(p: HookPayload): void {
    const agentId = p.agent_id ?? null;
    switch (p.hook_event_name) {
      case 'PreToolUse':
        if (p.permission_mode === 'dontAsk' && p.tool_use_id) this.await(p.tool_use_id, allowRuleFor(p.tool_name ?? 'tool', p.tool_input), agentId);
        break;
      case 'PostToolUse':
      case 'PostToolUseFailure':
        if (p.tool_use_id) this.awaiting.delete(p.tool_use_id);
        break;
      case 'PermissionDenied':
        if (p.tool_use_id) this.awaiting.delete(p.tool_use_id);
        this.record(allowRuleFor(p.tool_name ?? 'tool', p.tool_input));
        break;
      case 'Stop':
      case 'SubagentStop':
        this.settle(agentId);
        break;
      case 'UserPromptSubmit':
        this.drop(null); // a turn the user interrupted never stopped: those calls weren't denied
        break;
      default:
        break;
    }
  }

  total(): number {
    return this.count;
  }

  views(): readonly DenialView[] {
    return [...this.rules.entries()]
      .map(([rule, r]) => ({ rule, count: r.count, lastAt: r.lastAt }))
      .sort((a, b) => b.count - a.count || b.lastAt - a.lastAt)
      .slice(0, SHOWN);
  }

  has(rule: string): boolean {
    return this.rules.has(rule);
  }

  private await(id: string, rule: string, agentId: string | null): void {
    if (this.awaiting.size >= MAX_AWAITING) {
      const oldest = this.awaiting.keys().next().value;
      if (oldest !== undefined) this.awaiting.delete(oldest);
    }
    this.awaiting.set(id, { rule, agentId });
  }

  private settle(agentId: string | null): void {
    for (const [id, a] of this.awaiting) {
      if (a.agentId !== agentId) continue;
      this.awaiting.delete(id);
      this.record(a.rule);
    }
  }

  private drop(agentId: string | null): void {
    for (const [id, a] of this.awaiting) if (a.agentId === agentId) this.awaiting.delete(id);
  }

  private record(rule: string): void {
    this.count++;
    const r = this.rules.get(rule);
    if (r) {
      r.count++;
      r.lastAt = Date.now();
      return;
    }
    if (this.rules.size >= MAX_RULES) {
      const rarest = [...this.rules.entries()].sort((a, b) => a[1].count - b[1].count)[0];
      if (rarest) this.rules.delete(rarest[0]);
    }
    this.rules.set(rule, { count: 1, lastAt: Date.now() });
  }
}
