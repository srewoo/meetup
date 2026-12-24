import { z } from 'zod';
import { HISTORY_DAYS, type HistoryDay } from '../shared/history';

// Per-day totals behind the History screen: spend and finished turns, by
// repository. Bounded twice over (days kept, repos per day) so the file and
// the memory it takes stay a few kilobytes however long meetUp runs.

const MAX_REPOS_PER_DAY = 40;
/** Spend or turns with no known repository (a session meetUp has no cwd for yet). */
export const NO_REPO = 'Other';

const totals = z.object({ usd: z.number().min(0).max(1e7), turns: z.number().int().min(0).max(1e7) }).strict();
export const historySchema = z.record(
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  totals.extend({ repos: z.record(z.string().min(1).max(100), totals) }).strict(),
);
export type HistoryFile = z.infer<typeof historySchema>;

interface Totals {
  usd: number;
  turns: number;
}

interface Day extends Totals {
  readonly repos: Map<string, Totals>;
}

export class DayHistory {
  private readonly days = new Map<string, Day>();

  load(file: HistoryFile): void {
    for (const [day, d] of Object.entries(file)) {
      this.days.set(day, { usd: d.usd, turns: d.turns, repos: new Map(Object.entries(d.repos).map(([repo, t]) => [repo, { ...t }])) });
    }
    this.trim();
  }

  add(day: string, repo: string | null, usd: number, turns: number): void {
    let d = this.days.get(day);
    if (!d) {
      this.days.set(day, (d = { usd: 0, turns: 0, repos: new Map() }));
      this.trim();
    }
    d.usd += usd;
    d.turns += turns;
    // Past the cap, a new repo's numbers go to the shared bucket: day totals stay right.
    const name = (repo ?? NO_REPO).slice(0, 100) || NO_REPO;
    const key = d.repos.has(name) || d.repos.size < MAX_REPOS_PER_DAY ? name : NO_REPO;
    const r = d.repos.get(key) ?? { usd: 0, turns: 0 };
    r.usd += usd;
    r.turns += turns;
    d.repos.set(key, r);
  }

  /** Newest day first. */
  view(): readonly HistoryDay[] {
    return [...this.days.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([day, d]) => ({
        day,
        usd: d.usd,
        turns: d.turns,
        repos: [...d.repos.entries()].map(([repo, t]) => ({ repo, usd: t.usd, turns: t.turns })).sort((a, b) => b.usd - a.usd || b.turns - a.turns),
      }));
  }

  toFile(): HistoryFile {
    return Object.fromEntries([...this.days.entries()].map(([day, d]) => [day, { usd: d.usd, turns: d.turns, repos: Object.fromEntries(d.repos) }]));
  }

  /** Days sort as text ("2026-12-24"), so the oldest are the smallest keys. */
  private trim(): void {
    const extra = this.days.size - HISTORY_DAYS;
    if (extra <= 0) return;
    for (const day of [...this.days.keys()].sort().slice(0, extra)) this.days.delete(day);
  }
}
