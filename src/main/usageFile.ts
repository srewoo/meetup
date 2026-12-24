import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { CONFIG_DIR } from '../shared/config';
import type { UsageView } from '../shared/usage';
import { log } from './logger';

// Last known plan-usage windows (~/.meetup/usage.json), so the footer rings
// show right after meetUp restarts or updates. Otherwise they stay blank until
// some session redraws its status line, and idle sessions never do. Expired
// windows are dropped by UsageStore.view(), so a saved file never shows stale data.

export const USAGE_FILE = join(CONFIG_DIR, 'usage.json');

/** asOf is absent in files written before 0.4: those readings have an unknown age. */
const windowSchema = z
  .object({ usedPercent: z.number().min(0).max(1000), resetsAt: z.number().int().positive(), asOf: z.number().int().min(0).default(0) })
  .strict();
const spendSchema = windowSchema
  .extend({
    usedUsd: z.number().min(0).max(1e9).nullable(),
    limitUsd: z.number().min(0).max(1e9).nullable(),
    period: z.string().regex(/^[a-z_]{1,20}$/).nullable(),
  })
  .strict();
const fileSchema = z.object({ fiveHour: windowSchema.nullable(), sevenDay: windowSchema.nullable(), spend: spendSchema.nullable() }).strict();

/** null when missing or invalid. */
export function loadUsage(file: string): UsageView | null {
  try {
    return fileSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
  } catch {
    return null;
  }
}

export function saveUsage(file: string, usage: UsageView): void {
  try {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(file, `${JSON.stringify(usage)}\n`, { mode: 0o600 });
  } catch (err) {
    log.warn('could not save usage', { error: String(err) });
  }
}
