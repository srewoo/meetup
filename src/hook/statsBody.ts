// Picks the per-session facts meetUp shows out of Claude Code's status-line
// JSON. Only well-typed values are copied, so one odd field never makes the
// server reject the whole report. Paths (cwd, transcript, project dir) are
// never copied; the worktree and agent are names, not paths.

type Obj = Record<string, unknown>;

export function obj(v: unknown): Obj | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : null;
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);
const int = (v: unknown): number | undefined => (Number.isInteger(v) && (v as number) >= 0 ? (v as number) : undefined);
const bool = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined);
const text = (v: unknown, max = 200): string | undefined => (typeof v === 'string' && v.length > 0 ? v.slice(0, max) : undefined);
const word = (v: unknown): string | undefined => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(v) ? v : undefined);

function prOf(v: unknown): Obj | undefined {
  const pr = obj(v);
  const number = int(pr?.number);
  const url = typeof pr?.url === 'string' && pr.url.startsWith('https://') && pr.url.length <= 500 ? pr.url : undefined;
  if (!number || !url) return undefined;
  return { number, url, review_state: word(pr?.review_state) };
}

function cacheOf(v: unknown): Obj {
  const c = obj(v);
  const expires = int(c?.expires_at);
  return { cache_warm: bool(c?.warm), cache_expires_at: expires && expires > 0 ? expires : undefined };
}

/** Undefined fields are dropped by JSON.stringify; returns undefined if empty. */
export function statsOf(json: Obj): Obj | undefined {
  const cost = obj(json.cost);
  const stats: Obj = {
    name: text(json.session_name),
    cost_usd: num(cost?.total_cost_usd),
    duration_ms: num(cost?.total_duration_ms),
    api_duration_ms: num(cost?.total_api_duration_ms),
    lines_added: int(cost?.total_lines_added),
    lines_removed: int(cost?.total_lines_removed),
    effort: word(obj(json.effort)?.level),
    fast_mode: bool(json.fast_mode),
    thinking: bool(obj(json.thinking)?.enabled),
    ...cacheOf(json.prompt_cache),
    pr: prOf(json.pr),
    worktree: text(obj(json.workspace)?.git_worktree),
    agent: text(obj(json.agent)?.name),
  };
  return Object.values(stats).some((v) => v !== undefined) ? stats : undefined;
}

/** rate_limits.spend_limit, or undefined. */
export function spendOf(v: unknown): Obj | undefined {
  const s = obj(v);
  const used = num(s?.used_percentage);
  const resets = int(s?.resets_at);
  if (used === undefined || !resets) return undefined;
  const period = typeof s?.period === 'string' && /^[a-z_]{1,20}$/.test(s.period) ? s.period : undefined;
  return { used_percentage: used, resets_at: resets, used_usd: num(s?.used_usd), limit_usd: num(s?.limit_usd), period };
}
