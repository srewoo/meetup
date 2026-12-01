import { defaultWindow } from '../shared/contextWindow';
import type { Envelope, HookPayload, HostInfo } from '../shared/hookEvent';
import { compareSessions } from '../shared/listLayout';
import { toStats, type SessionStatsReport } from '../shared/sessionStats';
import type { ContractKind, PendingPrompt, SessionView } from '../shared/types';
import { Session } from './session';
import { readLastContextTokens } from './transcriptContext';
import { readLastModel } from './transcriptModel';
import { readFirstPrompt } from './transcriptTitle';
import { readTranscriptState, type TranscriptState } from './transcriptTurn';

// In-memory registry of every live Claude Code session. Bounded so a runaway
// stream of session ids can never grow memory without limit.

const MAX_SESSIONS = 50;
/** Must match PALETTE length in renderer/avatar.ts. */
export const COLOR_COUNT = 8;
const ENDED_TTL_MS = 2 * 60_000;
const IDLE_TTL_MS = 6 * 60 * 60_000;
/** Re-read a session's transcript tail for its model at most this often. */
const MODEL_REFRESH_MS = 10_000;
/** Events after which the model may have changed (a turn started or ended). */
const MODEL_EVENTS: ReadonlySet<string> = new Set(['SessionStart', 'UserPromptSubmit', 'Stop', 'PostToolUse']);

type Reader = (path: string) => Promise<string | null>;
type CountReader = (path: string) => Promise<number | null>;
type StateReader = (path: string) => Promise<TranscriptState | null>;

/** Context-window sizes Claude Code reported, per model (bounded). */
const MAX_KNOWN_WINDOWS = 20;

export interface ContextReport {
  readonly used_percentage: number;
  readonly window_size: number;
  readonly model?: string | undefined;
}

export class SessionStore {
  private readonly sessions = new Map<string, Session>();
  private readonly listeners = new Set<() => void>();
  private readonly eventListeners = new Set<(payload: HookPayload) => void>();
  private readonly titleLookups = new Set<string>();
  private readonly modelCheckedAt = new Map<string, number>();
  private readonly windows = new Map<string, number>();

  constructor(
    private readonly titleReader: Reader = readFirstPrompt,
    private readonly modelReader: Reader = readLastModel,
    private readonly now: () => number = Date.now,
    private readonly contextReader: CountReader = readLastContextTokens,
    private readonly stateReader: StateReader = readTranscriptState,
  ) {}

  /**
   * Catch-up pass from each live session's transcript, for when hook events
   * are lost or late: re-reads model and context (ignoring the throttle),
   * moves an agent stuck on "working" to done if its turn already ended, and
   * notes transcript activity for the quiet / no-hooks warnings.
   */
  reconcile(): void {
    for (const s of this.sessions.values()) {
      const path = s.transcriptPath;
      if (s.endedAt !== null || !path) continue;
      this.modelCheckedAt.delete(s.id);
      this.refreshModel(s, path);
      void this.stateReader(path)
        .then((t) => {
          if (t !== null && this.sessions.get(s.id) === s && s.reconcile(t)) this.emit();
        })
        .catch(() => undefined);
    }
  }

  /** Adds a session found on disk (startup discovery). Never replaces a live one. */
  seed(id: string, path: string, t: TranscriptState): boolean {
    if (this.sessions.has(id) || this.sessions.size >= MAX_SESSIONS) return false;
    const s = this.get(id);
    s.seed(path, t, this.now());
    this.recoverTitle(s, path);
    this.refreshModel(s, path);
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
    this.recoverTitle(session, payload.transcript_path);
    if (MODEL_EVENTS.has(payload.hook_event_name) && !payload.agent_id) this.refreshModel(session, payload.transcript_path);
    this.emit();
  }

  /** Throttled transcript-tail read; failures are ignored. */
  private refreshModel(session: Session, transcriptPath: string | undefined): void {
    if (!transcriptPath) return;
    const last = this.modelCheckedAt.get(session.id);
    const t = this.now();
    if (last !== undefined && t - last < MODEL_REFRESH_MS) return;
    this.modelCheckedAt.set(session.id, t);
    void this.modelReader(transcriptPath)
      .then((model) => {
        if (model && this.sessions.get(session.id) === session && session.setModel(model)) this.emit();
      })
      .catch(() => undefined);
    void this.contextReader(transcriptPath)
      .then((tokens) => {
        if (tokens === null || this.sessions.get(session.id) !== session) return;
        const model = session.currentModel();
        const window = (model ? this.windows.get(model) : undefined) ?? defaultWindow(model, tokens);
        if (session.setContextTokens(tokens, window)) this.emit();
      })
      .catch(() => undefined);
  }

  /** Exact context fill from a status line. Never creates a session. */
  setContext(sessionId: string, report: ContextReport): void {
    if (report.model) {
      if (!this.windows.has(report.model) && this.windows.size >= MAX_KNOWN_WINDOWS) this.windows.clear();
      this.windows.set(report.model, report.window_size);
    }
    const s = this.sessions.get(sessionId);
    if (s?.setContextPercent(report.used_percentage, report.window_size)) this.emit();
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

  /** One transcript lookup per untitled session; failures are ignored. */
  private recoverTitle(session: Session, transcriptPath: string | undefined): void {
    if (session.hasTitle() || !transcriptPath || this.titleLookups.has(session.id)) return;
    this.titleLookups.add(session.id);
    void this.titleReader(transcriptPath)
      .then((title) => {
        if (title && this.sessions.get(session.id) === session && !session.hasTitle()) {
          session.setTitleIfMissing(title);
          this.emit();
        }
      })
      .catch(() => undefined);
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
    this.titleLookups.delete(sessionId);
    this.modelCheckedAt.delete(sessionId);
    const removed = this.sessions.delete(sessionId);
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
        this.modelCheckedAt.delete(id);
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
