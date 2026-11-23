import { describe, expect, it } from 'vitest';
import { workspaceOf } from '../src/shared/workspace';

describe('workspaceOf', () => {
  it('names the repo, not the worktree folder, for Claude Code worktrees', () => {
    expect(workspaceOf('/Users/me/Development/Jirashastra-mcp/.claude/worktrees/ENGX-1897')).toEqual({ repo: 'Jirashastra-mcp', worktree: 'ENGX-1897' });
    expect(workspaceOf('/Users/me/api/.claude/worktrees/QB-1/packages/web')).toEqual({ repo: 'Api', worktree: 'QB-1' });
  });

  it('handles Windows paths', () => {
    expect(workspaceOf('C:\\code\\api\\.claude\\worktrees\\fix-login')).toEqual({ repo: 'Api', worktree: 'fix-login' });
  });

  it('uses the folder name for a normal checkout, with the status line worktree if any', () => {
    expect(workspaceOf('/Users/me/polish')).toEqual({ repo: 'Polish', worktree: null });
    expect(workspaceOf('/Users/me/polish-wt', 'feature-x')).toEqual({ repo: 'Polish-wt', worktree: 'feature-x' });
  });

  it('falls back to "Claude" without a cwd', () => {
    expect(workspaceOf('')).toEqual({ repo: 'Claude', worktree: null });
  });
});
