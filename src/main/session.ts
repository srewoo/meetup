import type { HookPayload, HostInfo } from '../shared/hookEvent';
import type { SessionStats } from '../shared/sessionStats';
import { workspaceOf } from '../shared/workspace';
import type { ContractKind, PendingPrompt, PermissionMode, SessionPhase, SessionView, Step } from '../shared/types';
import { clip, TASK_TOOLS } from './describeTool';
import { DenialTracker } from './denials';
import { canJumpTo } from './focus';
import { HelperTracker } from './helpers';
import { ContextMeter, liveStateOf, modelIdOf, PhaseClock, progressOf, SessionTitle, TitleRank } from './sessionParts';
import { Freshness } from './sessionFreshness';
import type { TranscriptState } from './transcriptTurn';
import { endStatus, ignoredStatus, notificationStatus, pendingStatus, permissionModeOf, startStatus, stopFailureStatus, type StatusUpdate } from './sessionText';
import { StepTracker } from './stepTracker';
import { TaskTracker } from './taskTracker';

// One Claude Code session as seen through its hook events.

/** A discovered session whose transcript moved this recently counts as working. */
const SEED_ACTIVE_MS = 3 * 60_000;

export class Session {
  readonly id: string;
  cwd = '';
  host: HostInfo = {};
  updatedAt = Date.now();
  endedAt: number | null = null;
  /** Main-thread transcript, for the periodic reconcile. */
  transcriptPath: string | null = null;
  private readonly freshness = new Freshness();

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
    if (p.transcript_path && !p.agent_id) this.transcriptPath = p.transcript_path;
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
    const next = pendingStatus(prompt, previous, statusAfter);
    if (next) this.update(next);
  }

  /** Claude Code did not act on what meetUp sent: point the user at VS Code. */
  markIgnored(kind: ContractKind): void {
    this.pending = null;
    this.updatedAt = Date.now();
    this.update(ignoredStatus(kind));
  }

  /** Periodic transcript check. A turn that ended after our last hook means Stop was lost. True if the view changed. */
  reconcile(t: TranscriptState): boolean {
    const silentBefore = this.freshness.hooksSilent(this.updatedAt);
    const moved = this.freshness.seen(t.modifiedAt);
    const ended = t.turnEndedAt !== null && this.phase === 'working' && this.pending === null && t.turnEndedAt > this.updatedAt;
    if (ended) {
      this.steps.finishRunning();
      this.setStatus('Done — your turn', 'done');
    }
    return ended || (moved && this.phase === 'working') || silentBefore !== this.freshness.hooksSilent(this.updatedAt);
  }

  /** A session found on disk at startup, before any hook from it. */
  seed(path: string, t: TranscriptState, now: number): void {
    this.transcriptPath = path;
    if (t.cwd) this.cwd = t.cwd;
    this.updatedAt = t.modifiedAt;
    this.freshness.seen(t.modifiedAt);
    if (t.turnEndedAt !== null) this.setStatus('Done — your turn', 'done');
    else if (t.turnOpen && now - t.modifiedAt < SEED_ACTIVE_MS) this.setStatus('Working…', 'working');
    else this.setStatus('Idle', 'waiting');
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
    const progress = progressOf(this.tasks.progress(), this.helpers.views(this.colorIndex));
    const { repo, worktree } = workspaceOf(this.cwd, this.stats?.worktree ?? null);
    const { status, phase } = liveStateOf(this.status, this.phase, this.pending, this.helpers.activeCount());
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
      quietSince: this.freshness.quietSince(phase, this.updatedAt),
      hooksSilent: this.freshness.hooksSilent(this.updatedAt),
      updatedAt: this.updatedAt,
    };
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
