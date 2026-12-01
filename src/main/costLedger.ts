import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { CONFIG_DIR } from '../shared/config';
import { log } from './logger';

// Today's spend across agents. Status lines report each session's running
// total (cost_usd), so the ledger adds the increase since that session's last
// report to the current local day. Persisted (~/.meetup/cost.json) so a
// restart mid-day keeps the total and doesn't count sessions twice.
// Approximate by design: a session first seen today counts its whole total.

export const COST_FILE = join(CONFIG_DIR, 'cost.json');
const MAX_TRACKED = 500;
const SAVE_DELAY_MS = 5_000;

const fileSchema = z
  .object({
    day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    totalUsd: z.number().min(0).max(1e7),
    sessions: z.record(z.string().max(200), z.number().min(0).max(1e7)),
  })
  .strict();

type LedgerFile = z.infer<typeof fileSchema>;

/** Local calendar day, e.g. "2026-12-01". */
export function dayOf(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export class CostLedger {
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
  apply(sessionId: string, costUsd: number): boolean {
    if (!Number.isFinite(costUsd) || costUsd < 0) return false;
    this.rollDay();
    const prev = this.last.get(sessionId);
    // Lower than before: a new process reusing the id (resume) restarted its counter.
    const delta = prev === undefined || costUsd < prev ? costUsd : costUsd - prev;
    this.last.delete(sessionId); // re-insert so eviction drops the least recent
    this.last.set(sessionId, costUsd);
    if (this.last.size > MAX_TRACKED) this.last.delete(this.last.keys().next().value as string);
    if (delta <= 0) return false;
    this.total += delta;
    this.dirty = true;
    this.scheduleSave();
    return true;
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
  }

  private save(file: string): void {
    const data: LedgerFile = { day: this.day, totalUsd: this.total, sessions: Object.fromEntries(this.last) };
    try {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      writeFileSync(file, `${JSON.stringify(data)}\n`, { mode: 0o600 });
    } catch (err) {
      log.warn('could not save cost ledger', { error: String(err) });
    }
  }
}
