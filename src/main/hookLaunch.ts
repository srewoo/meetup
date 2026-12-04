import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import type { Runner } from '../scripts/settingsMerge';
import { log } from './logger';

// Decides what Claude Code runs for meetUp's hook and status line.
//
// Preferred: the native binaries (native/, ~400 KB each, start in a few ms).
// Fallback: hook.js / statusline.js run by the app binary in Node mode, as in
// every earlier version. The native pair is used only when both binaries ship
// for this platform AND both pass `--self-test` from here; hook failures are
// silent by design (`|| true`), so an unrunnable binary (wrong arch, blocked
// by Gatekeeper) must never be written into ~/.claude/settings.json.
// MEETUP_NATIVE_HOOKS=0 forces the JS scripts.

export interface HookLaunch {
  readonly native: boolean;
  readonly hook: { readonly runner: Runner; readonly script: string | null };
  readonly statusLine: { readonly runner: Runner; readonly script: string | null };
}

export interface LaunchEnv {
  /** Folder holding the native binaries for this platform. */
  readonly binDir: string;
  /** Folder holding hook.js / statusline.js. */
  readonly scriptDir: string;
  /** The app binary (runs the JS scripts in Node mode). */
  readonly appExe: string;
  readonly platform: NodeJS.Platform;
  readonly disabled: boolean;
  /** Path as Claude Code's shell sees it (Git Bash on Windows). */
  readonly forShell: (p: string) => string;
  readonly exists: (p: string) => boolean;
  /** Runs `<bin> --self-test`; returns its stdout, or null if it failed. */
  readonly selfTest: (bin: string) => string | null;
}

const NAMES = ['meetup-hook', 'meetup-statusline'] as const;

function nativeUsable(env: LaunchEnv, bins: readonly string[]): boolean {
  if (env.disabled || !bins.every(env.exists)) return false;
  return bins.every((bin, i) => env.selfTest(bin)?.trim().startsWith(`${NAMES[i]} ok `) === true);
}

/** Pure choice between the native binaries and the JS scripts. */
export function pickLaunch(env: LaunchEnv): HookLaunch {
  const ext = env.platform === 'win32' ? '.exe' : '';
  const [hookBin, statusBin] = NAMES.map((n) => join(env.binDir, `${n}${ext}`)) as [string, string];
  if (nativeUsable(env, [hookBin, statusBin])) {
    return {
      native: true,
      hook: { runner: { exe: env.forShell(hookBin), electron: false }, script: null },
      statusLine: { runner: { exe: env.forShell(statusBin), electron: false }, script: null },
    };
  }
  const runner: Runner = { exe: env.forShell(env.appExe), electron: true };
  return {
    native: false,
    hook: { runner, script: env.forShell(join(env.scriptDir, 'hook.js')) },
    statusLine: { runner, script: env.forShell(join(env.scriptDir, 'statusline.js')) },
  };
}

/** Real self-test: also clears macOS quarantine on our own nested binary first. */
export function runSelfTest(bin: string, platform: NodeJS.Platform = process.platform): string | null {
  if (platform === 'darwin') spawnSync('/usr/bin/xattr', ['-d', 'com.apple.quarantine', bin], { stdio: 'ignore', timeout: 2000 });
  const res = spawnSync(bin, ['--self-test'], { encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  if (res.error || res.status !== 0) {
    log.warn('native hook self-test failed', { bin, status: res.status, error: res.error ? String(res.error) : undefined });
    return null;
  }
  return res.stdout;
}

let cached: HookLaunch | null = null;

/** Chosen once per run, so the expected command never flips between checks. */
export function hookLaunch(make: () => LaunchEnv): HookLaunch {
  if (!cached) {
    cached = pickLaunch(make());
    log.info('hook launcher', { native: cached.native });
  }
  return cached;
}
