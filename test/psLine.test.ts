import { describe, expect, it } from 'vitest';
import { parsePsLine } from '../src/hook/psLine';

describe('parsePsLine', () => {
  it('returns the tty of a process attached to a terminal', () => {
    expect(parsePsLine('ttys031 65542\n')).toEqual({ tty: 'ttys031', ppid: 65542 });
  });

  it('has no tty for detached hook processes, but still gives the parent to walk to', () => {
    expect(parsePsLine('  ??      65725')).toEqual({ tty: undefined, ppid: 65725 });
  });

  it('rejects anything that is not a ttysN device and garbage parents', () => {
    expect(parsePsLine('console abc')).toEqual({ tty: undefined, ppid: 0 });
    expect(parsePsLine('')).toEqual({ tty: undefined, ppid: 0 });
  });
});
