import { execFile } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { buildCommand, hasAnyOurs, installHooks, isInstalled, MARKER, uninstallHooks, type Settings } from '../src/scripts/settingsMerge';

const APP = { exe: '/Applications/meetUp.app/Contents/MacOS/meetUp', electron: true };
const CMD = buildCommand(APP, '/Applications/meetUp.app/Contents/Resources/hook/hook.js');

const userSettings: Settings = {
  env: { A: '1' },
  hooks: {
    PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'my-guard.sh' }] }],
    Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }],
  },
};

function sh(command: string): Promise<{ code: number; stdout: string }> {
  return new Promise((resolve) => {
    const child = execFile('/bin/sh', ['-c', command], (err, stdout) =>
      resolve({ code: err && typeof err.code === 'number' ? err.code : 0, stdout }),
    );
    child.stdin?.end('{}');
  });
}

describe('buildCommand', () => {
  it('runs the app binary in Node mode, fail-open, with the marker', () => {
    expect(CMD).toBe(
      `ELECTRON_RUN_AS_NODE=1 '/Applications/meetUp.app/Contents/MacOS/meetUp' '/Applications/meetUp.app/Contents/Resources/hook/hook.js' 2>/dev/null || true ${MARKER}`,
    );
  });

  it('quotes paths with spaces and quotes', () => {
    expect(buildCommand({ exe: '/a b/node', electron: false }, "/it's/hook.js")).toBe(
      `'/a b/node' '/it'\\''s/hook.js' 2>/dev/null || true ${MARKER}`,
    );
  });

  it('exits 0 with no output if meetUp was deleted', async () => {
    const res = await sh(buildCommand({ exe: '/nope/meetUp', electron: true }, '/nope/hook.js'));
    expect(res).toEqual({ code: 0, stdout: '' });
  });
});

describe('install / uninstall', () => {
  it('adds our hooks without touching the user’s', () => {
    const out = installHooks(userSettings, CMD, 60);
    expect(out.env).toEqual({ A: '1' });
    expect(out.hooks?.PreToolUse?.[0]?.hooks[0]?.command).toBe('my-guard.sh');
    expect(out.hooks?.PreToolUse?.[1]).toEqual({ matcher: '*', hooks: [{ type: 'command', command: CMD, timeout: 75 }] });
    expect(out.hooks?.PermissionRequest?.[0]?.hooks[0]?.timeout).toBe(75);
    expect(out.hooks?.Stop).toHaveLength(2);
  });

  it('is idempotent and replaces an old meetUp path', () => {
    const once = installHooks(userSettings, CMD, 60);
    expect(installHooks(once, CMD, 60)).toEqual(once);
    const old = installHooks(userSettings, buildCommand({ exe: '/old/node', electron: false }, '/old/hook.js'), 60);
    expect(installHooks(old, CMD, 60)).toEqual(once);
  });

  it('uninstall restores the original hooks exactly', () => {
    expect(uninstallHooks(installHooks(userSettings, CMD, 60))).toEqual(userSettings);
  });

  it('uninstall drops the hooks key when only ours existed', () => {
    expect(uninstallHooks(installHooks({ model: 'x' }, CMD, 60))).toEqual({ model: 'x' });
  });
});

describe('status checks', () => {
  it('isInstalled requires every hook with the exact command', () => {
    const installed = installHooks(userSettings, CMD, 60);
    expect(isInstalled(installed, CMD, 60)).toBe(true);
    expect(isInstalled(installed, CMD.replace('meetUp.app', 'Other.app'), 60)).toBe(false);
    expect(isInstalled(userSettings, CMD, 60)).toBe(false);
  });

  it('hasAnyOurs detects outdated installs', () => {
    expect(hasAnyOurs(userSettings)).toBe(false);
    expect(hasAnyOurs(installHooks(userSettings, 'x ' + MARKER, 60))).toBe(true);
  });
});

describe('timeouts', () => {
  it('Stop now holds for replies, and an old Stop timeout reads as not installed', () => {
    const installed = installHooks({}, CMD, 60);
    expect(installed.hooks?.Stop?.[0]?.hooks[0]?.timeout).toBe(75);
    const old = JSON.parse(JSON.stringify(installed)) as Settings;
    const stopHook = old.hooks?.Stop?.[0]?.hooks[0];
    if (stopHook) stopHook.timeout = 5;
    expect(isInstalled(old, CMD, 60)).toBe(false);
  });

  it('installs the failure, compaction, denial and model-switch hooks, and an install without them reads as outdated', () => {
    const installed = installHooks({}, CMD, 60);
    const added = ['StopFailure', 'PreCompact', 'PostCompact', 'PermissionDenied', 'PostModelSwitch'];
    for (const event of added) expect(installed.hooks?.[event]?.[0]?.hooks[0]?.command, event).toBe(CMD);
    expect(installed.hooks?.PermissionDenied?.[0]?.matcher).toBe('*');
    const old = JSON.parse(JSON.stringify(installed)) as Settings;
    delete old.hooks?.StopFailure;
    expect(isInstalled(old, CMD, 60)).toBe(false);
  });
});
