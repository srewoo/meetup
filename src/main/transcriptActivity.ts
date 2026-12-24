import { TASK_TOOLS } from './describeTool';
import type { StepTracker } from './stepTracker';
import type { TaskTracker } from './taskTracker';
import { readTail } from './transcriptModel';

// What an agent did recently, rebuilt from its transcript. Steps, the task
// list and the failure count normally come from hooks and live in memory, so a
// meetUp restart (or a session whose hooks never loaded) would show an agent
// with no steps. This reads the same facts back: which tools ran and whether
// they failed. Tool inputs are only passed to describeTool for the step label,
// exactly as with hooks; message text and tool output are never kept.

/** Enough for the last few dozen tool calls even with large entries in between. */
export const ACTIVITY_TAIL_BYTES = 512 * 1024;
const MAX_CALLS = 40;

export interface ToolCall {
  readonly id: string;
  readonly name: string;
  readonly input: unknown;
  status: 'running' | 'done' | 'failed';
}

export interface Activity {
  /** Main-thread tool calls, oldest first (task-list tools excluded). */
  readonly calls: readonly ToolCall[];
  /** Input of the newest TodoWrite, which carries the whole list; null if none. */
  readonly todos: unknown;
  /** Tool calls that failed since the user's last prompt. */
  readonly failures: number;
}

interface Block {
  readonly type?: unknown;
  readonly id?: unknown;
  readonly name?: unknown;
  readonly input?: unknown;
  readonly tool_use_id?: unknown;
  readonly is_error?: unknown;
}

interface Entry {
  readonly type?: unknown;
  readonly isSidechain?: unknown;
  readonly isMeta?: unknown;
  readonly message?: { readonly content?: unknown };
}

function blocksOf(e: Entry): readonly Block[] {
  const c = e.message?.content;
  return Array.isArray(c) ? c.filter((b): b is Block => typeof b === 'object' && b !== null) : [];
}

/** A prompt the user typed (not a tool result or an injected notice). */
function isHumanPrompt(e: Entry): boolean {
  if (e.isMeta === true) return false;
  const c = e.message?.content;
  if (typeof c === 'string') return !c.trimStart().startsWith('<');
  return blocksOf(e).some((b) => b.type === 'text') && !blocksOf(e).some((b) => b.type === 'tool_result');
}

export function activityFromJsonl(content: string): Activity {
  const calls: ToolCall[] = [];
  const byId = new Map<string, ToolCall>();
  let todos: unknown = null;
  let failures = 0;
  for (const line of content.split('\n')) {
    if (!line.includes('"tool_use"') && !line.includes('"tool_result"') && !line.includes('"user"')) continue;
    let e: Entry;
    try {
      e = JSON.parse(line) as Entry;
    } catch {
      continue; // first line of the tail is usually cut in half
    }
    if (typeof e !== 'object' || e === null || e.isSidechain === true) continue;
    if (e.type === 'assistant') {
      for (const b of blocksOf(e)) {
        if (b.type !== 'tool_use' || typeof b.id !== 'string' || typeof b.name !== 'string') continue;
        if (b.name === 'TodoWrite') todos = b.input;
        if (TASK_TOOLS.has(b.name)) continue;
        const call: ToolCall = { id: b.id.slice(0, 200), name: b.name.slice(0, 200), input: b.input, status: 'running' };
        calls.push(call);
        byId.set(call.id, call);
        if (calls.length > MAX_CALLS) byId.delete(calls.shift()?.id ?? '');
      }
    } else if (e.type === 'user') {
      if (isHumanPrompt(e)) failures = 0;
      for (const b of blocksOf(e)) {
        if (b.type !== 'tool_result' || typeof b.tool_use_id !== 'string') continue;
        const failed = b.is_error === true;
        if (failed) failures++;
        const call = byId.get(b.tool_use_id);
        if (call) call.status = failed ? 'failed' : 'done';
      }
    }
  }
  return { calls, todos, failures };
}

/** null if the path isn't a transcript. */
export async function readActivity(path: string): Promise<Activity | null> {
  const tail = await readTail(path, ACTIVITY_TAIL_BYTES);
  return tail === null ? null : activityFromJsonl(tail);
}

/** Replays the calls into a session's trackers. Returns the failure count. */
export function restoreActivity(a: Activity, steps: StepTracker, tasks: TaskTracker, working: boolean): number {
  if (a.todos !== null) tasks.apply('TodoWrite', a.todos);
  for (const c of a.calls) {
    const p = { session_id: 'restore', hook_event_name: 'PreToolUse', tool_name: c.name, tool_input: c.input, tool_use_id: c.id };
    steps.start(p);
    if (c.status !== 'running') steps.finish(p, c.status);
  }
  if (!working) steps.finishRunning(); // nothing is running in a turn that is over
  return a.failures;
}
