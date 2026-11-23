import type { HookPayload } from '../shared/hookEvent';
import type { Step, TerminalLine } from '../shared/types';
import { clip, describeTool } from './describeTool';

// A session's own tool steps (not task-list items) and its latest Bash command.

const MAX_STEPS = 40;

function lastLine(text: string): string {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  return clip(lines[lines.length - 1] ?? '', 80);
}

export class StepTracker {
  private steps: Step[] = [];
  private seq = 0;
  private term: TerminalLine | null = null;

  /** PreToolUse: one new running step. Returns the status text to show. */
  start(p: HookPayload): string {
    const tool = p.tool_name ?? 'tool';
    const d = describeTool(tool, p.tool_input);
    this.finishRunning();
    this.push({ id: p.tool_use_id ?? `s${++this.seq}`, label: d.step, status: 'running', at: Date.now() });
    if (tool === 'Bash') this.term = { command: clip(d.detail, 120), output: 'running…' };
    return d.status;
  }

  /** PostToolUse / PostToolUseFailure. */
  finish(p: HookPayload, status: 'done' | 'failed'): void {
    this.mark(p.tool_use_id, status);
    if (p.tool_name === 'Bash' && this.term) {
      const r = typeof p.tool_response === 'object' && p.tool_response !== null ? (p.tool_response as Record<string, unknown>) : {};
      const out = [r.stdout, r.stderr, r.output].find((v): v is string => typeof v === 'string' && v.trim().length > 0);
      this.term = { command: this.term.command, output: out ? lastLine(out) : status === 'failed' ? 'failed' : 'done' };
    }
  }

  /** PermissionDenied: the step (if PreToolUse already added it) becomes a failed "Blocked" step. */
  blocked(p: HookPayload): void {
    const label = `Blocked: ${describeTool(p.tool_name ?? 'tool', p.tool_input).step}`;
    const existing = p.tool_use_id ? this.steps.find((s) => s.id === p.tool_use_id) : undefined;
    if (existing) this.steps = this.steps.map((s) => (s === existing ? { ...s, label, status: 'failed' } : s));
    else this.push({ id: p.tool_use_id ?? `s${++this.seq}`, label, status: 'failed', at: Date.now() });
    if (p.tool_name === 'Bash' && this.term?.output === 'running…') this.term = { command: this.term.command, output: 'blocked' };
  }

  finishRunning(): void {
    this.steps = this.steps.map((s) => (s.status === 'running' ? { ...s, status: 'done' } : s));
  }

  recent(n: number): readonly Step[] {
    return this.steps.slice(-n);
  }

  terminal(): TerminalLine | null {
    return this.term;
  }

  private mark(toolUseId: string | undefined, status: 'done' | 'failed'): void {
    const step = [...this.steps].reverse().find((s) => (toolUseId ? s.id === toolUseId : s.status === 'running'));
    if (step) this.steps = this.steps.map((s) => (s === step ? { ...s, status } : s));
  }

  private push(step: Step): void {
    this.steps.push(step);
    if (this.steps.length > MAX_STEPS) this.steps.shift();
  }
}
