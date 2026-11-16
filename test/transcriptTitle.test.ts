import { describe, expect, it } from 'vitest';
import { firstPromptFromJsonl, isTranscriptPath } from '../src/main/transcriptTitle';
import { SessionStore } from '../src/main/sessionStore';

const line = (o: unknown): string => JSON.stringify(o);

describe('firstPromptFromJsonl', () => {
  it('returns the first real user prompt, skipping meta, commands and tool results', () => {
    const jsonl = [
      line({ type: 'summary', summary: 'x' }),
      line({ type: 'user', isMeta: true, message: { role: 'user', content: 'Caveat: meta' } }),
      line({ type: 'user', message: { role: 'user', content: '<command-name>/clear</command-name>' } }),
      line({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: 'ok' }] } }),
      line({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: 'Build a link inventory' }] } }),
      line({ type: 'user', message: { role: 'user', content: 'second prompt' } }),
    ].join('\n');
    expect(firstPromptFromJsonl(jsonl)).toBe('Build a link inventory');
  });

  it('tolerates a truncated last line and returns null when nothing qualifies', () => {
    expect(firstPromptFromJsonl(`${line({ type: 'assistant' })}\n{"type":"user","mess`)).toBeNull();
    expect(firstPromptFromJsonl('')).toBeNull();
  });
});

describe('isTranscriptPath', () => {
  const root = '/Users/me/.claude/projects';
  it('only allows .jsonl files under ~/.claude/projects', () => {
    expect(isTranscriptPath('/Users/me/.claude/projects/-x/abc.jsonl', root)).toBe(true);
    expect(isTranscriptPath('/Users/me/.claude/projects/../settings.json', root)).toBe(false);
    expect(isTranscriptPath('/Users/me/.claude/projects/-x/../../../.ssh/id_rsa.jsonl', root)).toBe(false);
    expect(isTranscriptPath('/etc/passwd', root)).toBe(false);
  });
});

describe('SessionStore title recovery', () => {
  const ev = (event: string, extra: Record<string, unknown> = {}) => ({
    payload: { session_id: 's1', hook_event_name: event, cwd: '/p', transcript_path: '/t.jsonl', ...extra },
    host: {},
  });

  it('fills a missing title from the transcript once', async () => {
    let calls = 0;
    const store = new SessionStore(() => {
      calls++;
      return Promise.resolve('Recovered first prompt');
    });
    store.apply(ev('PreToolUse', { tool_name: 'Read', tool_input: { file_path: '/a.ts' } }));
    store.apply(ev('PostToolUse', { tool_name: 'Read' }));
    await new Promise((r) => setTimeout(r, 0));
    expect(store.views()[0]?.title).toBe('Recovered first prompt');
    expect(calls).toBe(1);
  });

  it('never overrides a title from a real prompt', async () => {
    const store = new SessionStore(() => Promise.resolve('From transcript'));
    store.apply(ev('UserPromptSubmit', { prompt: 'Real prompt' }));
    await new Promise((r) => setTimeout(r, 0));
    expect(store.views()[0]?.title).toBe('Real prompt');
  });

  it('keeps "New session" if the lookup fails', async () => {
    const store = new SessionStore(() => Promise.reject(new Error('ENOENT')));
    store.apply(ev('Stop'));
    await new Promise((r) => setTimeout(r, 0));
    expect(store.views()[0]?.title).toBe('New session');
  });
});
