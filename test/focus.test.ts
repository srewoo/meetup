import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { bundleFor, openArgs } from '../src/main/focus';

describe('focus', () => {
  it('prefers the macOS bundle id the hook inherited', () => {
    expect(bundleFor({ bundleId: 'com.todesktop.230313mzl4w4u92', termProgram: 'vscode' })).toBe('com.todesktop.230313mzl4w4u92');
  });

  it('maps terminal programs and defaults to VS Code', () => {
    expect(bundleFor({ termProgram: 'iTerm.app' })).toBe('com.googlecode.iterm2');
    expect(bundleFor({})).toBe('com.microsoft.VSCode');
  });

  it('rejects suspicious bundle ids', () => {
    expect(bundleFor({ bundleId: '-a; rm -rf /' })).toBe('com.microsoft.VSCode');
  });

  it('opens the folder only for editors and only if it exists', () => {
    const dir = tmpdir();
    expect(openArgs({ termProgram: 'vscode' }, dir)).toEqual(['-b', 'com.microsoft.VSCode', dir]);
    expect(openArgs({ termProgram: 'vscode' }, '/definitely/not/here')).toEqual(['-b', 'com.microsoft.VSCode']);
    expect(openArgs({ termProgram: 'iTerm.app' }, dir)).toEqual(['-b', 'com.googlecode.iterm2']);
  });
});

describe('tab jump', () => {
  it('builds a Terminal / iTerm script only with a valid tty, passing it as argv', async () => {
    const { tabScriptArgs } = await import('../src/main/focus');
    const t = tabScriptArgs({ termProgram: 'Apple_Terminal', tty: 'ttys005' });
    expect(t?.[0]).toBe('-e');
    expect(t?.[1]).toContain('tell application "Terminal"');
    expect(t?.[1]).not.toContain('ttys005'); // never interpolated
    expect(t?.[2]).toBe('ttys005');
    expect(tabScriptArgs({ termProgram: 'iTerm.app', tty: 'ttys1' })?.[1]).toContain('iTerm2');
    expect(tabScriptArgs({ termProgram: 'Apple_Terminal' })).toBeNull();
    expect(tabScriptArgs({ termProgram: 'vscode', tty: 'ttys005' })).toBeNull();
    expect(tabScriptArgs({ termProgram: 'Apple_Terminal', tty: 'ttys1"; do shell script "id' })).toBeNull();
  });
});
