import { basename } from 'node:path';
import type { HookPayload, HostInfo } from '../shared/hookEvent';
import type { ContractKind, PendingPrompt, SessionPhase, SessionView, Step, TerminalLine } from '../shared/types';
import { clip, describeTool, TASK_TOOLS } from './describeTool';
import { canJumpTo } from './focus';
import { HelperTracker } from './helpers';
import { TaskTracker } from './taskTracker';

// One Claude Code session as seen through its hook events.

const MAX_STEPS = 40;

function titleCase(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function lastLine(text: string): string {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  return clip(lines[lines.length - 1] ?? '', 80);
}

const MODEL_ID = /^[A-Za-z0-9._:@\-[\]]{1,100}$/;

/** Accepts "claude-…" or { id: "claude-…" }; anything else is ignored. */
function modelIdOf(value: unknown): string | null {
  const raw = typeof value === 'object' && value !== null ? (value as { id?: unknown }).id : value;
  return typeof raw === 'string' && MODEL_ID.test(raw) ? raw : null;
}

export class Session {
  readonly id: string;
  cwd = '';
  host: HostInfo = {};
  updatedAt = Date.now();
  endedAt: number | null = null;

  private title = '';
  private status = 'Starting up';
  private highlight = false;
  private phase: SessionPhase = 'waiting';
  private steps: Step[] = [];
  private stepSeq = 0;
  private readonly tasks = new TaskTracker();
  private readonly helpers = new HelperTracker();
  private terminal: TerminalLine | null = null;
  private pending: PendingPrompt | null = null;
  private model: string | null = null;
  readonly colorIndex: number;

  constructor(id: string, colorIndex: number) {
    this.id = id;
    this.colorIndex = colorIndex;
  }

  apply(p: HookPayload, host: HostInfo): void {
    this.updatedAt = Date.now();
    if (p.cwd) this.cwd = p.cwd;
    // Merge: frequent events omit tty, and must not erase the one we know.
    if (Object.keys(host).length > 0) this.host = { ...this.host, ...host };
    if (p.session_title) this.title = clip(p.session_title, 40);
    const fromHook = modelIdOf(p.model);
    if (fromHook) this.model = fromHook;

    // Events from inside a subagent belong to that helper, not the parent.
    if (p.agent_id) {
      this.helpers.onHelperEvent(p);
      return;
    }

    switch (p.hook_event_name) {
      case 'SessionStart':
        this.endedAt = null;
        this.setStatus('Ready', 'waiting');
        break;
      case 'UserPromptSubmit': {
        // Injected notices (e.g. "<task-notification>") are not real prompts.
        const injected = (p.prompt ?? '').trimStart().startsWith('<');
        if (!this.title && p.prompt && !injected) this.title = clip(p.prompt, 40);
        if (!injected && (this.phase === 'done' || this.phase === 'waiting')) this.helpers.clearFinished(); // new human turn
        this.endedAt = null;
        this.setStatus('Thinking…', 'working');
        break;
      }
      case 'PreToolUse':
        this.helpers.onParentTool(p);
        this.onPreTool(p);
        break;
      case 'PostToolUse':
        this.helpers.onParentTool(p);
        this.onPostTool(p, 'done');
        break;
      case 'PostToolUseFailure':
        this.helpers.onParentTool(p);
        this.onPostTool(p, 'failed');
        break;
      case 'Notification':
        this.onNotification(p);
        break;
      case 'Stop':
        this.finishRunningSteps();
        this.setStatus('Done — your turn', 'done');
        break;
      case 'SessionEnd':
        this.finishRunningSteps();
        this.pending = null;
        this.endedAt = Date.now();
        this.setStatus('Session ended', 'ended');
        break;
      default:
        break;
    }
  }

  setPending(prompt: PendingPrompt | null, statusAfter?: string): void {
    const previous = this.pending;
    this.pending = prompt;
    this.updatedAt = Date.now();
    if (prompt?.kind === 'permission') this.setStatus(`Needs permission · ${prompt.toolName}`, 'needs-you', true);
    else if (prompt?.kind === 'question') this.setStatus('Has a question for you', 'needs-you', true);
    else if (prompt?.kind === 'reply') this.setStatus('Done — reply here or in VS Code', 'done');
    else if (statusAfter) this.setStatus(statusAfter, 'working', true);
    // Cleared without an answer: hand back to the normal state.
    else if (previous?.kind === 'reply') this.setStatus('Done — your turn', 'done');
    else if (previous) this.setStatus('Answer in VS Code', 'needs-you', true);
  }

  /** Claude Code did not act on what meetUp sent: point the user at VS Code. */
  markIgnored(kind: ContractKind): void {
    this.pending = null;
    this.updatedAt = Date.now();
    const what = kind === 'permission' ? 'decision' : kind === 'answer' ? 'answer' : 'reply';
    this.setStatus(`Claude Code ignored your ${what} — use VS Code`, 'needs-you', true);
  }

  /** Returns true if the model changed. */
  setModel(id: string): boolean {
    const clean = modelIdOf(id);
    if (!clean || clean === this.model) return false;
    this.model = clean;
    return true;
  }

  hasTitle(): boolean {
    return this.title.length > 0;
  }

  /** Fallback title (e.g. recovered from the transcript); never overrides a real one. */
  setTitleIfMissing(title: string): void {
    if (!this.title) this.title = clip(title, 40);
  }

  pendingPrompt(): PendingPrompt | null {
    return this.pending;
  }

  view(): SessionView {
    const progress = this.progress();
    const project = this.cwd ? titleCase(basename(this.cwd)) : 'Claude';
    const { status, phase } = this.liveState();
    return {
      id: this.id,
      title: this.title || 'New session',
      project,
      status,
      statusHighlight: this.highlight,
      phase,
      progressDone: progress.done,
      progressTotal: progress.total,
      progressLabel: progress.label,
      steps: this.stepsView(),
      terminal: this.terminal,
      pending: this.pending,
      helpers: this.helpers.views(this.colorIndex),
      colorIndex: this.colorIndex,
      canJump: canJumpTo(this.host, this.cwd),
      model: this.model,
      updatedAt: this.updatedAt,
    };
  }

  /**
   * While any helper still works the agent IS working, even if the parent's
   * turn ended (background subagents) — so the robot keeps typing. A prompt
   * that needs the user always wins.
   */
  private liveState(): { status: string; phase: SessionPhase } {
    const active = this.helpers.activeCount();
    if (active === 0 || this.phase === 'needs-you' || this.phase === 'ended' || this.pending?.kind === 'reply') {
      return { status: this.status, phase: this.phase };
    }
    const n = `${active} helper${active === 1 ? '' : 's'}`;
    return { status: this.phase === 'working' ? `${n} working` : `Waiting on ${n}`, phase: 'working' };
  }

  /** Task list progress; with no task list, helpers done / helpers launched. */
  private progress(): { done: number; total: number; label: string } {
    const tasks = this.tasks.progress();
    if (tasks.total > 0) return tasks;
    const helpers = this.helpers.views(this.colorIndex);
    if (helpers.length === 0) return tasks;
    return { done: helpers.filter((h) => h.phase === 'done').length, total: helpers.length, label: 'helpers done' };
  }

  private stepsView(): readonly Step[] {
    const tasks = this.tasks.list();
    if (tasks.length === 0) return this.steps.slice(-12);
    return tasks.map((t) => ({
      id: `task-${t.id}`,
      label: t.status === 'in_progress' ? t.activeForm || t.subject : t.subject,
      status: t.status === 'completed' ? 'done' : t.status === 'in_progress' ? 'running' : 'pending',
      at: this.updatedAt,
    }));
  }

  private onPreTool(p: HookPayload): void {
    const tool = p.tool_name ?? 'tool';
    if (TASK_TOOLS.has(tool)) {
      this.tasks.apply(tool, p.tool_input);
      const label = this.tasks.progress().label;
      if (label) this.setStatus(label, 'working');
      return;
    }
    const d = describeTool(tool, p.tool_input);
    this.finishRunningSteps();
    this.steps.push({ id: p.tool_use_id ?? `s${++this.stepSeq}`, label: d.step, status: 'running', at: Date.now() });
    if (this.steps.length > MAX_STEPS) this.steps.shift();
    if (tool === 'Bash') this.terminal = { command: clip(d.detail, 120), output: 'running…' };
    this.setStatus(d.status, 'working');
  }

  private onPostTool(p: HookPayload, status: 'done' | 'failed'): void {
    const tool = p.tool_name ?? '';
    if (TASK_TOOLS.has(tool)) return;
    const step = [...this.steps].reverse().find((s) => (p.tool_use_id ? s.id === p.tool_use_id : s.status === 'running'));
    if (step) this.steps = this.steps.map((s) => (s === step ? { ...s, status } : s));
    if (tool === 'Bash' && this.terminal) {
      const r = typeof p.tool_response === 'object' && p.tool_response !== null ? (p.tool_response as Record<string, unknown>) : {};
      const out = [r.stdout, r.stderr, r.output].find((v): v is string => typeof v === 'string' && v.trim().length > 0);
      this.terminal = { command: this.terminal.command, output: out ? lastLine(out) : status === 'failed' ? 'failed' : 'done' };
    }
  }

  private onNotification(p: HookPayload): void {
    if (p.notification_type === 'idle_prompt') this.setStatus('Waiting for you', 'waiting');
    else if (p.notification_type === 'permission_prompt' && !this.pending) {
      this.setStatus(clip(p.message ?? 'Needs your permission in VS Code'), 'needs-you', true);
    }
  }

  private finishRunningSteps(): void {
    this.steps = this.steps.map((s) => (s.status === 'running' ? { ...s, status: 'done' } : s));
  }

  private setStatus(status: string, phase: SessionPhase, highlight = false): void {
    this.status = status;
    this.phase = phase;
    this.highlight = highlight;
  }
}
