// What the History screen shows: per local day, what the agents cost and how
// many turns they finished, split by repository. Kept for HISTORY_DAYS days.

export const HISTORY_DAYS = 30;

export interface RepoTotals {
  readonly repo: string;
  readonly usd: number;
  /** Turns that finished (Stop hooks), subagents excluded. */
  readonly turns: number;
}

export interface HistoryDay {
  /** Local calendar day, "2026-12-24". */
  readonly day: string;
  readonly usd: number;
  readonly turns: number;
  /** Most expensive first. */
  readonly repos: readonly RepoTotals[];
}
