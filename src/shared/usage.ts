import { z } from 'zod';
import { sessionStatsSchema } from './sessionStats';

// Plan usage limits (5-hour and weekly), as Claude Code hands them to the
// status-line command. Hooks never receive them, so statusline.js relays them.
// Docs: https://code.claude.com/docs/en/statusline (rate_limits.*).

const windowSchema = z
  .object({
    used_percentage: z.number().min(0).max(1000),
    /** Unix epoch seconds. */
    resets_at: z.number().int().positive(),
  })
  .loose();

/** Monthly (or other period) spend cap on API / Enterprise plans. */
const spendSchema = z
  .object({
    used_percentage: z.number().min(0).max(1000),
    resets_at: z.number().int().positive(),
    used_usd: z.number().min(0).max(1e9).optional(),
    limit_usd: z.number().min(0).max(1e9).optional(),
    period: z.string().regex(/^[a-z_]{1,20}$/).optional(),
  })
  .strict();

/** One session's context-window fill, also from the status line. */
const contextSchema = z
  .object({
    used_percentage: z.number().min(0).max(100),
    window_size: z.number().int().positive().max(100_000_000),
    model: z.string().regex(/^[A-Za-z0-9._:@\-[\]]{1,100}$/).optional(),
  })
  .strict();

/**
 * Body of POST /usage. A malformed spend window or stats block is dropped on
 * its own (`.catch`) so it can never cost the user their 5-hour/weekly rings.
 */
export const usageReportSchema = z
  .object({
    session_id: z.string().min(1).max(200).optional(),
    rate_limits: z
      .object({
        five_hour: windowSchema.optional(),
        seven_day: windowSchema.optional(),
        spend_limit: spendSchema.optional().catch(undefined),
      })
      .loose()
      .optional(),
    context: contextSchema.optional(),
    /** Per-session facts (cost, cache, PR…); needs session_id to be used. */
    stats: sessionStatsSchema.optional().catch(undefined),
  })
  .strict();

export type UsageReport = z.infer<typeof usageReportSchema>;

export interface UsageWindow {
  /** 0–100 (can exceed 100 once a limit is passed). */
  readonly usedPercent: number;
  /** Epoch milliseconds. */
  readonly resetsAt: number;
  /**
   * Epoch ms this reading was last confirmed by a session that had just heard
   * from the API; 0 when its age is unknown (restored, or from an idle session).
   */
  readonly asOf: number;
}

export interface SpendWindow extends UsageWindow {
  readonly usedUsd: number | null;
  readonly limitUsd: number | null;
  /** e.g. "monthly". */
  readonly period: string | null;
}

export interface UsageView {
  readonly fiveHour: UsageWindow | null;
  readonly sevenDay: UsageWindow | null;
  readonly spend: SpendWindow | null;
}
