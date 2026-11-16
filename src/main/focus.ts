import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { isAbsolute, win32 } from 'node:path';
import type { HostInfo } from '../shared/hookEvent';
import { log } from './logger';

// "Jump": bring the agent's exact session to the front.
// - Terminal.app / iTerm2: select the tab whose terminal device matches the
//   session's tty (AppleScript; macOS asks once for Automation permission).
// - VS Code-family editors: focus the window that has the project folder open.
// - Anything else (e.g. the Claude desktop app): activate the app.
// - Windows: editors only, via their URL handler (vscode://file/<folder>).
//   Windows has no tty to target a specific terminal tab.
// Only execFile with validated arguments — never a shell.

const VSCODE = 'com.microsoft.VSCode';
const TERMINAL = 'com.apple.Terminal';
const ITERM = 'com.googlecode.iterm2';

const TERM_TO_BUNDLE: Readonly<Record<string, string>> = {
  vscode: VSCODE,
  'iTerm.app': ITERM,
  Apple_Terminal: TERMINAL,
  WarpTerminal: 'dev.warp.Warp-Stable',
  ghostty: 'com.mitchellh.ghostty',
};

const EDITOR_BUNDLE = /(VSCode|vscodium|cursor|windsurf|todesktop)/i;
const BUNDLE_ID = /^[A-Za-z0-9][A-Za-z0-9.-]{1,199}$/;
const TTY = /^ttys\d{1,4}$/;

// The tty is passed as argv, never interpolated into the script.
const SCRIPTS: Readonly<Record<string, string>> = {
  [TERMINAL]: `on run argv
  set target to "/dev/" & item 1 of argv
  tell application "Terminal"
    repeat with w in windows
      repeat with t in tabs of w
        if tty of t is target then
          set selected of t to true
          set index of w to 1
          activate
          return "ok"
        end if
      end repeat
    end repeat
  end tell
  return "missing"
end run`,
  [ITERM]: `on run argv
  set target to "/dev/" & item 1 of argv
  tell application "iTerm2"
    repeat with w in windows
      repeat with t in tabs of w
        repeat with s in sessions of t
          if tty of s is target then
            select w
            select t
            select s
            activate
            return "ok"
          end if
        end repeat
      end repeat
    end repeat
  end tell
  return "missing"
end run`,
};

/** TERM_PROGRAM / bundle hint → URL scheme of a VS Code-family editor. */
const EDITOR_SCHEMES: readonly (readonly [RegExp, string])[] = [
  [/cursor/i, 'cursor'],
  [/windsurf/i, 'windsurf'],
  [/vscodium/i, 'vscodium'],
  [/insiders/i, 'vscode-insiders'],
  [/vscode/i, 'vscode'],
];

/** Editor URL that opens the project folder on Windows, or null if not an editor. */
export function windowsEditorUrl(host: HostInfo, cwd: string): string | null {
  if (!win32.isAbsolute(cwd) || !/^[A-Za-z]:[\\/]/.test(cwd)) return null;
  const hint = `${host.termProgram ?? ''} ${host.entrypoint ?? ''}`;
  const scheme = EDITOR_SCHEMES.find(([re]) => re.test(hint))?.[1];
  if (!scheme) return null;
  const path = cwd.replace(/\\/g, '/');
  return `${scheme}://file/${encodeURI(path)}`;
}

/** Whether ↗ can do anything useful for this session on this platform. */
export function canJumpTo(host: HostInfo, cwd: string, platform: NodeJS.Platform = process.platform): boolean {
  if (cwd.length === 0) return false;
  if (platform === 'darwin') return true;
  if (platform === 'win32') return windowsEditorUrl(host, cwd) !== null;
  return false;
}

export function bundleFor(host: HostInfo): string {
  const candidate = host.bundleId ?? (host.termProgram ? TERM_TO_BUNDLE[host.termProgram] : undefined) ?? VSCODE;
  return BUNDLE_ID.test(candidate) ? candidate : VSCODE;
}

export function openArgs(host: HostInfo, cwd: string): string[] {
  const bundle = bundleFor(host);
  const withFolder = EDITOR_BUNDLE.test(bundle) && isAbsolute(cwd) && existsSync(cwd);
  return withFolder ? ['-b', bundle, cwd] : ['-b', bundle];
}

/** osascript argv to select the session's tab, or null if not applicable. */
export function tabScriptArgs(host: HostInfo): string[] | null {
  const script = SCRIPTS[bundleFor(host)];
  if (!script || !host.tty || !TTY.test(host.tty)) return null;
  return ['-e', script, host.tty];
}

function openApp(host: HostInfo, cwd: string): void {
  const args = openArgs(host, cwd);
  execFile('/usr/bin/open', args, (err) => {
    if (err) log.warn('jump failed', { bundle: args[1], error: err.message });
  });
}

function jumpWindows(host: HostInfo, cwd: string): void {
  const url = windowsEditorUrl(host, cwd);
  if (!url || !existsSync(cwd)) return;
  // explorer.exe hands the URL to the registered editor; it exits 1 even on
  // success, so its exit code is not an error signal.
  execFile('explorer.exe', [url], () => undefined);
}

export function jumpTo(host: HostInfo, cwd: string): void {
  if (process.platform === 'win32') return jumpWindows(host, cwd);
  if (process.platform !== 'darwin') return;
  const tabArgs = tabScriptArgs(host);
  if (!tabArgs) return openApp(host, cwd);
  execFile('/usr/bin/osascript', tabArgs, { timeout: 5000 }, (err, stdout) => {
    if (err || stdout.trim() !== 'ok') {
      // Tab closed, or Automation permission denied → at least show the app.
      log.warn('tab jump fell back to app', { bundle: bundleFor(host), error: err?.message ?? stdout.trim() });
      openApp(host, cwd);
    }
  });
}
