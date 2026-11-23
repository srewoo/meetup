import type { HookPayload } from '../shared/hookEvent';
import type { HelperView, Step } from '../shared/types';
import { clip, describeTool, TASK_TOOLS } from './describeTool';

// Tracks subagents ("helpers") inside one session.
//
// Observed event order (Claude Code 2.1.323, two parallel Explore subagents):
//   parent PreToolUse  Agent {description, subagent_type}   tool_use_id=T1, T2
//   SubagentStart      agent_id=A1 / A2, agent_type        (no description!)
//   PreToolUse/PostToolUse … with agent_id                 (the helper's work)
//   SubagentStop       agent_id
//   parent PostToolUse Agent  tool_response.agentId = A1   (authoritative link)
// So a helper is labelled by matching SubagentStart to the oldest unmatched
// launch of the same type (FIFO), then corrected by the parent's PostToolUse.

const AGENT_TOOLS: ReadonlySet<string> = new Set(['Agent', 'Task']);
const HIDDEN_TOOLS: ReadonlySet<string> = new Set([...TASK_TOOLS, 'SubagentHandback']);
const MAX_HELPERS = 12;
const MAX_STEPS = 8;

interface Launch {
  readonly toolUseId: string;
  readonly description: string;
  readonly agentType: string;
}

interface Helper {
  id: string;
  label: string;
  agentType: string;
  status: string;
  phase: 'working' | 'done';
  failed: boolean;
  steps: Step[];
  readonly order: number;
}

function rec(v: unknown): Record<string, unknown> {
  return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};
}
function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

export class HelperTracker {
  private readonly helpers = new Map<string, Helper>();
  private launches: Launch[] = [];
  /** agentId → description, for background helpers whose launch returned first. */
  private readonly knownLabels = new Map<string, string>();
  private seq = 0;

  /** Parent-side Agent/Task tool calls (events without agent_id). */
  onParentTool(p: HookPayload): void {
    if (!AGENT_TOOLS.has(p.tool_name ?? '')) return;
    const input = rec(p.tool_input);
    if (p.hook_event_name === 'PreToolUse' && p.tool_use_id) {
      this.launches.push({ toolUseId: p.tool_use_id, description: str(input.description), agentType: str(input.subagent_type) });
      return;
    }
    if (p.hook_event_name === 'PostToolUse' || p.hook_event_name === 'PostToolUseFailure') {
      this.launches = this.launches.filter((l) => l.toolUseId !== p.tool_use_id);
      const response = rec(p.tool_response);
      const agentId = str(response.agentId);
      const label = clip(str(input.description), 50);
      const helper = this.helpers.get(agentId);
      if (!helper) {
        // Background launch can return before SubagentStart: remember the label.
        if (agentId && label) this.knownLabels.set(agentId, label);
        return;
      }
      if (label) helper.label = label; // correct the FIFO guess
      // "async_launched" = started in the background, NOT finished.
      if (str(response.status) === 'async_launched') return;
      helper.phase = 'done';
      helper.failed = p.hook_event_name === 'PostToolUseFailure';
      helper.status = helper.failed ? 'Failed' : 'Done';
    }
  }

  /** Any event carrying agent_id, plus SubagentStart/Stop. */
  onHelperEvent(p: HookPayload): void {
    const id = p.agent_id;
    if (!id) return;
    const helper = this.helpers.get(id) ?? this.start(id, p.agent_type ?? '');
    switch (p.hook_event_name) {
      case 'SubagentStop':
        this.finishSteps(helper);
        helper.phase = 'done';
        helper.status = 'Done';
        break;
      case 'PreToolUse': {
        const tool = p.tool_name ?? 'tool';
        if (tool === 'SubagentHandback') helper.status = 'Reporting back';
        if (HIDDEN_TOOLS.has(tool)) return;
        const d = describeTool(tool, p.tool_input);
        this.finishSteps(helper);
        helper.steps.push({ id: p.tool_use_id ?? `h${++this.seq}`, label: d.step, status: 'running', at: Date.now() });
        if (helper.steps.length > MAX_STEPS) helper.steps.shift();
        helper.status = d.status;
        break;
      }
      case 'PostToolUse':
      case 'PostToolUseFailure': {
        const status = p.hook_event_name === 'PostToolUse' ? 'done' : 'failed';
        helper.steps = helper.steps.map((s) => (s.id === p.tool_use_id ? { ...s, status } : s));
        break;
      }
      default:
        break;
    }
  }

  /** A new user prompt starts a fresh round: drop helpers that finished. */
  clearFinished(): void {
    for (const [id, h] of this.helpers) if (h.phase === 'done') this.helpers.delete(id);
    this.launches = [];
    this.knownLabels.clear();
  }

  activeCount(): number {
    let n = 0;
    for (const h of this.helpers.values()) if (h.phase === 'working') n++;
    return n;
  }

  views(parentColor: number): readonly HelperView[] {
    return [...this.helpers.values()]
      .sort((a, b) => a.order - b.order)
      .map((h) => ({
        id: h.id,
        label: h.label,
        agentType: h.agentType,
        status: h.status,
        phase: h.phase,
        failed: h.failed,
        steps: h.steps,
        colorIndex: (parentColor + 1 + h.order) % 8,
      }));
  }

  private start(id: string, agentType: string): Helper {
    if (this.helpers.size >= MAX_HELPERS) this.evictOldestDone();
    const known = this.knownLabels.get(id);
    this.knownLabels.delete(id);
    const idx = known ? -1 : this.launches.findIndex((l) => l.agentType === agentType);
    const launch = known ? undefined : idx >= 0 ? this.launches.splice(idx, 1)[0] : this.launches.shift();
    const helper: Helper = {
      id,
      label: clip(known || launch?.description || agentType || 'Helper', 50),
      agentType: agentType || launch?.agentType || 'agent',
      status: 'Starting…',
      phase: 'working',
      failed: false,
      steps: [],
      order: this.seq++,
    };
    this.helpers.set(id, helper);
    return helper;
  }

  private finishSteps(h: Helper): void {
    h.steps = h.steps.map((s) => (s.status === 'running' ? { ...s, status: 'done' } : s));
  }

  private evictOldestDone(): void {
    const done = [...this.helpers.values()].filter((h) => h.phase === 'done').sort((a, b) => a.order - b.order)[0];
    if (done) this.helpers.delete(done.id);
  }
}
