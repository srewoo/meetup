import type { ContextView } from '../shared/contextWindow';
import type { HelperView, PendingPrompt, SessionPhase } from '../shared/types';
import { clip } from './describeTool';

// Small pieces of per-session state with their own rules.

const MODEL_ID = /^[A-Za-z0-9._:@\-[\]]{1,100}$/;

/** Accepts "claude-…" or { id: "claude-…" }; anything else is ignored. */
export function modelIdOf(value: unknown): string | null {
  const raw = typeof value === 'object' && value !== null ? (value as { id?: unknown }).id : value;
  return typeof raw === 'string' && MODEL_ID.test(raw) ? raw : null;
}

/** How full the context window is, from the status line (exact) or the transcript (estimate). */
export class ContextMeter {
  private value: ContextView | null = null;
  /** After compaction the transcript's last token count is stale until the next reply. */
  private stale = false;

  view(): ContextView | null {
    return this.value;
  }

  /** Exact fill reported by the status line. Returns true if it changed. */
  setPercent(percent: number, window: number): boolean {
    this.stale = false;
    return this.replace({ percent, tokens: null, window, exact: true });
  }

  /**
   * Fill from transcript token counts. A window size the status line already
   * reported for this session beats the caller's guess.
   */
  setTokens(tokens: number, guessWindow: number): boolean {
    if (this.stale) return false;
    const exact = this.value?.exact === true;
    const window = exact && this.value ? this.value.window : guessWindow;
    const percent = Math.min(100, (tokens / window) * 100);
    return this.replace({ percent, tokens, window, exact });
  }

  /** PostCompact: forget the old fill until a fresh number arrives. */
  compacted(): void {
    this.value = null;
    this.stale = true;
  }

  /** A new model reply exists, so the transcript is current again. */
  fresh(): void {
    this.stale = false;
  }

  private replace(next: ContextView): boolean {
    const c = this.value;
    if (c && Math.round(c.percent) === Math.round(next.percent) && c.window === next.window && c.exact === next.exact) return false;
    this.value = next;
    return true;
  }
}

/** The model in use and how full its context window is. */
export class SessionFacts {
  model: string | null = null;
  readonly context = new ContextMeter();

  /** Returns true if the model changed. */
  setModel(id: unknown): boolean {
    const clean = modelIdOf(id);
    if (!clean || clean === this.model) return false;
    this.model = clean;
    return true;
  }
}

/** Where a title came from; a stronger source replaces a weaker one. */
export const TitleRank = { prompt: 1, named: 2 } as const;
type Rank = (typeof TitleRank)[keyof typeof TitleRank];

/**
 * Session title. A name (hook session_title, status-line /rename) always
 * wins and can change; a prompt-derived title is set once and never replaces one.
 */
export class SessionTitle {
  private text = '';
  private rank = 0;

  set(text: string, rank: Rank): boolean {
    if (rank < this.rank || (rank === this.rank && rank !== TitleRank.named && this.text)) return false;
    const next = clip(text, 40);
    const changed = next !== this.text;
    this.text = next;
    this.rank = rank;
    return changed;
  }

  get(): string {
    return this.text;
  }
}

export interface Progress {
  readonly done: number;
  readonly total: number;
  readonly label: string;
}

/** Task list progress; with no task list, helpers done / helpers launched. */
export function progressOf(tasks: Progress, helpers: readonly HelperView[]): Progress {
  if (tasks.total > 0 || helpers.length === 0) return tasks;
  const failed = helpers.filter((h) => h.failed).length;
  const label = failed > 0 ? `helpers done · ${failed} failed` : 'helpers done';
  return { done: helpers.filter((h) => h.phase === 'done').length, total: helpers.length, label };
}

/**
 * While any helper still works the agent IS working, even if the parent's
 * turn ended (background subagents) — so the robot keeps typing. A prompt
 * that needs the user always wins.
 */
export function liveStateOf(status: string, phase: SessionPhase, pending: PendingPrompt | null, active: number): { status: string; phase: SessionPhase } {
  if (active === 0 || phase === 'needs-you' || phase === 'ended' || pending?.kind === 'reply') return { status, phase };
  const n = `${active} helper${active === 1 ? '' : 's'}`;
  return { status: phase === 'working' ? `${n} working` : `Waiting on ${n}`, phase: 'working' };
}

const WAITING: ReadonlySet<SessionPhase> = new Set(['needs-you', 'done', 'waiting']);

/**
 * When the agent started waiting on the user. Tracks the phase the widget
 * actually shows (helpers keep an agent "working" after its own turn ended),
 * so the clock starts when the last helper finishes, not at Stop.
 */
export class PhaseClock {
  private phase: SessionPhase | null = null;
  private since = 0;

  constructor(private readonly now: () => number = Date.now) {}

  waitingSince(shown: SessionPhase): number | null {
    // needs-you → done keeps counting: the user still hasn't come back.
    const stillWaiting = this.phase !== null && WAITING.has(this.phase) && WAITING.has(shown);
    if (shown !== this.phase && !stillWaiting) this.since = this.now();
    this.phase = shown;
    return WAITING.has(shown) ? this.since : null;
  }
}
