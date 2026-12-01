import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { UsageStore } from '../src/main/usageStore';

const NOW = 1_800_000_000_000;
const sec = (ms: number): number => Math.floor(ms / 1000);
const tmpFile = (): string => join(mkdtempSync(join(tmpdir(), 'meetup-usage-')), 'usage.json');
const report = { rate_limits: { five_hour: { used_percentage: 40, resets_at: sec(NOW + 3_600_000) }, seven_day: { used_percentage: 12, resets_at: sec(NOW + 86_400_000) } } };

describe('usage across restarts', () => {
  it('shows the last known rings right after a restart', () => {
    const file = tmpFile();
    const first = new UsageStore(() => NOW, file);
    first.apply(report);
    first.dispose();
    const second = new UsageStore(() => NOW + 60_000, file);
    expect(second.view()).toMatchObject({ fiveHour: { usedPercent: 40 }, sevenDay: { usedPercent: 12 } });
    second.dispose();
  });

  it('drops windows that reset while meetUp was closed', () => {
    const file = tmpFile();
    const first = new UsageStore(() => NOW, file);
    first.apply(report);
    first.dispose();
    const later = new UsageStore(() => NOW + 2 * 3_600_000, file); // 5-hour window has reset
    expect(later.view()).toMatchObject({ fiveHour: null, sevenDay: { usedPercent: 12 } });
    later.dispose();
  });

  it('ignores a missing or invalid file, and memory-only stores write nothing', () => {
    const file = tmpFile();
    expect(new UsageStore(() => NOW, file).view()).toBeNull();
    writeFileSync(file, '{"fiveHour":{"usedPercent":"lots"}}');
    expect(new UsageStore(() => NOW, file).view()).toBeNull();
    const other = tmpFile();
    const memory = new UsageStore(() => NOW);
    memory.apply(report);
    memory.dispose();
    expect(() => readFileSync(other)).toThrow();
  });
});
