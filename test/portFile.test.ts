import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { clearPort, portCandidates, readPort, writePort } from '../src/shared/portFile';

const file = (): string => join(mkdtempSync(join(tmpdir(), 'meetup-port-')), 'port');

describe('port file', () => {
  it('lists the ports to try in order', () => {
    expect(portCandidates(47821, 3)).toEqual([47821, 47822, 47823]);
  });

  it('falls back to the first port when there is no file', () => {
    expect(readPort(file(), 47821, 10)).toBe(47821);
  });

  it('round-trips a port inside the range and clears it', () => {
    const f = file();
    writePort(47825, f);
    expect(readPort(f, 47821, 10)).toBe(47825);
    clearPort(f);
    expect(readPort(f, 47821, 10)).toBe(47821);
  });

  it('ignores ports outside meetUp’s own range or junk', () => {
    const f = file();
    for (const bad of ['22', '47831', '47820', 'abc', '47822.5', '']) {
      writeFileSync(f, bad);
      expect(readPort(f, 47821, 10)).toBe(47821);
    }
  });
});
