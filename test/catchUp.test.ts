import { describe, expect, it } from 'vitest';
import type { Envelope, HookPayload } from '../src/shared/hookEvent';
import { SessionStore } from '../src/main/sessionStore';
import { activityFromJsonl, type Activity } from '../src/main/transcriptActivity';
import { transcriptStateFromJsonl, type TranscriptState } from '../src/main/transcriptTurn';

const PATH = '/Users/me/.claude/projects/x/s1.jsonl';
const none = (): Promise<null> => Promise.resolve(null);
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const t = (p: Partial<TranscriptState>): TranscriptState => ({ turnEndedAt: null, turnOpen: false, lastAssistantAt: null, cwd: '/Users/me/polish', modifiedAt: Date.now(), ...p });
const reads = (p: Partial<TranscriptState>): (() => Promise<TranscriptState>) => () => Promise.resolve(t(p));
const ev = (p: Partial<HookPayload> & { hook_event_name: string }): Envelope => ({ payload: { session_id: 's1', cwd: '/Users/me/polish', transcript_path: PATH, ...p }, host: {} });
const line = (o: object): string => JSON.stringify(o);

describe('a turn that started without a hook', () => {
  it('moves a finished agent back to working once the model replies in an open turn', async () => {
    const store = new SessionStore(none, none, Date.now, none, reads({ turnOpen: true, lastAssistantAt: Date.now() + 10_000 }));
    store.apply(ev({ hook_event_name: 'Stop' }));
    expect(store.views()[0]?.phase).toBe('done');
    store.touch('s1', PATH);
    await flush();
    expect(store.views()[0]).toMatchObject({ phase: 'working', status: 'Working…' });
  });

  it('stays done when the open turn has no reply newer than the last hook', async () => {
    // The Stop hook can beat the turn_duration entry to disk: the "open" turn is the one that just ended.
    const store = new SessionStore(none, none, Date.now, none, reads({ turnOpen: true, lastAssistantAt: Date.now() - 5_000 }));
    store.apply(ev({ hook_event_name: 'Stop' }));
    store.touch('s1', PATH);
    await flush();
    expect(store.views()[0]?.phase).toBe('done');
  });

  it('stays done when the transcript stopped moving (a turn the user interrupted)', async () => {
    const store = new SessionStore(none, none, Date.now, none, reads({ turnOpen: true, lastAssistantAt: Date.now() + 10_000, modifiedAt: Date.now() - 5 * 60_000 }));
    store.apply(ev({ hook_event_name: 'Stop' }));
    store.reconcile();
    await flush();
    expect(store.views()[0]?.phase).toBe('done');
  });

  it('never overrides a prompt that is waiting on the user', async () => {
    const store = new SessionStore(none, none, Date.now, none, reads({ turnOpen: true, lastAssistantAt: Date.now() + 10_000 }));
    store.apply(ev({ hook_event_name: 'Stop' }));
    store.setPending('s1', { kind: 'reply', id: 'p', lastMessage: '', expiresAt: Date.now() + 10_000 });
    store.touch('s1', PATH);
    await flush();
    expect(store.views()[0]?.pending).not.toBeNull();
    expect(store.views()[0]?.status).not.toBe('Working…');
  });

  it('finds the newest reply of an open turn, and none once the turn ended', () => {
    const open = [
      line({ type: 'system', subtype: 'turn_duration', timestamp: '2026-12-01T10:00:00.000Z' }),
      line({ type: 'user', message: { role: 'user' }, timestamp: '2026-12-01T10:01:00.000Z' }),
      line({ type: 'assistant', message: { model: 'claude-opus-5-5' }, timestamp: '2026-12-01T10:01:05.000Z' }),
      line({ type: 'assistant', isSidechain: true, message: { model: 'claude-haiku-5-5' }, timestamp: '2026-12-01T10:01:09.000Z' }),
      line({ type: 'assistant', message: { model: '<synthetic>' }, timestamp: '2026-12-01T10:01:10.000Z' }),
      line({ type: 'user', message: { role: 'user' }, timestamp: '2026-12-01T10:01:11.000Z' }),
    ].join('\n');
    expect(transcriptStateFromJsonl(open)).toMatchObject({ turnOpen: true, lastAssistantAt: Date.parse('2026-12-01T10:01:05.000Z') });
    const waiting = [line({ type: 'system', subtype: 'turn_duration', timestamp: '2026-12-01T10:00:00.000Z' }), line({ type: 'user', message: { role: 'user' }, timestamp: '2026-12-01T10:01:00.000Z' })].join('\n');
    expect(transcriptStateFromJsonl(waiting)).toMatchObject({ turnOpen: true, lastAssistantAt: null });
  });
});

describe('SessionStore.touch (transcript file watcher)', () => {
  it('adds a session meetUp has no hooks from, and catches a lost Stop on a known one', async () => {
    const store = new SessionStore(none, none, Date.now, none, reads({ turnOpen: true }), none);
    store.touch('new', PATH);
    await flush();
    expect(store.views().map((v) => [v.id, v.phase])).toEqual([['new', 'working']]);

    const stuck = new SessionStore(none, none, Date.now, none, reads({ turnEndedAt: Date.now() + 1_000 }), none);
    stuck.apply(ev({ hook_event_name: 'UserPromptSubmit', prompt: 'Fix it' }));
    stuck.touch('s1', PATH);
    await flush();
    expect(stuck.views()[0]?.phase).toBe('done');
  });

  it('does not bring back a session the user crossed off, until a hook says it is alive', async () => {
    const store = new SessionStore(none, none, Date.now, none, reads({ turnOpen: true }), none);
    store.apply(ev({ hook_event_name: 'Stop' }));
    store.dismiss('s1');
    store.touch('s1', PATH);
    await flush();
    expect(store.views()).toHaveLength(0);
    expect(store.seed('s1', PATH, t({}))).toBe(false);
    store.apply(ev({ hook_event_name: 'UserPromptSubmit', prompt: 'Back again' }));
    expect(store.views()).toHaveLength(1);
  });

  it('ignores a transcript with no working directory, and reads each new file once at a time', async () => {
    let calls = 0;
    const slow = (): Promise<TranscriptState> => {
      calls++;
      return Promise.resolve(t({ cwd: null }));
    };
    const store = new SessionStore(none, none, Date.now, none, slow, none);
    store.touch('a', PATH);
    store.touch('a', PATH);
    await flush();
    expect(calls).toBe(1);
    expect(store.views()).toHaveLength(0);
  });
});

describe('steps rebuilt from the transcript', () => {
  const use = (id: string, name: string, input: object, extra: object = {}): string => line({ type: 'assistant', ...extra, message: { content: [{ type: 'tool_use', id, name, input }] } });
  const result = (id: string, is_error = false): string => line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error, content: 'secret output' }] } });
  const jsonl = [
    '{"cut in half',
    use('t0', 'Bash', { command: 'npm test' }),
    result('t0', true),
    line({ type: 'user', message: { content: 'Now fix the login bug' } }),
    use('t1', 'Read', { file_path: '/a/login.ts' }),
    result('t1'),
    use('t2', 'Bash', { command: 'npm run lint', description: 'Lint' }),
    result('t2', true),
    use('t3', 'TodoWrite', { todos: [{ content: 'Fix login', status: 'completed', activeForm: 'Fixing login' }, { content: 'Add test', status: 'in_progress', activeForm: 'Adding test' }] }),
    use('sub', 'Grep', { pattern: 'x' }, { isSidechain: true }),
    line({ type: 'api-request-blob', message: { content: [{ type: 'tool_use', id: 'blob', name: 'Write', input: {} }] } }),
    use('t4', 'Edit', { file_path: '/a/login.ts' }),
  ].join('\n');

  it('reads tool calls, their results, the task list and failures since the last prompt', () => {
    const a = activityFromJsonl(jsonl);
    expect(a.calls.map((c) => [c.name, c.status])).toEqual([['Bash', 'failed'], ['Read', 'done'], ['Bash', 'failed'], ['Edit', 'running']]);
    expect(a.failures).toBe(1); // the first failure was before the user's last prompt
    expect(a.todos).toMatchObject({ todos: [{ content: 'Fix login' }, { content: 'Add test' }] });
    expect(JSON.stringify(a)).not.toContain('secret output');
  });

  it('gives a discovered session its steps and progress, but never overwrites what hooks reported', async () => {
    const activity = (): Promise<Activity> => Promise.resolve(activityFromJsonl(jsonl));
    const store = new SessionStore(none, none, Date.now, none, none, activity);
    store.seed('found', PATH, t({ turnEndedAt: Date.now() - 1_000 }));
    await flush();
    const v = store.views()[0];
    expect(v).toMatchObject({ failures: 1, progressDone: 1, progressTotal: 2 });
    expect(v?.steps.map((s) => s.label)).toEqual(['Fix login', 'Adding test']); // the task list is the checklist

    const noTasks = (): Promise<Activity> => Promise.resolve({ ...activityFromJsonl(jsonl), todos: null });
    const plain = new SessionStore(none, none, Date.now, none, none, noTasks);
    plain.seed('found', PATH, t({ turnEndedAt: Date.now() - 1_000 }));
    await flush();
    expect(plain.views()[0]?.steps.map((s) => [s.label, s.status])).toEqual([['npm test', 'failed'], ['Read login.ts', 'done'], ['Lint', 'failed'], ['Edit login.ts', 'done']]);

    const live = new SessionStore(none, none, Date.now, none, none, activity);
    live.seed('found', PATH, t({ turnOpen: true }));
    live.apply({ payload: { session_id: 'found', hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'ls' }, tool_use_id: 'h1' }, host: {} });
    await flush();
    expect(live.views()[0]?.steps.map((s) => s.label)).toEqual(['ls']);
  });
});
