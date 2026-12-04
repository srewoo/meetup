import { describe, expect, it } from 'vitest';
import { pickLaunch, type LaunchEnv } from '../src/main/hookLaunch';
import { buildCommand } from '../src/scripts/settingsMerge';
import { buildStatusCommand, installStatusLine, isStatusLineInstalled, uninstallStatusLine } from '../src/scripts/statusLineMerge';

const env = (over: Partial<LaunchEnv> = {}): LaunchEnv => ({
  binDir: '/App/Resources/bin',
  scriptDir: '/App/Resources/hook',
  appExe: '/App/MacOS/meetUp',
  platform: 'darwin',
  disabled: false,
  forShell: (p) => p,
  exists: () => true,
  selfTest: (bin) => `${(bin.split('/').pop() ?? '').replace(/\.exe$/, '')} ok 0.3.1\n`,
  ...over,
});

describe('pickLaunch', () => {
  it('uses the native binaries when both exist and pass the self-test', () => {
    const l = pickLaunch(env());
    expect(l.native).toBe(true);
    expect(buildCommand(l.hook.runner, l.hook.script)).toBe("'/App/Resources/bin/meetup-hook' 2>/dev/null || true # meetup-hook");
    expect(l.statusLine).toEqual({ runner: { exe: '/App/Resources/bin/meetup-statusline', electron: false }, script: null });
  });

  const js = {
    hook: { runner: { exe: '/App/MacOS/meetUp', electron: true }, script: '/App/Resources/hook/hook.js' },
    statusLine: { runner: { exe: '/App/MacOS/meetUp', electron: true }, script: '/App/Resources/hook/statusline.js' },
  };

  it.each([
    ['a binary is missing', { exists: (p: string) => !p.endsWith('statusline') }],
    ['the self-test fails (blocked, wrong arch)', { selfTest: () => null }],
    ['the self-test answers something else', { selfTest: () => 'hello' }],
    ['MEETUP_NATIVE_HOOKS=0', { disabled: true }],
  ])('falls back to the JS scripts when %s', (_why, over) => {
    expect(pickLaunch(env(over))).toEqual({ native: false, ...js });
  });

  it('uses .exe names and shell paths on Windows', () => {
    const l = pickLaunch(env({ platform: 'win32', binDir: 'C:/meetUp/resources/bin', forShell: (p) => p.replace('C:', '/c') }));
    expect(l.hook.runner.exe).toBe('/c/meetUp/resources/bin/meetup-hook.exe');
  });
});

describe('native status-line command', () => {
  const runner = { exe: '/App/Resources/bin/meetup-statusline', electron: false };

  it('carries the original and round-trips through install / uninstall', () => {
    const original = { type: 'command', command: 'starship prompt', padding: 1 };
    const installed = installStatusLine({ statusLine: original }, runner, null);
    expect(isStatusLineInstalled(installed, runner, null)).toBe(true);
    expect((installed.statusLine as { command: string }).command).toMatch(/^'\/App\/Resources\/bin\/meetup-statusline' '[A-Za-z0-9+/=]+' 2>\/dev\/null \|\| true # meetup-statusline$/);
    expect(uninstallStatusLine(installed)).toEqual({ statusLine: original });
  });

  it('switching from the JS relay to native keeps the original', () => {
    const jsRunner = { exe: '/App/MacOS/meetUp', electron: true };
    const original = { type: 'command', command: 'echo hi' };
    const viaJs = installStatusLine({ statusLine: original }, jsRunner, '/App/Resources/hook/statusline.js');
    expect(isStatusLineInstalled(viaJs, runner, null)).toBe(false); // → "Reconnect"
    const viaNative = installStatusLine(viaJs, runner, null);
    expect(isStatusLineInstalled(viaNative, runner, null)).toBe(true);
    expect(uninstallStatusLine(viaNative)).toEqual({ statusLine: original });
    expect(buildStatusCommand(runner, null, 'none')).toBe("'/App/Resources/bin/meetup-statusline' 'none' 2>/dev/null || true # meetup-statusline");
  });
});
