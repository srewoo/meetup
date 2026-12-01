import { describe, expect, it } from 'vitest';
import { QUIET_AFTER_MS, quietShort } from '../src/renderer/views/format';
import { Freshness, SILENT_AFTER_MS } from '../src/main/sessionFreshness';

describe('quiet agents', () => {
  it('stays hidden for the first 10 minutes, then shows how long', () => {
    expect(quietShort(0, QUIET_AFTER_MS - 1)).toBeNull();
    expect(quietShort(0, 12 * 60_000)).toBe('quiet 12m');
  });

  it('uses the later of the last hook and the last transcript write', () => {
    const f = new Freshness();
    expect(f.quietSince('working', 1_000)).toBe(1_000);
    f.seen(5_000);
    expect(f.quietSince('working', 1_000)).toBe(5_000);
    expect(f.quietSince('done', 1_000)).toBeNull();
    expect(f.seen(4_000)).toBe(false); // never moves backwards
  });

  it('calls hooks silent only after the transcript runs well ahead of them', () => {
    const f = new Freshness();
    expect(f.hooksSilent(0)).toBe(false);
    f.seen(SILENT_AFTER_MS);
    expect(f.hooksSilent(0)).toBe(false);
    f.seen(SILENT_AFTER_MS + 1);
    expect(f.hooksSilent(0)).toBe(true);
  });
});
