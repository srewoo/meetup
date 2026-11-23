// Which repository a session works in, and which worktree of it (if any).
// Claude Code puts worktrees at <repo>/.claude/worktrees/<name>; the status
// line can also name the worktree for ones created elsewhere.

export interface Workspace {
  /** Display name of the repository, e.g. "Jirashastra-mcp". */
  readonly repo: string;
  /** Worktree name, e.g. "ENGX-1897"; null for the main checkout. */
  readonly worktree: string | null;
}

const CLAUDE_WORKTREE = /^(.*?)[\\/]\.claude[\\/]worktrees[\\/]([^\\/]+)/;

function lastSegment(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? '';
}

function titleCase(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function workspaceOf(cwd: string, statusLineWorktree: string | null = null): Workspace {
  const m = CLAUDE_WORKTREE.exec(cwd);
  if (m) return { repo: titleCase(lastSegment(m[1] ?? '')) || 'Claude', worktree: m[2] ?? null };
  const repo = titleCase(lastSegment(cwd)) || 'Claude';
  return { repo, worktree: statusLineWorktree && statusLineWorktree !== repo ? statusLineWorktree : null };
}
