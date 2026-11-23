import { z } from 'zod';

// Per-session facts Claude Code hands its status line (cost, lines changed,
// prompt-cache state, PR, effort…). statusline.js picks them out (usageBody.ts)
// and the server validates them here. Every field is optional: older Claude
// Code versions send fewer. Docs: https://code.claude.com/docs/en/statusline

const name = z.string().min(1).max(200);
const word = z.string().regex(/^[A-Za-z0-9_-]{1,32}$/);
const count = z.number().int().min(0).max(100_000_000);
const ms = z.number().finite().min(0).max(1e11);

/** Opened with shell.openExternal, so only plain https links are accepted. */
export const prUrlSchema = z
  .string()
  .max(500)
  .url()
  .refine((u) => u.startsWith('https://'), 'https only');

export const sessionStatsSchema = z
  .object({
    /** /rename name of the session. */
    name: name.optional(),
    cost_usd: z.number().finite().min(0).max(1_000_000).optional(),
    duration_ms: ms.optional(),
    api_duration_ms: ms.optional(),
    lines_added: count.optional(),
    lines_removed: count.optional(),
    effort: word.optional(),
    fast_mode: z.boolean().optional(),
    thinking: z.boolean().optional(),
    cache_warm: z.boolean().optional(),
    /** Unix epoch seconds when the prompt cache goes cold. */
    cache_expires_at: z.number().int().positive().optional(),
    pr: z
      .object({ number: z.number().int().positive(), url: prUrlSchema, review_state: word.optional() })
      .strict()
      .optional(),
    worktree: name.optional(),
    agent: name.optional(),
  })
  .strict();

export type SessionStatsReport = z.infer<typeof sessionStatsSchema>;

/** What the widget shows; fields Claude Code did not send are null. */
export interface SessionStats {
  readonly costUsd: number | null;
  readonly durationMs: number | null;
  readonly apiDurationMs: number | null;
  readonly linesAdded: number | null;
  readonly linesRemoved: number | null;
  readonly effort: string | null;
  readonly fastMode: boolean;
  readonly thinking: boolean | null;
  /** null when Claude Code reports no cache state. */
  readonly cacheWarm: boolean | null;
  /** Epoch ms. */
  readonly cacheExpiresAt: number | null;
  readonly pr: { readonly number: number; readonly url: string; readonly reviewState: string | null } | null;
  readonly worktree: string | null;
  readonly agent: string | null;
}

export function toStats(r: SessionStatsReport): SessionStats {
  return {
    costUsd: r.cost_usd ?? null,
    durationMs: r.duration_ms ?? null,
    apiDurationMs: r.api_duration_ms ?? null,
    linesAdded: r.lines_added ?? null,
    linesRemoved: r.lines_removed ?? null,
    effort: r.effort ?? null,
    fastMode: r.fast_mode === true,
    thinking: r.thinking ?? null,
    cacheWarm: r.cache_warm ?? null,
    cacheExpiresAt: r.cache_expires_at !== undefined ? r.cache_expires_at * 1000 : null,
    pr: r.pr ? { number: r.pr.number, url: r.pr.url, reviewState: r.pr.review_state ?? null } : null,
    worktree: r.worktree ?? null,
    agent: r.agent ?? null,
  };
}
