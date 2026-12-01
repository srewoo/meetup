import { stat } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { readTail } from './transcriptModel';

// A session's state as its transcript shows it. Claude Code writes a `system`
// entry (stop_hook_summary, then turn_duration) once a turn is over, so a lost
// or late Stop hook can be caught up from the file. Only entry types,
// timestamps and the working directory are read; message content is never kept.

const TURN_END: ReadonlySet<string> = new Set(['turn_duration', 'stop_hook_summary']);
const CONVERSATION: ReadonlySet<string> = new Set(['user', 'assistant', 'system']);
const MAX_CWD = 4096;

export interface TranscriptState {
  /** Epoch ms the last turn ended; null while a turn is open or unknown. */
  readonly turnEndedAt: number | null;
  /** A main-thread user/assistant entry comes after the last turn end. */
  readonly turnOpen: boolean;
  /** Working directory on the newest entry that has one. */
  readonly cwd: string | null;
  /** File modification time, epoch ms. */
  readonly modifiedAt: number;
}

type Turn = { readonly kind: 'ended'; readonly at: number } | { readonly kind: 'open' } | null;

interface Entry {
  readonly type?: unknown;
  readonly subtype?: unknown;
  readonly isSidechain?: unknown;
  readonly timestamp?: unknown;
  readonly cwd?: unknown;
}

/** null = not a main-thread conversation entry (keep looking). */
function turnOf(e: Entry): Turn {
  if (typeof e.type !== 'string' || !CONVERSATION.has(e.type) || e.isSidechain === true) return null;
  if (e.type !== 'system') return { kind: 'open' }; // user/assistant after the last turn end
  if (typeof e.subtype !== 'string' || !TURN_END.has(e.subtype)) return null;
  const at = typeof e.timestamp === 'string' ? Date.parse(e.timestamp) : Number.NaN;
  return Number.isFinite(at) ? { kind: 'ended', at } : null;
}

function cwdOf(e: Entry): string | null {
  return typeof e.cwd === 'string' && e.cwd.length <= MAX_CWD && isAbsolute(e.cwd) ? e.cwd : null;
}

/** Turn and cwd from JSONL content (newest entries win). */
export function transcriptStateFromJsonl(content: string): Omit<TranscriptState, 'modifiedAt'> {
  const lines = content.split('\n');
  let turn: Turn = null;
  let cwd: string | null = null;
  for (let i = lines.length - 1; i >= 0 && (turn === null || cwd === null); i--) {
    const line = lines[i] ?? '';
    if (!line.includes('"type"')) continue;
    let entry: unknown;
    try {
      entry = JSON.parse(line);
    } catch {
      continue; // first line of the tail is usually cut in half
    }
    if (typeof entry !== 'object' || entry === null) continue;
    turn ??= turnOf(entry as Entry);
    cwd ??= cwdOf(entry as Entry);
  }
  return { turnEndedAt: turn?.kind === 'ended' ? turn.at : null, turnOpen: turn?.kind === 'open', cwd };
}

/** Epoch ms when the last turn ended, or null if a turn is open or unknown. */
export function lastTurnEndFromJsonl(content: string): number | null {
  return transcriptStateFromJsonl(content).turnEndedAt;
}

/** null if the path isn't a transcript. */
export async function readTranscriptState(path: string): Promise<TranscriptState | null> {
  const tail = await readTail(path);
  if (tail === null) return null;
  const { mtimeMs } = await stat(path);
  return { ...transcriptStateFromJsonl(tail), modifiedAt: mtimeMs };
}
