import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Envelope, HookPayload } from '../src/shared/hookEvent';
import { SessionStore } from '../src/main/sessionStore';

// Replays a real Claude Code 2.1.323 run (two parallel Explore subagents),
// captured via hooks and scrubbed. See test/fixtures/subagent-run.jsonl.
const events: HookPayload[] = readFileSync(join(__dirname, 'fixtures', 'subagent-run.jsonl'), 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((l) => JSON.parse(l) as HookPayload);

const env = (payload: HookPayload): Envelope => ({ payload, host: {} });
const noTitle = (): Promise<null> => Promise.resolve(null);

function replay(upTo: (p: HookPayload, i: number) => boolean): SessionStore {
  const store = new SessionStore(noTitle);
  for (let i = 0; i < events.length; i++) {
    const p = events[i] as HookPayload;
    store.apply(env(p));
    if (upTo(p, i)) break;
  }
  return store;
}

describe('subagents from a real captured run', () => {
  it('shows one parent row with two labelled helpers while they work', () => {
    // Stop right after the first helper tool call has started.
    const store = replay((p) => p.hook_event_name === 'PreToolUse' && p.agent_id !== undefined);
    const views = store.views();
    expect(views).toHaveLength(1); // still ONE agent row
    const s = views[0];
    expect(s?.title).toBe('Launch two Explore subagents');
    expect(s?.status).toBe('2 helpers working');
    expect(s?.helpers.map((h) => h.label)).toEqual(['Glob src/*.ts listing', 'Read src/a.ts file']);
    expect(s?.helpers.every((h) => h.agentType === 'Explore' && h.phase === 'working')).toBe(true);
    expect(s).toMatchObject({ progressDone: 0, progressTotal: 2, progressLabel: 'helpers done' });
    const reading = s?.helpers.find((h) => h.label === 'Read src/a.ts file');
    expect(reading?.status).toBe('Reading a.ts');
  });

  it('keeps helper tool calls out of the parent step list', () => {
    const store = replay(() => false);
    const s = store.views()[0];
    const labels = s?.steps.map((st) => st.label) ?? [];
    expect(labels).toEqual(['Agent: Glob src/*.ts listing', 'Agent: Read src/a.ts file']);
    expect(labels.some((l) => l.includes('Handback'))).toBe(false);
  });

  it('ends with both helpers done, each with its own steps, and the parent done', () => {
    const s = replay(() => false).views()[0];
    expect(s?.phase).toBe('done');
    expect(s?.helpers.map((h) => h.phase)).toEqual(['done', 'done']);
    expect(s?.helpers.map((h) => h.steps.map((st) => `${st.label}:${st.status}`))).toEqual([
      ['Find src/*.ts:done'],
      ['Read a.ts:done'],
    ]);
    // Injected <task-notification> prompts must not clear helpers mid-turn.
    expect(s?.helpers).toHaveLength(2);
  });

  it('gives helpers colours different from the parent', () => {
    const s = replay(() => false).views()[0];
    expect(s?.helpers.every((h) => h.colorIndex !== s.colorIndex)).toBe(true);
  });

  it('clears finished helpers when the user starts a new turn', () => {
    const store = replay(() => false);
    store.apply(env({ session_id: 'fixture-session', hook_event_name: 'UserPromptSubmit', prompt: 'next task' }));
    expect(store.views()[0]?.helpers).toHaveLength(0);
  });

  it('keeps the parent typing while background helpers run after its turn ended', () => {
    const store = new SessionStore(noTitle);
    const sid = { session_id: 's' };
    const launch = { tool_name: 'Agent', tool_use_id: 'T1', tool_input: { description: 'Rewrite docs', subagent_type: 'general-purpose' } };
    store.apply(env({ ...sid, hook_event_name: 'PreToolUse', ...launch }));
    // Background launch returns immediately, before SubagentStart.
    store.apply(env({ ...sid, hook_event_name: 'PostToolUse', ...launch, tool_response: { agentId: 'B1', status: 'async_launched' } }));
    store.apply(env({ ...sid, hook_event_name: 'SubagentStart', agent_id: 'B1', agent_type: 'general-purpose' }));
    store.apply(env({ ...sid, hook_event_name: 'Stop' })); // parent's turn ends
    let s = store.views()[0];
    expect(s?.phase).toBe('working');
    expect(s?.status).toBe('Waiting on 1 helper');
    expect(s?.helpers[0]).toMatchObject({ label: 'Rewrite docs', phase: 'working' });

    store.apply(env({ ...sid, hook_event_name: 'SubagentStop', agent_id: 'B1', agent_type: 'general-purpose' }));
    s = store.views()[0];
    expect(s?.phase).toBe('done');
    expect(s?.helpers[0]?.phase).toBe('done');
  });

  it('does not clear helpers on injected <task-notification> prompts', () => {
    const store = new SessionStore(noTitle);
    const sid = { session_id: 's' };
    store.apply(env({ ...sid, hook_event_name: 'SubagentStart', agent_id: 'B1', agent_type: 'x' }));
    store.apply(env({ ...sid, hook_event_name: 'SubagentStop', agent_id: 'B1', agent_type: 'x' }));
    store.apply(env({ ...sid, hook_event_name: 'Stop' }));
    store.apply(env({ ...sid, hook_event_name: 'UserPromptSubmit', prompt: '<task-notification>done</task-notification>' }));
    expect(store.views()[0]?.helpers).toHaveLength(1);
  });

  it('corrects a wrong FIFO guess using the parent PostToolUse agentId', () => {
    const store = new SessionStore(noTitle);
    const sid = { session_id: 's' };
    store.apply(env({ ...sid, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'T1', tool_input: { description: 'First', subagent_type: 'Explore' } }));
    store.apply(env({ ...sid, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'T2', tool_input: { description: 'Second', subagent_type: 'Explore' } }));
    // Starts arrive in the opposite order to the launches.
    store.apply(env({ ...sid, hook_event_name: 'SubagentStart', agent_id: 'B', agent_type: 'Explore' }));
    store.apply(env({ ...sid, hook_event_name: 'SubagentStart', agent_id: 'A', agent_type: 'Explore' }));
    store.apply(env({ ...sid, hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: 'T1', tool_input: { description: 'First', subagent_type: 'Explore' }, tool_response: { agentId: 'A' } }));
    const byId = Object.fromEntries((store.views()[0]?.helpers ?? []).map((h) => [h.id, h.label]));
    expect(byId.A).toBe('First');
  });
});
