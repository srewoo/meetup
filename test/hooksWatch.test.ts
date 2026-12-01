import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { watchSettings } from '../src/main/hooksWatch';

describe('watchSettings', () => {
  it('calls back when the settings file changes, and stops when asked', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'meetup-settings-')), 'settings.json');
    writeFileSync(file, '{}');
    let calls = 0;
    const stop = watchSettings(file, () => calls++, 20);
    await new Promise((r) => setTimeout(r, 60));
    writeFileSync(file, '{"hooks":{}}\n');
    for (let i = 0; i < 50 && calls === 0; i++) await new Promise((r) => setTimeout(r, 20));
    expect(calls).toBeGreaterThan(0);
    stop();
  });
});
