// Context-window size for a model when no status line has told us. The status
// line reports the real size (context_window.context_window_size); meetUp
// learns it per model from there and only falls back to this guess.

export const DEFAULT_WINDOW = 200_000;
export const LONG_WINDOW = 1_000_000;

/** tokens: what the context already holds; more than 200k can only fit the 1M window. */
export function defaultWindow(model: string | null, tokens = 0): number {
  return (model && /\[1m\]/i.test(model)) || tokens > DEFAULT_WINDOW ? LONG_WINDOW : DEFAULT_WINDOW;
}

/** What a session's context ring shows. */
export interface ContextView {
  /** 0–100, input tokens / window. */
  readonly percent: number;
  /** Tokens in context, when known (transcript source). */
  readonly tokens: number | null;
  readonly window: number;
  /** True when the window size came from Claude Code, not a guess. */
  readonly exact: boolean;
}
