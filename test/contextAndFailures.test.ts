import { describe, expect, it } from 'vitest';
import { SessionStore } from '../src/main/sessionStore';
import { lastContextTokensFromJsonl } from '../src/main/transcriptContext';
import { usageBody } from '../src/hook/usageBody';
import { contextText } from '../src/renderer/views/meta';
import type { Envelope, HookPayload } from '../src/shared/hookEvent';

const ev = (hook_event_name: string, extra: Partial<HookPayload> = {}): Envelope => ({
  payload: { session_id: 's1', hook_event_name, cwd: '/tmp/demo', transcript_path: '/t.jsonl', ...extra } as HookPayload,
  host: {},
});
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const none = (): Promise<null> => Promise.resolve(null);
const view = (store: SessionStore) => store.views()[0];

const assistant = (usage: Record<string, number>, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({ type: 'assistant', message: { role: 'assistant', model: 'claude-opus-5-5', usage }, ...extra });

describe('lastContextTokensFromJsonl', () => {
  it('sums input, cache-write and cache-read tokens of the newest main-thread reply', () => {
    const content = [
      '{"half a line',
      assistant({ input_tokens: 1, cache_read_input_tokens: 10 }),
      assistant({ input_tokens: 5, cache_creation_input_tokens: 100, cache_read_input_tokens: 50_000, output_tokens: 999 }),
      assistant({ input_tokens: 7 }, { isSidechain: true }),
      JSON.stringify({ type: 'user', message: { role: 'user', content: 'usage' } }),
    ].join('\n');
    expect(lastContextTokensFromJsonl(content)).toBe(50_105);
  });

  it('is null without assistant usage', () => {
    expect(lastContextTokensFromJsonl('{"type":"user"}\n')).toBeNull();
  });
});

describe('context meter', () => {
  it('estimates from the transcript with a guessed window', async () => {
    const store = new SessionStore(none, none, Date.now, () => Promise.resolve(50_000));
    store.apply(ev('UserPromptSubmit', { prompt: 'hi' }));
    await flush();
    expect(view(store)?.context).toEqual({ percent: 25, tokens: 50_000, window: 200_000, exact: false });
  });

  it('guesses the 1M window when the transcript already holds more than 200k tokens', async () => {
    const store = new SessionStore(none, none, Date.now, () => Promise.resolve(250_000));
    store.apply(ev('UserPromptSubmit', { prompt: 'hi' }));
    await flush();
    expect(view(store)?.context).toEqual({ percent: 25, tokens: 250_000, window: 1_000_000, exact: false });
  });

  it('prefers the status line, and keeps its window for later transcript reads', async () => {
    let now = 1_000;
    const store = new SessionStore(none, () => Promise.resolve('claude-opus-5-5'), () => now, () => Promise.resolve(500_000));
    store.apply(ev('UserPromptSubmit', { prompt: 'hi' }));
    await flush();
    store.setContext('s1', { used_percentage: 40, window_size: 1_000_000, model: 'claude-opus-5-5' });
    expect(view(store)?.context).toMatchObject({ percent: 40, exact: true, window: 1_000_000 });
    now += 20_000;
    store.apply(ev('Stop'));
    await flush();
    expect(view(store)?.context).toEqual({ percent: 50, tokens: 500_000, window: 1_000_000, exact: true });
  });

  it('learns a model window from one session and uses it for another', async () => {
    const store = new SessionStore(none, () => Promise.resolve('claude-opus-5-5'), Date.now, () => Promise.resolve(100_000));
    store.apply(ev('SessionStart', { session_id: 'cli' }));
    store.setContext('cli', { used_percentage: 3, window_size: 1_000_000, model: 'claude-opus-5-5' });
    store.apply(ev('UserPromptSubmit', { session_id: 'vscode', prompt: 'x', model: 'claude-opus-5-5' }));
    await flush();
    expect(store.views().find((s) => s.id === 'vscode')?.context).toMatchObject({ percent: 10, window: 1_000_000, exact: false });
  });

  it('never creates a session from a status line', () => {
    const store = new SessionStore(none, none);
    store.setContext('ghost', { used_percentage: 5, window_size: 200_000 });
    expect(store.views()).toHaveLength(0);
  });

  it('describes exact and estimated fills', () => {
    expect(contextText({ percent: 42.4, tokens: null, window: 1_000_000, exact: true })).toBe('Context 42% full · 1.0M window');
    expect(contextText({ percent: 25, tokens: 50_000, window: 200_000, exact: false })).toBe(
      'Context ~25% full · 50k of 200k tokens (window size estimated)',
    );
  });
});

describe('failure badge', () => {
  it('counts failed tool calls, the helpers’ too, until the next real prompt', () => {
    const store = new SessionStore(none, none, Date.now, none);
    store.apply(ev('UserPromptSubmit', { prompt: 'go' }));
    store.apply(ev('PreToolUse', { tool_name: 'Bash', tool_use_id: 't1', tool_input: { command: 'false' } }));
    store.apply(ev('PostToolUseFailure', { tool_name: 'Bash', tool_use_id: 't1' }));
    store.apply(ev('PostToolUseFailure', { tool_name: 'Read', tool_use_id: 't2', agent_id: 'a1', agent_type: 'Explore' }));
    expect(view(store)?.failures).toBe(2);
    store.apply(ev('UserPromptSubmit', { prompt: '<task-notification>done</task-notification>' }));
    expect(view(store)?.failures).toBe(2); // injected notice is not the user
    store.apply(ev('Stop'));
    store.apply(ev('UserPromptSubmit', { prompt: 'next' }));
    expect(view(store)?.failures).toBe(0);
  });

  it('marks a helper whose Agent call failed, and says so in the progress label', () => {
    const store = new SessionStore(none, none, Date.now, none);
    store.apply(ev('PreToolUse', { tool_name: 'Agent', tool_use_id: 'L1', tool_input: { description: 'Scan repo', subagent_type: 'Explore' } }));
    store.apply(ev('SubagentStart', { agent_id: 'a1', agent_type: 'Explore' }));
    store.apply(ev('PostToolUseFailure', { tool_name: 'Agent', tool_use_id: 'L1', tool_input: { description: 'Scan repo' }, tool_response: { agentId: 'a1' } }));
    expect(view(store)?.helpers[0]).toMatchObject({ failed: true, status: 'Failed', phase: 'done' });
    expect(view(store)?.progressLabel).toBe('helpers done · 1 failed');
  });
});

describe('usageBody context', () => {
  it('sends this session’s context fill with its id, and nothing else', () => {
    const raw = JSON.stringify({
      session_id: 's1',
      cwd: '/private',
      model: { id: 'claude-opus-5-5', display_name: 'Opus' },
      context_window: { used_percentage: 12, context_window_size: 200_000, total_input_tokens: 1 },
    });
    expect(JSON.parse(usageBody(raw) ?? 'null')).toEqual({
      session_id: 's1',
      context: { used_percentage: 12, window_size: 200_000, model: 'claude-opus-5-5' },
    });
  });

  it('skips context while Claude Code still reports null', () => {
    expect(usageBody(JSON.stringify({ session_id: 's1', context_window: { used_percentage: null, context_window_size: 200_000 } }))).toBeNull();
  });
});
