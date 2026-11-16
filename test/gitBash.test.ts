import { describe, expect, it } from 'vitest';
import { gitBashCandidates, hasGitBash, toBashPath } from '../src/main/gitBash';

describe('Git Bash detection', () => {
  it('checks the override, Program Files, per-user installs and PATH', () => {
    const c = gitBashCandidates({
      CLAUDE_CODE_GIT_BASH_PATH: 'D:\\tools\\bash.exe',
      ProgramFiles: 'C:\\Program Files',
      LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local',
      PATH: 'C:\\Windows;E:\\Git\\cmd',
    });
    expect(c).toEqual([
      'D:\\tools\\bash.exe',
      'C:\\Program Files\\Git\\bin\\bash.exe',
      'C:\\Users\\me\\AppData\\Local\\Programs\\Git\\bin\\bash.exe',
      'E:\\Git\\bin\\bash.exe',
    ]);
  });

  it('reports whether any candidate exists', () => {
    const env = { ProgramFiles: 'C:\\Program Files' };
    expect(hasGitBash(env, (p) => p === 'C:\\Program Files\\Git\\bin\\bash.exe')).toBe(true);
    expect(hasGitBash(env, () => false)).toBe(false);
    expect(hasGitBash({}, () => true)).toBe(false);
  });

  it('turns Windows paths into Bash-friendly ones', () => {
    expect(toBashPath('C:\\Users\\Jo Doe\\AppData\\Local\\Programs\\meetUp\\meetUp.exe')).toBe(
      'C:/Users/Jo Doe/AppData/Local/Programs/meetUp/meetUp.exe',
    );
  });
});
