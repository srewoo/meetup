import { describe, expect, it } from 'vitest';
import { describeTool } from '../src/main/describeTool';

describe('describeTool', () => {
  it('names files by basename', () => {
    expect(describeTool('Read', { file_path: '/a/b/final-cut-transcript.md' }).status).toBe('Reading final-cut-transcript.md');
    expect(describeTool('Edit', { file_path: '/x/style.css' }).step).toBe('Edit style.css');
  });

  it('prefers the Bash description, keeps full command as detail', () => {
    const d = describeTool('Bash', { command: 'npx hyperframes render . -o 03.mp4', description: 'Render clip' });
    expect(d.status).toBe('Running: Render clip');
    expect(d.detail).toBe('npx hyperframes render . -o 03.mp4');
  });

  it('clips long text to one line', () => {
    const d = describeTool('Bash', { command: `echo ${'x'.repeat(200)}\nsecond line` });
    expect(d.status.length).toBeLessThanOrEqual(60);
    expect(d.status).not.toContain('\n');
  });

  it('prettifies MCP tool names and handles unknown tools / bad input', () => {
    expect(describeTool('mcp__github__create_issue', {}).status).toBe('Using github · create_issue');
    expect(describeTool('Mystery', null).status).toBe('Using Mystery');
    expect(describeTool('WebFetch', { url: 'not a url' }).status).toBe('Fetching not a url');
  });
});
