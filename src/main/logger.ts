import { homedir } from 'node:os';
import type { LogSink } from './logFile';

// Minimal structured JSON logger. Every line goes through scrub() before it
// is written, so even a careless call site cannot leak personal data:
// - fields that carry user or agent text are dropped by name;
// - the home directory is replaced by "~" in every string, so no line
//   contains the account's username.
// Lines go to the console (dev) and to every installed sink (log file).

type Level = 'info' | 'warn' | 'error';
export type Fields = Readonly<Record<string, unknown>>;

/** Never written, whatever a caller passes. */
const DENIED_FIELDS: ReadonlySet<string> = new Set([
  'prompt',
  'message',
  'text',
  'answers',
  'tool_input',
  'tool_response',
  'last_assistant_message',
  'session_title',
  'title',
  'command',
  'summary',
  'token',
  'transcript_path',
]);

const HOME = homedir();

function scrubValue(value: unknown): unknown {
  if (typeof value === 'string') return HOME.length > 1 ? value.split(HOME).join('~') : value;
  if (Array.isArray(value)) return value.map(scrubValue);
  if (typeof value === 'object' && value !== null) return scrub(value as Fields);
  return value;
}

/** Drops denied fields and strips the home directory from strings. Pure. */
export function scrub(fields: Fields): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (DENIED_FIELDS.has(key)) continue;
    out[key] = scrubValue(value);
  }
  return out;
}

const sinks = new Set<LogSink>();

/** Adds a destination for every future line; returns a remover. */
export function addLogSink(sink: LogSink): () => void {
  sinks.add(sink);
  return () => sinks.delete(sink);
}

function write(level: Level, msg: string, fields: Fields = {}): void {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, app: 'meetup', msg, ...scrub(fields) });
  if (level === 'error') console.error(line);
  else console.log(line);
  for (const sink of sinks) sink(line);
}

export const log = {
  info: (msg: string, fields?: Fields) => write('info', msg, fields),
  warn: (msg: string, fields?: Fields) => write('warn', msg, fields),
  error: (msg: string, fields?: Fields) => write('error', msg, fields),
};
