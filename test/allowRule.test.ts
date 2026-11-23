import { describe, expect, it } from 'vitest';
import { allowRuleFor } from '../src/main/allowRule';

describe('allowRuleFor', () => {
  it('keeps the subcommand for multi-command programs, with * after it', () => {
    expect(allowRuleFor('Bash', { command: 'git log --oneline main' })).toBe('Bash(git log *)');
    expect(allowRuleFor('Bash', { command: 'npm run test -- --watch' })).toBe('Bash(npm run *)');
  });

  it('uses just the program otherwise', () => {
    expect(allowRuleFor('Bash', { command: 'grep -rn foo src' })).toBe('Bash(grep *)');
    expect(allowRuleFor('Bash', { command: 'git --no-pager diff' })).toBe('Bash(git *)');
  });

  it('skips env assignments and a leading cd, and stops at pipes/chains', () => {
    expect(allowRuleFor('Bash', { command: 'cd /repo && FOO=1 npx vitest run | tail -5' })).toBe('Bash(npx vitest *)');
  });

  it('falls back to the bare tool when the command is odd or missing', () => {
    expect(allowRuleFor('Bash', { command: '"$(evil)" x' })).toBe('Bash');
    expect(allowRuleFor('Bash', {})).toBe('Bash');
  });

  it('scopes WebFetch to the domain and names other tools as is', () => {
    expect(allowRuleFor('WebFetch', { url: 'https://docs.example.com/a?b' })).toBe('WebFetch(domain:docs.example.com)');
    expect(allowRuleFor('WebFetch', { url: 'nope' })).toBe('WebFetch');
    expect(allowRuleFor('Write', { file_path: '/a' })).toBe('Write');
    expect(allowRuleFor('mcp__jira__create', {})).toBe('mcp__jira__create');
    expect(allowRuleFor('bad tool(name)', {})).toBe('unknown');
  });
});
