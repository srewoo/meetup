import { open } from 'node:fs/promises';
import { homedir } from 'node:os';
import { resolve, sep } from 'node:path';

// Recovers a session's title from its transcript when meetUp missed the first
// UserPromptSubmit (e.g. the session started before the hooks were loaded).
// Defence in depth: only reads .jsonl files under ~/.claude/projects, and only
// the first 256 KB.

const MAX_BYTES = 256 * 1024;

function textOf(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

export function isTranscriptPath(path: string, root = resolve(homedir(), '.claude', 'projects')): boolean {
  const full = resolve(path);
  return full.startsWith(root + sep) && full.endsWith('.jsonl');
}

/** Text of the first real user prompt in JSONL transcript content, or null. */
export function firstPromptFromJsonl(content: string): string | null {
  for (const line of content.split('\n')) {
    if (!line.includes('"user"')) continue;
    let entry: unknown;
    try {
      entry = JSON.parse(line);
    } catch {
      continue; // last line may be cut off by the byte limit
    }
    const text = promptText(entry);
    if (text) return text;
  }
  return null;
}

function promptText(entry: unknown): string | null {
  if (typeof entry !== 'object' || entry === null) return null;
  const e = entry as { type?: unknown; isMeta?: unknown; message?: { role?: unknown; content?: unknown } };
  if (e.type !== 'user' || e.isMeta === true || e.message?.role !== 'user') return null;
  const c = e.message.content;
  const raw =
    typeof c === 'string'
      ? c
      : Array.isArray(c)
        ? c.map((b: unknown) => (typeof b === 'object' && b !== null && (b as { type?: unknown }).type === 'text' ? textOf((b as { text?: unknown }).text) : '')).join(' ')
        : '';
  const text = raw.trim();
  // Skip slash-command wrappers, tool results and injected system text.
  if (!text || text.startsWith('<') || text.startsWith('[Request interrupted')) return null;
  return text;
}

export async function readFirstPrompt(path: string): Promise<string | null> {
  if (!isTranscriptPath(path)) return null;
  const handle = await open(path, 'r');
  try {
    const buf = Buffer.alloc(MAX_BYTES);
    const { bytesRead } = await handle.read(buf, 0, MAX_BYTES, 0);
    return firstPromptFromJsonl(buf.subarray(0, bytesRead).toString('utf8'));
  } finally {
    await handle.close();
  }
}
