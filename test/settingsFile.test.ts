import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadSettings, saveSettings } from '../src/shared/settingsFile';

const dir = (): string => mkdtempSync(join(tmpdir(), 'meetup-settings-'));

describe('settingsFile', () => {
  it('treats a missing file as empty and creates it (0600) without a backup', () => {
    const file = join(dir(), '.claude', 'settings.json');
    expect(loadSettings(file)).toEqual({});
    expect(saveSettings({ a: 1 }, file)).toBeNull();
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ a: 1 });
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it('backs up the previous file before writing', () => {
    const d = dir();
    const file = join(d, 'settings.json');
    writeFileSync(file, '{"old":true}');
    const backup = saveSettings({ new: true }, file);
    expect(backup && readFileSync(backup, 'utf8')).toBe('{"old":true}');
    expect(loadSettings(file)).toEqual({ new: true });
    expect(readdirSync(d).some((f) => f.endsWith('.meetup-tmp'))).toBe(false);
  });

  it('refuses invalid or non-object JSON', () => {
    const d = dir();
    const bad = join(d, 'bad.json');
    writeFileSync(bad, '{ not json');
    expect(() => loadSettings(bad)).toThrow();
    const arr = join(d, 'arr.json');
    writeFileSync(arr, '[1,2]');
    expect(() => loadSettings(arr)).toThrow(/not a JSON object/);
    expect(existsSync(bad)).toBe(true);
  });
});
