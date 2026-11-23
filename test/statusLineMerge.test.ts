import { describe, expect, it } from 'vitest';
import type { Settings } from '../src/scripts/settingsMerge';
import {
  buildStatusCommand,
  hasStatusLineOurs,
  installStatusLine,
  isStatusLineInstalled,
  STATUS_MARKER,
  uninstallStatusLine,
} from '../src/scripts/statusLineMerge';
import { decodeOriginal, NO_ORIGINAL, originalCommand } from '../src/shared/statusLineChain';

const APP = { exe: '/Applications/meetUp.app/Contents/MacOS/meetUp', electron: true };
const SCRIPT = '/Applications/meetUp.app/Contents/Resources/hook/statusline.js';
const MOVED = { exe: "/Users/o'neil/meetUp.app/Contents/MacOS/meetUp", electron: true };

const mine = { type: 'command', command: "sh /Users/me/.claude/my-statusline.sh 'a b'", padding: 2, refreshInterval: 5 };
const withStatus: Settings = { env: { A: '1' }, statusLine: mine };

function carried(settings: Settings): Record<string, unknown> | null {
  const cmd = (settings.statusLine as { command: string }).command;
  return decodeOriginal(/'([A-Za-z0-9+/=]+)' 2>\/dev\/null/.exec(cmd)?.[1]);
}

describe('installStatusLine', () => {
  it('wraps the user command, keeps their other fields, and carries the original', () => {
    const next = installStatusLine(withStatus, APP, SCRIPT);
    const sl = next.statusLine as Record<string, unknown>;
    expect(sl).toMatchObject({ type: 'command', padding: 2, refreshInterval: 5 });
    expect(String(sl.command)).toContain(STATUS_MARKER);
    expect(String(sl.command).startsWith(`ELECTRON_RUN_AS_NODE=1 '${APP.exe}' '${SCRIPT}' '`)).toBe(true);
    expect(carried(next)).toEqual(mine);
    expect(next.env).toEqual({ A: '1' });
    expect(isStatusLineInstalled(next, APP, SCRIPT)).toBe(true);
  });

  it('is idempotent and never wraps itself', () => {
    const once = installStatusLine(withStatus, APP, SCRIPT);
    expect(installStatusLine(once, APP, SCRIPT)).toEqual(once);
  });

  it('re-pointing at a moved app keeps the original', () => {
    const moved = installStatusLine(installStatusLine(withStatus, APP, SCRIPT), MOVED, SCRIPT);
    expect(isStatusLineInstalled(moved, APP, SCRIPT)).toBe(false);
    expect(isStatusLineInstalled(moved, MOVED, SCRIPT)).toBe(true);
    expect(carried(moved)).toEqual(mine);
  });

  it('works with no status line at all', () => {
    const next = installStatusLine({}, APP, SCRIPT);
    expect(String((next.statusLine as { command: string }).command)).toContain(`'${NO_ORIGINAL}'`);
  });
});

describe('uninstallStatusLine', () => {
  it('restores the exact original object', () => {
    expect(uninstallStatusLine(installStatusLine(withStatus, APP, SCRIPT))).toEqual(withStatus);
  });

  it('removes the key when there was no status line before', () => {
    expect(uninstallStatusLine(installStatusLine({ env: {} }, APP, SCRIPT))).toEqual({ env: {} });
  });

  it('never touches a status line that is not ours', () => {
    expect(uninstallStatusLine(withStatus)).toBe(withStatus);
    expect(hasStatusLineOurs(withStatus)).toBe(false);
  });
});

describe('statusLineChain', () => {
  it('rejects garbage arguments', () => {
    expect(decodeOriginal('not base64!')).toBeNull();
    expect(decodeOriginal(Buffer.from('[1]').toString('base64'))).toBeNull();
    expect(decodeOriginal(undefined)).toBeNull();
  });

  it('only runs command-type originals', () => {
    expect(originalCommand({ type: 'command', command: 'x' })).toBe('x');
    expect(originalCommand({ type: 'other', command: 'x' })).toBeNull();
    expect(originalCommand({ type: 'command', command: '  ' })).toBeNull();
  });

  it('builds a fail-open command', () => {
    expect(buildStatusCommand({ exe: '/n', electron: false }, '/s.js', NO_ORIGINAL)).toBe(`'/n' '/s.js' 'none' 2>/dev/null || true ${STATUS_MARKER}`);
  });
});
