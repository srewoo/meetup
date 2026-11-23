import { readTail } from './transcriptModel';

// How full a session's context window is, from its transcript: the input side
// of the newest main-thread assistant response (input + cache writes + cache
// reads), the same formula Claude Code's status line uses. Only these token
// counts are extracted; message content is never kept.

function count(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0;
}

function tokensOf(entry: unknown): number | null {
  if (typeof entry !== 'object' || entry === null) return null;
  const e = entry as { type?: unknown; isSidechain?: unknown; message?: { model?: unknown; usage?: unknown } };
  if (e.type !== 'assistant' || e.isSidechain === true || e.message?.model === '<synthetic>') return null;
  const u = e.message?.usage;
  if (typeof u !== 'object' || u === null) return null;
  const r = u as Record<string, unknown>;
  const total = count(r.input_tokens) + count(r.cache_creation_input_tokens) + count(r.cache_read_input_tokens);
  return total > 0 ? total : null;
}

/** Context tokens from the last assistant entry in JSONL content, or null. */
export function lastContextTokensFromJsonl(content: string): number | null {
  const lines = content.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i] ?? '';
    if (!line.includes('"assistant"') || !line.includes('"usage"')) continue;
    try {
      const tokens = tokensOf(JSON.parse(line));
      if (tokens !== null) return tokens;
    } catch {
      continue; // first line of the tail is usually cut in half
    }
  }
  return null;
}

export async function readLastContextTokens(path: string): Promise<number | null> {
  const tail = await readTail(path);
  return tail === null ? null : lastContextTokensFromJsonl(tail);
}
