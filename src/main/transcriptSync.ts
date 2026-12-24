import { defaultWindow } from '../shared/contextWindow';
import type { Session } from './session';
import type { Activity } from './transcriptActivity';
import type { TranscriptState } from './transcriptTurn';

// Keeps sessions current from their transcripts: title, model, context fill,
// turn state and (for a session found on disk) its recent steps. Hooks are
// fire-and-forget and can be lost, late, or not loaded in a session at all;
// the transcript is what Claude Code actually did. Every read is best-effort:
// a failure leaves the session as the hooks described it.

/** Re-read a session's transcript tail for its model at most this often. */
const MODEL_REFRESH_MS = 10_000;
/** Context-window sizes Claude Code reported, per model (bounded). */
const MAX_KNOWN_WINDOWS = 20;

export interface TranscriptReaders {
  readonly title: (path: string) => Promise<string | null>;
  readonly model: (path: string) => Promise<string | null>;
  readonly context: (path: string) => Promise<number | null>;
  readonly state: (path: string) => Promise<TranscriptState | null>;
  readonly activity: (path: string) => Promise<Activity | null>;
}

export class TranscriptSync {
  private readonly titleLookups = new Set<string>();
  private readonly modelCheckedAt = new Map<string, number>();
  private readonly windows = new Map<string, number>();

  /**
   * isCurrent: the session is still the one registered under its id (reads
   * are async; it may have been dismissed meanwhile). changed: redraw.
   */
  constructor(
    private readonly readers: TranscriptReaders,
    private readonly now: () => number,
    private readonly isCurrent: (session: Session) => boolean,
    private readonly changed: () => void,
  ) {}

  forget(sessionId: string): void {
    this.titleLookups.delete(sessionId);
    this.modelCheckedAt.delete(sessionId);
  }

  /** A context-window size a status line reported for a model. */
  learnWindow(model: string, size: number): void {
    if (!this.windows.has(model) && this.windows.size >= MAX_KNOWN_WINDOWS) this.windows.clear();
    this.windows.set(model, size);
  }

  /** One transcript lookup per untitled session. */
  recoverTitle(session: Session, path: string | undefined): void {
    if (session.hasTitle() || !path || this.titleLookups.has(session.id)) return;
    this.titleLookups.add(session.id);
    void this.readers
      .title(path)
      .then((title) => {
        if (!title || !this.isCurrent(session) || session.hasTitle()) return;
        session.setTitleIfMissing(title);
        this.changed();
      })
      .catch(() => undefined);
  }

  /** Model and context fill from the transcript tail. Throttled unless forced. */
  refreshModel(session: Session, path: string | undefined, force = false): void {
    if (!path) return;
    const last = this.modelCheckedAt.get(session.id);
    const t = this.now();
    if (!force && last !== undefined && t - last < MODEL_REFRESH_MS) return;
    this.modelCheckedAt.set(session.id, t);
    void this.readers
      .model(path)
      .then((model) => {
        if (model && this.isCurrent(session) && session.facts.setModel(model)) this.changed();
      })
      .catch(() => undefined);
    void this.readers
      .context(path)
      .then((tokens) => {
        if (tokens === null || !this.isCurrent(session)) return;
        const { model } = session.facts;
        const window = (model ? this.windows.get(model) : undefined) ?? defaultWindow(model, tokens);
        if (session.facts.context.setTokens(tokens, window)) this.changed();
      })
      .catch(() => undefined);
  }

  /** Turn state: a lost Stop, a turn that began without a hook, and the quiet / no-hooks warnings. */
  catchUp(session: Session): void {
    const path = session.transcriptPath;
    if (session.endedAt !== null || !path) return;
    void this.readers
      .state(path)
      .then((t) => {
        if (t !== null && this.isCurrent(session) && session.reconcile(t, this.now())) this.changed();
      })
      .catch(() => undefined);
  }

  /** Recent steps for a session found on disk (hooks never told us about them). */
  restore(session: Session, path: string): void {
    void this.readers
      .activity(path)
      .then((a) => {
        if (a !== null && this.isCurrent(session) && session.restore(a)) this.changed();
      })
      .catch(() => undefined);
  }
}
