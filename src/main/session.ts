import type { HookPayload, HostInfo } from '../shared/hookEvent';
import type { SessionStats } from '../shared/sessionStats';
import { workspaceOf } from '../shared/workspace';
import type { ContractKind, PendingPrompt, PermissionMode, SessionPhase, SessionView, Step } from '../shared/types';
import { clip, TASK_TOOLS } from './describeTool';
import { DenialTracker } from './denials';
import { canJumpTo } from './focus';
import { HelperTracker } from './helpers';
import { ContextMeter, modelIdOf, PhaseClock, SessionTitle, TitleRank } from './sessionParts';
import { endStatus, notificationStatus, permissionModeOf, startStatus, stopFailureStatus, type StatusUpdate } from './sessionText';
import { StepTracker } from './stepTracker';
import { TaskTracker } from './taskTracker';

// One Claude Code session as seen through its hook events.

export class Session {
  readonly id: string;
  cwd = '';
  host: HostInfo = {};
  updatedAt = Date.now();
  endedAt: number | null = null;

  private readonly title = new SessionTitle();
  private status = 'Starting up';
  private highlight = false;
  private phase: SessionPhase = 'waiting';
  private readonly steps = new StepTracker();
  private readonly tasks = new TaskTracker();
  private readonly helpers = new HelperTracker();
  private pending: PendingPrompt | null = null;
  private model: string | null = null;
  private readonly context = new ContextMeter();
  private failures = 0;
  private permissionMode: PermissionMode | null = null;
  private stats: SessionStats | null = null;
  private readonly denials = new DenialTracker();
  private readonly clock = new PhaseClock();
  pinned = false;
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
    if (p.session_title) this.title.set(p.session_title, TitleRank.named);
    const fromHook = modelIdOf(p.model) ?? modelIdOf(p.to_model); // to_model: PostModelSwitch
    if (fromHook) this.model = fromHook;

    if (p.hook_event_name === 'PostToolUseFailure') this.failures++;
    this.denials.apply(p); // before the subagent split: helpers get denied too
    // Events from inside a subagent belong to that helper, not the parent.
    if (p.agent_id) {
      this.helpers.onHelperEvent(p);
      return;
    }
    const mode = permissionModeOf(p.permission_mode);
    if (mode !== undefined) this.permissionMode = mode;
    this.onEvent(p);
  }

  private onEvent(p: HookPayload): void {
    switch (p.hook_event_name) {
      case 'SessionStart':
        this.endedAt = null;
        this.setStatus(startStatus(p.source), 'waiting');
        break;
      case 'UserPromptSubmit':
        this.onPrompt(p);
        break;
      case 'PreToolUse':
        this.helpers.onParentTool(p);
        this.onPreTool(p);
        break;
      case 'PostToolUse':
      case 'PostToolUseFailure':
        this.helpers.onParentTool(p);
        this.context.fresh();
        if (!TASK_TOOLS.has(p.tool_name ?? '')) this.steps.finish(p, p.hook_event_name === 'PostToolUse' ? 'done' : 'failed');
        break;
      case 'PermissionDenied':
        this.steps.blocked(p);
        this.setStatus(`Auto mode blocked ${p.tool_name ?? 'a tool'}`, 'working');
        break;
      case 'Notification':
        this.onNotification(p);
        break;
      case 'PreCompact':
        this.setStatus(p.trigger === 'auto' ? 'Auto-compacting context…' : 'Compacting context…', 'working');
        break;
      case 'PostCompact':
        this.context.compacted();
        // Auto compaction happens mid-turn and Claude carries on; /compact leaves it idle.
        this.setStatus('Context compacted', p.trigger === 'auto' ? 'working' : 'waiting');
        break;
      case 'Stop':
        this.context.fresh();
        this.steps.finishRunning();
        this.setStatus('Done — your turn', 'done');
        break;
      case 'StopFailure':
        this.steps.finishRunning();
        this.update(stopFailureStatus(p.error));
        break;
      case 'SessionEnd':
        this.steps.finishRunning();
        this.pending = null;
        this.endedAt = Date.now();
        this.setStatus(endStatus(p.reason), 'ended');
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

  /** Exact fill reported by the status line. Returns true if it changed. */
  setContextPercent(percent: number, window: number): boolean {
    return this.context.setPercent(percent, window);
  }

  /** Estimated fill from the transcript. Returns true if it changed. */
  setContextTokens(tokens: number, guessWindow: number): boolean {
    return this.context.setTokens(tokens, guessWindow);
  }

  /** Status-line facts; a /rename name becomes the title. Returns true if anything changed. */
  setStats(stats: SessionStats, name: string | undefined): boolean {
    const changed = JSON.stringify(stats) !== JSON.stringify(this.stats);
    this.stats = stats;
    const renamed = name ? this.title.set(name, TitleRank.named) : false;
    return changed || renamed;
  }

  prUrl(): string | null {
    return this.stats?.pr?.url ?? null;
  }

  currentModel(): string | null {
    return this.model;
  }

  hasTitle(): boolean {
    return this.title.get().length > 0;
  }

  /** Fallback title (e.g. recovered from the transcript); never overrides a real one. */
  setTitleIfMissing(title: string): void {
    this.title.set(title, TitleRank.prompt);
  }

  hasDenialRule(rule: string): boolean {
    return this.denials.has(rule);
  }

  pendingPrompt(): PendingPrompt | null {
    return this.pending;
  }

  view(): SessionView {
    const progress = this.progress();
    const { repo, worktree } = workspaceOf(this.cwd, this.stats?.worktree ?? null);
    const { status, phase } = this.liveState();
    return {
      id: this.id,
      title: this.title.get() || 'New session',
      project: repo,
      repo,
      worktree,
      status,
      statusHighlight: this.highlight,
      phase,
      progressDone: progress.done,
      progressTotal: progress.total,
      progressLabel: progress.label,
      steps: this.stepsView(),
      terminal: this.steps.terminal(),
      pending: this.pending,
      helpers: this.helpers.views(this.colorIndex),
      colorIndex: this.colorIndex,
      canJump: canJumpTo(this.host, this.cwd),
      model: this.model,
      context: this.context.view(),
      failures: this.failures,
      permissionMode: this.permissionMode,
      stats: this.stats,
      waitingSince: this.clock.waitingSince(phase),
      blocked: this.denials.total(),
      denials: this.denials.views(),
      pinned: this.pinned,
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
    const failed = helpers.filter((h) => h.failed).length;
    const label = failed > 0 ? `helpers done · ${failed} failed` : 'helpers done';
    return { done: helpers.filter((h) => h.phase === 'done').length, total: helpers.length, label };
  }

  private stepsView(): readonly Step[] {
    return this.tasks.list().length > 0 ? this.tasks.asSteps(this.updatedAt) : this.steps.recent(12);
  }

  private onPrompt(p: HookPayload): void {
    // Injected notices (e.g. "<task-notification>") are not real prompts.
    const injected = (p.prompt ?? '').trimStart().startsWith('<');
    if (p.prompt && !injected) this.title.set(p.prompt, TitleRank.prompt);
    if (!injected && (this.phase === 'done' || this.phase === 'waiting')) this.helpers.clearFinished(); // new human turn
    if (!injected) this.failures = 0;
    this.endedAt = null;
    this.setStatus('Thinking…', 'working');
  }

  private onPreTool(p: HookPayload): void {
    const tool = p.tool_name ?? 'tool';
    if (TASK_TOOLS.has(tool)) {
      this.tasks.apply(tool, p.tool_input);
      const label = this.tasks.progress().label;
      if (label) this.setStatus(label, 'working');
      return;
    }
    this.setStatus(this.steps.start(p), 'working');
  }

  private onNotification(p: HookPayload): void {
    if (p.notification_type === 'permission_prompt') {
      if (!this.pending) this.setStatus(clip(p.message ?? 'Needs your permission in VS Code'), 'needs-you', true);
      return;
    }
    const next = notificationStatus(p.notification_type, p.message);
    if (next) this.update(next);
  }

  private update(u: StatusUpdate): void {
    this.setStatus(u.status, u.phase, u.highlight);
  }

  private setStatus(status: string, phase: SessionPhase, highlight = false): void {
    this.status = status;
    this.phase = phase;
    this.highlight = highlight;
  }
}
