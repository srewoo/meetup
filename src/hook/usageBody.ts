// Extracts only what meetUp shows from Claude Code's status-line JSON: plan
// usage windows (5-hour, weekly, spend cap), this session's context-window
// fill, and per-session facts (statsBody.ts). Paths (cwd, transcript, project
// dir) are never sent. The relay only ever goes to 127.0.0.1.

import { obj, spendOf, statsOf } from './statsBody';

type Obj = Record<string, unknown>;

function windowOf(v: unknown): Obj | undefined {
  const w = obj(v);
  return w ? { used_percentage: w.used_percentage, resets_at: w.resets_at } : undefined;
}

function contextOf(json: Obj): Obj | undefined {
  const cw = obj(json.context_window);
  if (!cw || typeof cw.used_percentage !== 'number' || typeof cw.context_window_size !== 'number') return undefined;
  const model = obj(json.model)?.id;
  return {
    used_percentage: cw.used_percentage,
    window_size: cw.context_window_size,
    ...(typeof model === 'string' ? { model } : {}),
  };
}

/** The relay body, or null when there is nothing worth sending. */
export function usageBody(raw: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const json = obj(parsed);
  if (!json) return null;
  const limits = obj(json.rate_limits);
  const five_hour = windowOf(limits?.five_hour);
  const seven_day = windowOf(limits?.seven_day);
  const spend_limit = spendOf(limits?.spend_limit);
  const rate_limits = five_hour || seven_day || spend_limit ? { five_hour, seven_day, spend_limit } : undefined;
  const sessionId = typeof json.session_id === 'string' ? json.session_id : undefined;
  // Per-session data is useless without the session it belongs to.
  const context = sessionId ? contextOf(json) : undefined;
  const stats = sessionId ? statsOf(json) : undefined;
  if (!rate_limits && !context && !stats) return null;
  return JSON.stringify({ ...(sessionId ? { session_id: sessionId } : {}), rate_limits, context, stats });
}
