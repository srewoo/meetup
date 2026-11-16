import { existsSync, mkdirSync, appendFileSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

// Append-only log file with size-based rotation: meetup.log → meetup.log.1 …
// meetup.log.<keep>. Writes are synchronous: volume is a few lines a minute,
// and a crash must never lose the line that explains it.

export interface RotationOptions {
  /** Rotate once the active file exceeds this many bytes. */
  readonly maxBytes: number;
  /** How many rotated files to keep besides the active one. */
  readonly keep: number;
}

export const LOG_FILE_NAME = 'meetup.log';
export const DEFAULT_ROTATION: RotationOptions = { maxBytes: 1_000_000, keep: 3 };

export type LogSink = (line: string) => void;

function rotate(file: string, keep: number): void {
  const oldest = `${file}.${keep}`;
  if (existsSync(oldest)) unlinkSync(oldest);
  for (let i = keep - 1; i >= 1; i--) {
    const from = `${file}.${i}`;
    if (existsSync(from)) renameSync(from, `${file}.${i + 1}`);
  }
  if (existsSync(file)) renameSync(file, `${file}.1`);
}

function sizeOf(file: string): number {
  try {
    return statSync(file).size;
  } catch {
    return 0;
  }
}

/**
 * Returns a sink that appends lines to <dir>/meetup.log. The directory is
 * owner-only; the file is created 0600. A sink never throws: a full disk
 * must not take the widget down with it.
 */
export function createFileSink(dir: string, opts: RotationOptions = DEFAULT_ROTATION): LogSink {
  const file = join(dir, LOG_FILE_NAME);
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  } catch {
    /* handled per write below */
  }
  return (line) => {
    try {
      if (sizeOf(file) + line.length + 1 > opts.maxBytes) rotate(file, opts.keep);
      appendFileSync(file, `${line}\n`, { mode: 0o600 });
    } catch {
      /* unwritable log dir — the console sink still has the line */
    }
  };
}
