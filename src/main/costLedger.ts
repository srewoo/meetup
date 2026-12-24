import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { CONFIG_DIR } from '../shared/config';
import type { HistoryDay } from '../shared/history';
import { DayHistory, historySchema } from './dayHistory';
import { log } from './logger';

// Today's spend across agents. Status lines report each session's running
// total (cost_usd), so the ledger adds the increase since that session's last
// report to the current local day. Persisted (~/.meetup/cost.json) so a
// restart mid-day keeps the total and doesn't count sessions twice.
// A session first seen today counts its whole total only if it also started
// today (its reported duration says so); an older one starts from a baseline,
// because what it spent on earlier days is not today's. Still approximate:
// spend made while meetUp was closed, by a session that began before today,
// is not counted. The same increases feed the per-day history (dayHistory.ts).

export const COST_FILE = join(CONFIG_DIR, 'cost.json');
const MAX_TRACKED = 500;
const SAVE_DELAY_MS = 5_000;

const fileSchema = z
  .object({
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    totalUsd: z.number().min(0).max(1e7),
    sessions: z.record(z.string().max(200), z.number().min(0).max(1e7)),
    /** Per-day totals for the History screen; absent in files written before 0.4. */
    history: historySchema.optional(),
  })
  .strict();

type LedgerFile = z.infer<typeof fileSchema>;

/** Local calendar day, e.g. "2026-12-01". */
export function dayOf(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** What a cost report says besides the amount. */
export interface CostContext {
  /** How long the session has existed (status line total_duration_ms). */
  readonly durationMs?: number | undefined;
  readonly repo?: string | null | undefined;
}

/** Midnight (local) at the start of the day `ms` falls in. */
function startOfDay(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export class CostLedger {
  private readonly days = new DayHistory();
  private day: string;
  private total = 0;
  /** Last reported running total per session (kept across days, bounded). */
  private readonly last = new Map<string, number>();
  private timer: NodeJS.Timeout | null = null;
  private dirty = false;

  constructor(
    private readonly file: string | null = COST_FILE,
    private readonly now: () => number = Date.now,
  ) {
    this.day = dayOf(this.now());
    if (file) this.load(file);
  }

  /** A session's running cost. Returns true if today's total changed. */
  apply(sessionId: string, costUsd: number, ctx: CostContext = {}): boolean {
    if (!Number.isFinite(costUsd) || costUsd < 0) return false;
    this.rollDay();
    const prev = this.last.get(sessionId);
    this.last.delete(sessionId); // re-insert so eviction drops the least recent
    this.last.set(sessionId, costUsd);
    if (this.last.size > MAX_TRACKED) this.last.delete(this.last.keys().next().value as string);
    const delta = this.increase(prev, costUsd, ctx.durationMs);
    if (delta <= 0) return false;
    this.total += delta;
    this.days.add(this.day, ctx.repo ?? null, delta, 0);
    this.dirty = true;
    this.scheduleSave();
    return true;
  }

  /** How much of a session's running total is new spend made today. */
  private increase(prev: number | undefined, costUsd: number, durationMs: number | undefined): number {
    if (prev !== undefined) return costUsd < prev ? costUsd : costUsd - prev; // lower: a resume restarted its counter
    const t = this.now();
    const startedEarlier = durationMs !== undefined && t - durationMs < startOfDay(t);
    return startedEarlier ? 0 : costUsd; // an older session: this report is only its baseline
  }

  /** An agent finished a turn (main thread). */
  recordTurn(repo: string | null): void {
    this.rollDay();
    this.days.add(this.day, repo, 0, 1);
    this.dirty = true;
    this.scheduleSave();
  }

  /** Per-day spend and turns, newest first. */
  history(): readonly HistoryDay[] {
    return this.days.view();
  }

  /** Today's total, or null before anything was spent today. */
  today(): number | null {
    this.rollDay();
    return this.total > 0 ? this.total : null;
  }

  /** Writes pending changes now (app quit). */
  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.file && this.dirty) this.save(this.file);
    this.dirty = false;
  }

  private rollDay(): void {
    const today = dayOf(this.now());
    if (today === this.day) return;
    this.day = today;
    this.total = 0;
  }

  private scheduleSave(): void {
    if (!this.file || this.timer) return;
    this.timer = setTimeout(() => this.flush(), SAVE_DELAY_MS);
    this.timer.unref?.();
  }

  private load(file: string): void {
    let parsed: LedgerFile;
    try {
      parsed = fileSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
    } catch {
      return; // missing or invalid → start fresh
    }
    for (const [id, cost] of Object.entries(parsed.sessions).slice(-MAX_TRACKED)) this.last.set(id, cost);
    if (parsed.day === this.day) this.total = parsed.totalUsd;
    if (parsed.history) this.days.load(parsed.history);
  }

  private save(file: string): void {
    const data: LedgerFile = { day: this.day, totalUsd: this.total, sessions: Object.fromEntries(this.last), history: this.days.toFile() };
    try {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      writeFileSync(file, `${JSON.stringify(data)}\n`, { mode: 0o600 });
    } catch (err) {
      log.warn('could not save cost ledger', { error: String(err) });
    }
  }
}
