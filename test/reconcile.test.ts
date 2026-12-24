import { describe, expect, it } from 'vitest';
import type { Envelope, HookPayload } from '../src/shared/hookEvent';
import { SessionStore } from '../src/main/sessionStore';
import { SILENT_AFTER_MS } from '../src/main/sessionFreshness';
import { lastTurnEndFromJsonl, transcriptStateFromJsonl, type TranscriptState } from '../src/main/transcriptTurn';

const PATH = '/Users/me/.claude/projects/x/s1.jsonl';
const none = (): Promise<null> => Promise.resolve(null);
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const state = (t: Partial<TranscriptState>): (() => Promise<TranscriptState>) => () =>
  Promise.resolve({ turnEndedAt: null, turnOpen: false, lastAssistantAt: null, cwd: '/Users/me/polish', modifiedAt: Date.now(), ...t });

const ev = (p: Partial<HookPayload> & { hook_event_name: string }): Envelope => ({
  payload: { session_id: 's1', cwd: '/Users/me/polish', transcript_path: PATH, ...p },
  host: {},
});

const line = (o: object): string => JSON.stringify(o);

describe('transcript state', () => {
  it('returns the turn_duration timestamp and cwd when the turn ended', () => {
    const jsonl = [
      '{"half a line',
      line({ type: 'assistant', cwd: '/Users/me/polish', message: { role: 'assistant' }, timestamp: '2026-12-01T10:00:00.000Z' }),
      line({ type: 'system', subtype: 'stop_hook_summary', timestamp: '2026-12-01T10:00:01.000Z' }),
      line({ type: 'system', subtype: 'turn_duration', timestamp: '2026-12-01T10:00:02.000Z' }),
      line({ type: 'ai-title' }),
      line({ type: 'attachment', timestamp: '2026-12-01T10:00:03.000Z' }),
    ].join('\n');
    expect(transcriptStateFromJsonl(jsonl)).toEqual({ turnEndedAt: Date.parse('2026-12-01T10:00:02.000Z'), turnOpen: false, lastAssistantAt: null, cwd: '/Users/me/polish' });
  });

  it('reports an open turn when a user/assistant entry follows the last end', () => {
    const jsonl = [
      line({ type: 'system', subtype: 'turn_duration', timestamp: '2026-12-01T10:00:02.000Z' }),
      line({ type: 'user', message: { role: 'user' }, timestamp: '2026-12-01T10:01:00.000Z' }),
      line({ type: 'assistant', message: { role: 'assistant' }, timestamp: '2026-12-01T10:01:05.000Z' }),
    ].join('\n');
    expect(transcriptStateFromJsonl(jsonl)).toMatchObject({ turnEndedAt: null, turnOpen: true, lastAssistantAt: Date.parse('2026-12-01T10:01:05.000Z') });
  });

  it('ignores subagent lines, relative cwds and non-conversation entries', () => {
    const sidechain = line({ type: 'assistant', isSidechain: true, cwd: 'relative/dir', timestamp: '2026-12-01T10:05:00.000Z' });
    const end = line({ type: 'system', subtype: 'turn_duration', timestamp: '2026-12-01T10:00:02.000Z' });
    expect(lastTurnEndFromJsonl(`${end}\n${sidechain}`)).toBe(Date.parse('2026-12-01T10:00:02.000Z'));
    expect(transcriptStateFromJsonl(`${end}\n${sidechain}`).cwd).toBeNull();
    expect(transcriptStateFromJsonl(line({ type: 'mode' }))).toEqual({ turnEndedAt: null, turnOpen: false, lastAssistantAt: null, cwd: null });
  });
});

describe('SessionStore.reconcile', () => {
  it('moves an agent stuck on working to done when its turn already ended', async () => {
    const store = new SessionStore(none, none, Date.now, none, state({ turnEndedAt: Date.now() + 1_000 }));
    store.apply(ev({ hook_event_name: 'UserPromptSubmit', prompt: 'Fix the bug' }));
    expect(store.views()[0]?.phase).toBe('working');
    store.reconcile();
    await flush();
    expect(store.views()[0]).toMatchObject({ phase: 'done', status: 'Done — your turn', quietSince: null });
  });

  it('leaves a working agent alone when the turn end predates the last hook', async () => {
    const store = new SessionStore(none, none, Date.now, none, state({ turnEndedAt: Date.now() - 60_000 }));
    store.apply(ev({ hook_event_name: 'UserPromptSubmit', prompt: 'Fix the bug' }));
    store.reconcile();
    await flush();
    expect(store.views()[0]?.phase).toBe('working');
  });

  it('re-reads model and context even inside the per-event throttle', () => {
    let reads = 0;
    const model = (): Promise<string> => ((reads++, Promise.resolve('claude-opus-5-5')));
    const store = new SessionStore(none, model, () => 0, none, none);
    store.apply(ev({ hook_event_name: 'UserPromptSubmit', prompt: 'Hi' }));
    expect(reads).toBe(1);
    store.reconcile();
    expect(reads).toBe(2);
  });

  it('skips ended sessions and sessions without a transcript', () => {
    let reads = 0;
    const counting = (): Promise<null> => ((reads++, Promise.resolve(null)));
    const store = new SessionStore(none, none, Date.now, none, counting);
    store.apply(ev({ hook_event_name: 'SessionEnd', reason: 'other' }));
    store.apply({ payload: { session_id: 's2', hook_event_name: 'UserPromptSubmit', prompt: 'x' }, host: {} });
    store.reconcile();
    expect(reads).toBe(0);
  });

  it('flags a session whose transcript moves while no hooks arrive', async () => {
    const store = new SessionStore(none, none, Date.now, none, state({ modifiedAt: Date.now() + SILENT_AFTER_MS + 1_000 }));
    store.apply(ev({ hook_event_name: 'Stop' }));
    expect(store.views()[0]?.hooksSilent).toBe(false);
    store.reconcile();
    await flush();
    expect(store.views()[0]?.hooksSilent).toBe(true);
  });

  it('counts a transcript write as activity for a working agent', async () => {
    const later = Date.now() + 90_000;
    const store = new SessionStore(none, none, Date.now, none, state({ modifiedAt: later }));
    store.apply(ev({ hook_event_name: 'UserPromptSubmit', prompt: 'Long think' }));
    store.reconcile();
    await flush();
    expect(store.views()[0]?.quietSince).toBe(later);
  });
});

describe('SessionStore.seed', () => {
  const t = (p: Partial<TranscriptState>): TranscriptState => ({ turnEndedAt: null, turnOpen: false, lastAssistantAt: null, cwd: '/Users/me/polish', modifiedAt: Date.now(), ...p });

  it('shows a discovered session as done, working or idle from its transcript', () => {
    const store = new SessionStore(none, none, Date.now, none, none);
    expect(store.seed('a', PATH, t({ turnEndedAt: Date.now() - 5_000 }))).toBe(true);
    store.seed('b', PATH, t({ turnOpen: true }));
    store.seed('c', PATH, t({ turnOpen: true, modifiedAt: Date.now() - 30 * 60_000 }));
    const byId = new Map(store.views().map((v) => [v.id, v]));
    expect(byId.get('a')).toMatchObject({ phase: 'done', project: 'Polish' });
    expect(byId.get('b')?.phase).toBe('working');
    expect(byId.get('c')).toMatchObject({ phase: 'waiting', status: 'Idle' });
  });

  it('never replaces a session meetUp already knows', () => {
    const store = new SessionStore(none, none, Date.now, none, none);
    store.apply(ev({ hook_event_name: 'UserPromptSubmit', prompt: 'Live one' }));
    expect(store.seed('s1', PATH, t({ turnEndedAt: Date.now() }))).toBe(false);
    expect(store.views()[0]?.phase).toBe('working');
  });

  it('recovers the title for a discovered session', async () => {
    const store = new SessionStore(() => Promise.resolve('Fix the login bug'), none, Date.now, none, none);
    store.seed('a', PATH, t({}));
    await flush();
    expect(store.views()[0]?.title).toBe('Fix the login bug');
  });
});
