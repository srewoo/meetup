import type { Envelope, HookPayload, HostInfo } from '../shared/hookEvent';
import { compareSessions } from '../shared/listLayout';
import { toStats, type SessionStatsReport } from '../shared/sessionStats';
import type { ContractKind, PendingPrompt, SessionView } from '../shared/types';
import { Session } from './session';
import { readActivity, type Activity } from './transcriptActivity';
import { readLastContextTokens } from './transcriptContext';
import { readLastModel } from './transcriptModel';
import { TranscriptSync } from './transcriptSync';
import { readFirstPrompt } from './transcriptTitle';
import { readTranscriptState, type TranscriptState } from './transcriptTurn';

// In-memory registry of every live Claude Code session. Bounded so a runaway
// stream of session ids can never grow memory without limit.

const MAX_SESSIONS = 50;
/** Must match PALETTE length in renderer/avatar.ts. */
export const COLOR_COUNT = 8;
const ENDED_TTL_MS = 2 * 60_000;
const IDLE_TTL_MS = 6 * 60 * 60_000;
/** Sessions the user crossed off (or that ended): a late transcript write must not bring them back. */
const MAX_GONE = 200;
/** Events after which the model may have changed (a turn started or ended). */
const MODEL_EVENTS: ReadonlySet<string> = new Set(['SessionStart', 'UserPromptSubmit', 'Stop', 'PostToolUse']);

type Reader = (path: string) => Promise<string | null>;
type CountReader = (path: string) => Promise<number | null>;
type StateReader = (path: string) => Promise<TranscriptState | null>;
type ActivityReader = (path: string) => Promise<Activity | null>;

export interface ContextReport {
  readonly used_percentage: number;
  readonly window_size: number;
  readonly model?: string | undefined;
}

export class SessionStore {
  private readonly sessions = new Map<string, Session>();
  private readonly listeners = new Set<() => void>();
  private readonly eventListeners = new Set<(payload: HookPayload) => void>();
  private readonly gone = new Set<string>();
  private readonly discovering = new Set<string>();
  private readonly sync: TranscriptSync;

  constructor(
    titleReader: Reader = readFirstPrompt,
    modelReader: Reader = readLastModel,
    private readonly now: () => number = Date.now,
    contextReader: CountReader = readLastContextTokens,
    private readonly stateReader: StateReader = readTranscriptState,
    activityReader: ActivityReader = readActivity,
  ) {
    this.sync = new TranscriptSync(
      { title: titleReader, model: modelReader, context: contextReader, state: stateReader, activity: activityReader },
      now,
      (s) => this.sessions.get(s.id) === s,
      () => this.emit(),
    );
  }

  /**
   * Catch-up pass over every live session's transcript (the slow safety net
   * behind the file watcher): model, context and turn state, ignoring the throttle.
   */
  reconcile(): void {
    for (const s of this.sessions.values()) {
      if (s.endedAt !== null || !s.transcriptPath) continue;
      this.sync.refreshModel(s, s.transcriptPath, true);
      this.sync.catchUp(s);
    }
  }

  /**
   * A transcript file just changed (file watcher). A known session catches up
   * from it at once; an unknown one is a session meetUp has no hooks from, so
   * it is read and added.
   */
  touch(id: string, path: string): void {
    const s = this.sessions.get(id);
    if (s) {
      if (s.endedAt !== null) return;
      s.transcriptPath ??= path;
      this.sync.refreshModel(s, path);
      this.sync.catchUp(s);
      return;
    }
    if (this.gone.has(id) || this.discovering.has(id) || this.sessions.size >= MAX_SESSIONS) return;
    this.discovering.add(id);
    void this.stateReader(path)
      .then((t) => {
        if (t?.cwd) this.seed(id, path, t);
      })
      .catch(() => undefined)
      .finally(() => this.discovering.delete(id));
  }

  /** Adds a session found on disk (discovery). Never replaces a live one or one the user crossed off. */
  seed(id: string, path: string, t: TranscriptState): boolean {
    if (this.sessions.has(id) || this.gone.has(id) || this.sessions.size >= MAX_SESSIONS) return false;
    const s = this.get(id);
    s.seed(path, t, this.now());
    this.sync.recoverTitle(s, path);
    this.sync.refreshModel(s, path);
    this.sync.restore(s, path);
    this.emit();
    return true;
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Observe every accepted hook payload (used by the contract watch). */
  onEvent(listener: (payload: HookPayload) => void): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  apply(envelope: Envelope): void {
    const { payload, host } = envelope;
    for (const l of this.eventListeners) l(payload);
    // A late event for a session the user already crossed off and that has
    // ended should not resurrect it.
    if (payload.hook_event_name === 'SessionEnd' && !this.sessions.has(payload.session_id)) return;
    const session = this.get(payload.session_id);
    session.apply(payload, host);
    this.gone.delete(payload.session_id); // a hook from it: it is alive again
    this.sync.recoverTitle(session, payload.transcript_path);
    if (MODEL_EVENTS.has(payload.hook_event_name) && !payload.agent_id) this.sync.refreshModel(session, payload.transcript_path);
    this.emit();
  }

  /** Exact context fill from a status line. Never creates a session. */
  setContext(sessionId: string, report: ContextReport): void {
    if (report.model) this.sync.learnWindow(report.model, report.window_size);
    const s = this.sessions.get(sessionId);
    if (s?.facts.context.setPercent(report.used_percentage, report.window_size)) this.emit();
  }

  /** Cost, cache, PR… from a status line. Never creates a session. */
  setStats(sessionId: string, report: SessionStatsReport): void {
    const s = this.sessions.get(sessionId);
    if (s?.setStats(toStats(report), report.name)) this.emit();
  }

  /** The session's PR link (already validated as https when it arrived). */
  prUrl(sessionId: string): string | null {
    return this.sessions.get(sessionId)?.prUrl() ?? null;
  }

  setPending(sessionId: string, prompt: PendingPrompt | null, statusAfter?: string): void {
    const s = this.sessions.get(sessionId);
    if (!s) return;
    s.setPending(prompt, statusAfter);
    this.emit();
  }

  markIgnored(sessionId: string, kind: ContractKind): void {
    const s = this.sessions.get(sessionId);
    if (!s) return;
    s.markIgnored(kind);
    this.emit();
  }

  ensure(sessionId: string): void {
    this.get(sessionId);
  }

  dismiss(sessionId: string): boolean {
    this.sync.forget(sessionId);
    const removed = this.sessions.delete(sessionId);
    if (removed) this.markGone(sessionId);
    if (removed) this.emit();
    return removed;
  }

  location(sessionId: string): { cwd: string; host: HostInfo } | null {
    const s = this.sessions.get(sessionId);
    return s?.cwd ? { cwd: s.cwd, host: s.host } : null;
  }

  views(): readonly SessionView[] {
    return [...this.sessions.values()].map((s) => s.view()).sort(compareSessions);
  }

  /** Pin = notify once when the agent stops working (see FinishWatch). */
  setPinned(sessionId: string, pinned: boolean): void {
    const s = this.sessions.get(sessionId);
    if (!s || s.pinned === pinned) return;
    s.pinned = pinned;
    this.emit();
  }

  hasPinned(): boolean {
    for (const s of this.sessions.values()) if (s.pinned) return true;
    return false;
  }

  /** Only rules meetUp itself suggested for this session may be copied. */
  hasDenialRule(sessionId: string, rule: string): boolean {
    return this.sessions.get(sessionId)?.hasDenialRule(rule) ?? false;
  }

  /** Drops ended sessions after a grace period and long-idle ones. */
  prune(now = Date.now()): void {
    let changed = false;
    for (const [id, s] of this.sessions) {
      const ended = s.endedAt !== null && now - s.endedAt > ENDED_TTL_MS;
      const stale = now - s.updatedAt > IDLE_TTL_MS && s.pendingPrompt() === null;
      if (ended || stale) {
        this.sessions.delete(id);
        this.sync.forget(id);
        if (ended) this.markGone(id);
        changed = true;
      }
    }
    if (changed) this.emit();
  }

  private get(id: string): Session {
    let s = this.sessions.get(id);
    if (!s) {
      if (this.sessions.size >= MAX_SESSIONS) this.evictOldest();
      s = new Session(id, this.freeColor());
      this.sessions.set(id, s);
    }
    return s;
  }

  private markGone(id: string): void {
    this.gone.add(id);
    if (this.gone.size > MAX_GONE) this.gone.delete(this.gone.values().next().value as string);
  }

  /** Repository a session works in (for cost history); null if unknown. */
  repoOf(sessionId: string): string | null {
    return this.sessions.get(sessionId)?.repo() ?? null;
  }

  /** Lowest colour not used by a live session, so agents never share one
   *  until there are more agents than colours. */
  private freeColor(): number {
    const used = new Set([...this.sessions.values()].map((s) => s.colorIndex));
    for (let i = 0; i < COLOR_COUNT; i++) if (!used.has(i)) return i;
    return this.sessions.size % COLOR_COUNT;
  }

  private evictOldest(): void {
    let oldest: Session | null = null;
    for (const s of this.sessions.values()) {
      if (s.pendingPrompt() === null && (!oldest || s.updatedAt < oldest.updatedAt)) oldest = s;
    }
    if (oldest) this.sessions.delete(oldest.id);
  }

  private emit(): void {
    for (const l of this.listeners) l();
  }
}
