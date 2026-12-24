import { open } from 'node:fs/promises';
import { isTranscriptPath } from './transcriptTitle';

// The model a session is using right now = the model on the newest assistant
// line of its transcript. Hooks don't carry it on ordinary events, and the
// user can switch with /model mid-session, so we read the file's tail.
// Same guard as the title lookup: only .jsonl under ~/.claude/projects, and
// only the last 128 KB. Only the model id is extracted; nothing else is kept.

const TAIL_BYTES = 128 * 1024;
const MODEL_ID = /^[A-Za-z0-9._:@\-[\]]{1,100}$/;

/** Model id from the last assistant entry in JSONL content, or null. */
export function lastModelFromJsonl(content: string): string | null {
  const lines = content.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i] ?? '';
    if (!line.includes('"assistant"') || !line.includes('"model"')) continue;
    let entry: unknown;
    try {
      entry = JSON.parse(line);
    } catch {
      continue; // first line of the tail is usually cut in half
    }
    const model = modelOf(entry);
    if (model) return model;
  }
  return null;
}

function modelOf(entry: unknown): string | null {
  if (typeof entry !== 'object' || entry === null) return null;
  const e = entry as { type?: unknown; message?: { role?: unknown; model?: unknown } };
  if (e.type !== 'assistant' || e.message?.role !== 'assistant') return null;
  const model = e.message.model;
  // "<synthetic>" marks locally generated error/notice messages, not a model.
  if (typeof model !== 'string' || !MODEL_ID.test(model)) return null;
  return model;
}

/** Reads in flight, by "path|bytes". Callers that ask in the same moment share one read. */
const inFlight = new Map<string, Promise<string | null>>();

/**
 * Last `bytes` of a transcript, or null if the path isn't one. A catch-up
 * needs the turn state, the model and the token count at once; they share a
 * single read, and nothing is kept once it settles.
 */
export function readTail(path: string, bytes = TAIL_BYTES): Promise<string | null> {
  const key = `${path}|${bytes}`;
  const pending = inFlight.get(key);
  if (pending) return pending;
  const read = readTailNow(path, bytes).finally(() => inFlight.delete(key));
  inFlight.set(key, read);
  return read;
}

async function readTailNow(path: string, bytes: number): Promise<string | null> {
  if (!isTranscriptPath(path)) return null;
  const handle = await open(path, 'r');
  try {
    const { size } = await handle.stat();
    const length = Math.min(size, bytes);
    const buf = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buf, 0, length, size - length);
    return buf.subarray(0, bytesRead).toString('utf8');
  } finally {
    await handle.close();
  }
}

export async function readLastModel(path: string): Promise<string | null> {
  const tail = await readTail(path);
  return tail === null ? null : lastModelFromJsonl(tail);
}
