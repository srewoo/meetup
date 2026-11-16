import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFileSink } from '../src/main/logFile';
import { addLogSink, log, scrub } from '../src/main/logger';

describe('scrub', () => {
  it('drops fields that can carry user or agent text', () => {
    const out = scrub({ prompt: 'secret', message: 'x', tool_input: {}, answers: {}, token: 'abc', id: 's1' });
    expect(out).toEqual({ id: 's1' });
  });

  it('replaces the home directory everywhere, including nested values and error strings', () => {
    const home = homedir();
    const out = scrub({
      backup: `${home}/.claude/settings.json.bak`,
      error: `ENOENT: ${home}/x`,
      nested: { path: `${home}/y`, list: [`${home}/z`] },
    });
    expect(JSON.stringify(out)).not.toContain(home);
    expect(out.backup).toBe('~/.claude/settings.json.bak');
    expect(out.nested).toEqual({ path: '~/y', list: ['~/z'] });
  });
});

describe('log sinks', () => {
  afterEach(() => vi.restoreAllMocks());

  it('sends scrubbed JSON lines to every sink', () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const lines: string[] = [];
    const remove = addLogSink((l) => lines.push(l));
    log.info('hello', { prompt: 'drop me', port: 1 });
    remove();
    log.info('after removal');
    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
    expect(parsed).toMatchObject({ level: 'info', app: 'meetup', msg: 'hello', port: 1 });
    expect(parsed).not.toHaveProperty('prompt');
  });
});

describe('createFileSink', () => {
  it('appends lines, creates the file owner-only, and rotates by size', () => {
    const dir = mkdtempSync(join(tmpdir(), 'meetup-log-'));
    const sink = createFileSink(dir, { maxBytes: 60, keep: 2 });
    const file = join(dir, 'meetup.log');
    sink('one'.repeat(10)); // 30 bytes
    expect(statSync(file).mode & 0o777).toBe(0o600);
    sink('two'.repeat(10)); // 61 > 60 → rotate before writing
    expect(readFileSync(`${file}.1`, 'utf8')).toBe(`${'one'.repeat(10)}\n`);
    expect(readFileSync(file, 'utf8')).toBe(`${'two'.repeat(10)}\n`);
    sink('three'.repeat(10));
    sink('four'.repeat(10));
    expect(existsSync(`${file}.1`)).toBe(true);
    expect(existsSync(`${file}.2`)).toBe(true);
    expect(existsSync(`${file}.3`)).toBe(false); // keep = 2
    expect(readFileSync(file, 'utf8')).toBe(`${'four'.repeat(10)}\n`);
  });

  it('never throws when the directory cannot be created or written', () => {
    const base = mkdtempSync(join(tmpdir(), 'meetup-log-'));
    writeFileSync(join(base, 'blocker'), '');
    const sink = createFileSink(join(base, 'blocker', 'logs')); // parent is a file → ENOTDIR
    expect(() => sink('x'.repeat(10))).not.toThrow();
  });
});
