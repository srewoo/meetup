import type { UsageReport } from '../shared/usage';

// Which usage readings can be believed. Limits are per account, but a session
// only knows the numbers from its own last API response, and an idle session
// keeps re-sending them every time its status line redraws. So a reading is
// "fresh" only when the session provably heard from the API since its previous
// report: its API time or cost grew, or the window's numbers changed.
// A session's first report proves nothing (it may have been idle for hours).

export type WindowKind = 'five_hour' | 'seven_day' | 'spend_limit';

/** fresh: just confirmed by the API. unverified: age unknown. anonymous: no session id (old relay). */
export type Trust = 'fresh' | 'unverified' | 'anonymous';

const MAX_SESSIONS = 200;

interface Seen {
  readonly apiMs: number;
  readonly costUsd: number;
  readonly windows: Readonly<Record<WindowKind, string>>;
}

const KINDS: readonly WindowKind[] = ['five_hour', 'seven_day', 'spend_limit'];

function signature(report: UsageReport, kind: WindowKind): string {
  const w = report.rate_limits?.[kind];
  return w ? `${w.used_percentage}@${w.resets_at}` : '';
}

export class ReportMemory {
  private readonly seen = new Map<string, Seen>();

  /** Trust for each window of this report; also remembers the report. */
  judge(report: UsageReport): Readonly<Record<WindowKind, Trust>> {
    const id = report.session_id;
    if (!id) return { five_hour: 'anonymous', seven_day: 'anonymous', spend_limit: 'anonymous' };
    const prev = this.seen.get(id);
    const next: Seen = {
      apiMs: report.stats?.api_duration_ms ?? prev?.apiMs ?? 0,
      costUsd: report.stats?.cost_usd ?? prev?.costUsd ?? 0,
      windows: { five_hour: signature(report, 'five_hour'), seven_day: signature(report, 'seven_day'), spend_limit: signature(report, 'spend_limit') },
    };
    this.seen.delete(id); // re-insert so eviction drops the least recent
    this.seen.set(id, next);
    if (this.seen.size > MAX_SESSIONS) this.seen.delete(this.seen.keys().next().value as string);

    const heardFromApi = prev !== undefined && (next.apiMs > prev.apiMs || next.costUsd > prev.costUsd);
    const trust = (kind: WindowKind): Trust => (prev !== undefined && (heardFromApi || next.windows[kind] !== prev.windows[kind]) ? 'fresh' : 'unverified');
    return Object.fromEntries(KINDS.map((k) => [k, trust(k)])) as Record<WindowKind, Trust>;
  }
}
