import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { modelLabel } from '../src/shared/modelLabel';
import { lastModelFromJsonl } from '../src/main/transcriptModel';
import { SessionStore } from '../src/main/sessionStore';

const assistant = (model: string) => JSON.stringify({ type: 'assistant', message: { role: 'assistant', model, content: [] } });
const user = JSON.stringify({ type: 'user', message: { role: 'user', content: 'mentions "assistant" and "model"' } });

describe('modelLabel', () => {
  it.each([
    ['claude-opus-5-5', 'opus', 'Opus 5.5'],
    ['claude-fable-5-1', 'fable', 'Fable 5.1'],
    ['claude-sonnet-4-5-20250929', 'sonnet', 'Sonnet 4.5'],
    ['claude-haiku-5-5', 'haiku', 'Haiku 5.5'],
    ['claude-opus-5-5[1m]', 'opus', 'Opus 5.5 · 1M'],
    ['us.anthropic.claude-haiku-4-5-v1:0', 'haiku', 'Haiku 4.5'],
    ['claude-opus-4', 'opus', 'Opus 4'],
  ])('%s → %s %s', (id, family, short) => {
    expect(modelLabel(id)).toEqual({ family, short, id });
  });

  it('falls back to a clipped raw id for unknown models', () => {
    expect(modelLabel('gpt-something')).toMatchObject({ family: 'other', short: 'gpt-something' });
    expect(modelLabel('a-very-long-unknown-model-name').short).toBe('a-very-long-unkno…');
  });
});

describe('lastModelFromJsonl', () => {
  it('returns the newest assistant model, so /model switches show up', () => {
    const content = [assistant('claude-fable-5-1'), user, assistant('claude-opus-5-5'), user].join('\n');
    expect(lastModelFromJsonl(content)).toBe('claude-opus-5-5');
  });

  it('skips synthetic messages, cut-off lines and user lines', () => {
    const content = ['{"type":"assistant","message":{"mod', assistant('claude-haiku-5-5'), assistant('<synthetic>'), user].join('\n');
    expect(lastModelFromJsonl(content)).toBe('claude-haiku-5-5');
    expect(lastModelFromJsonl(user)).toBeNull();
  });
});

describe('SessionStore model', () => {
  const ev = (hook_event_name: string, extra: Record<string, unknown> = {}) => ({
    payload: { session_id: 's1', hook_event_name, transcript_path: '/t.jsonl', ...extra },
    host: {},
  });
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it('takes the model from the transcript and refreshes it at most once per window', async () => {
    let model = 'claude-fable-5-1';
    let reads = 0;
    let now = 1_000;
    const store = new SessionStore(() => Promise.resolve('t'), () => ((reads++, Promise.resolve(model))), () => now);
    store.apply(ev('UserPromptSubmit', { prompt: 'x' }));
    await flush();
    expect(store.views()[0]?.model).toBe('claude-fable-5-1');
    model = 'claude-opus-5-5';
    store.apply(ev('Stop'));
    await flush();
    expect(reads).toBe(1); // throttled
    now += 11_000;
    store.apply(ev('Stop'));
    await flush();
    expect(store.views()[0]?.model).toBe('claude-opus-5-5');
  });

  it('prefers a model the hook payload carries (SessionStart)', async () => {
    const store = new SessionStore(() => Promise.resolve(null), () => Promise.resolve(null));
    store.apply(ev('SessionStart', { model: 'claude-sonnet-5-5' }));
    await flush();
    expect(store.views()[0]?.model).toBe('claude-sonnet-5-5');
  });

  it('reads the real tail of a transcript file under the projects root', async () => {
    const { readLastModel } = await import('../src/main/transcriptModel');
    const dir = mkdtempSync(join(tmpdir(), 'meetup-model-'));
    mkdirSync(join(dir, 'p'));
    const file = join(dir, 'p', 'x.jsonl');
    writeFileSync(file, [assistant('claude-fable-5-1'), assistant('claude-opus-5-5')].join('\n'));
    expect(await readLastModel(file)).toBeNull(); // outside ~/.claude/projects → refused
  });
});
