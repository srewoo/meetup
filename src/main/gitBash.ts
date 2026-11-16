import { existsSync } from 'node:fs';
import { win32 } from 'node:path';

// On Windows, Claude Code runs shell-form hook commands in Git Bash, falling
// back to PowerShell when Git Bash is missing. meetUp's hook command is Bash
// syntax, so Connect checks for Git Bash first and says so if it's missing.

type Env = Readonly<Record<string, string | undefined>>;

/** Places Claude Code looks for Git Bash, in its own order of preference. */
export function gitBashCandidates(env: Env): string[] {
  const out: string[] = [];
  if (env.CLAUDE_CODE_GIT_BASH_PATH) out.push(env.CLAUDE_CODE_GIT_BASH_PATH);
  for (const root of [env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramW6432]) {
    if (root) out.push(win32.join(root, 'Git', 'bin', 'bash.exe'));
  }
  if (env.LOCALAPPDATA) out.push(win32.join(env.LOCALAPPDATA, 'Programs', 'Git', 'bin', 'bash.exe'));
  for (const dir of (env.PATH ?? env.Path ?? '').split(';')) {
    // git.exe lives in <Git>\cmd; bash.exe in <Git>\bin.
    if (/[\\/]git[\\/]cmd[\\/]?$/i.test(dir)) out.push(win32.join(dir, '..', 'bin', 'bash.exe'));
  }
  return out;
}

export function hasGitBash(env: Env = process.env, exists: (p: string) => boolean = existsSync): boolean {
  return gitBashCandidates(env).some(exists);
}

/** Bash-friendly path: C:\Users\me → C:/Users/me (Git Bash accepts both, quotes or not). */
export function toBashPath(p: string): string {
  return p.replace(/\\/g, '/');
}
