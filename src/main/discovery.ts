import { readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { log } from './logger';
import type { SessionStore } from './sessionStore';
import { readTranscriptState, type TranscriptState } from './transcriptTurn';

// Discovery, at launch and then every few minutes. meetUp only hears about a
// session when it fires a hook, so after a restart an idle agent (one waiting
// on you) would stay invisible, and so would a session whose hooks never
// loaded. The file watcher (transcriptWatch.ts) finds the latter within a
// second; this scan is the safety net behind it.
// This lists main-thread transcripts (~/.claude/projects/<project>/<id>.jsonl,
// not the subagent files below them) changed recently and seeds the store.

/** Where Claude Code keeps transcripts: <project>/<session id>.jsonl. */
export const TRANSCRIPTS_DIR = join(homedir(), '.claude', 'projects');
export const DISCOVER_MAX_AGE_MS = 60 * 60_000;
const DISCOVER_LIMIT = 20;
/** Claude Code names transcripts by session id (a UUID). */
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface Found {
  readonly id: string;
  readonly path: string;
  readonly modifiedAt: number;
}

async function filesIn(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries.filter((e) => e.isFile() && e.name.endsWith('.jsonl')).map((e) => join(dir, e.name));
  } catch {
    return []; // unreadable project folder: skip it
  }
}

/** Newest transcripts changed within maxAgeMs, newest first. */
export async function recentTranscripts(root: string, now: number, maxAgeMs = DISCOVER_MAX_AGE_MS, limit = DISCOVER_LIMIT): Promise<Found[]> {
  let projects: string[];
  try {
    projects = (await readdir(root, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => join(root, e.name));
  } catch {
    return []; // no ~/.claude/projects yet
  }
  const files = (await Promise.all(projects.map(filesIn))).flat();
  const found: Found[] = [];
  for (const path of files) {
    const id = basename(path, '.jsonl');
    if (!SESSION_ID.test(id)) continue;
    try {
      const { mtimeMs } = await stat(path);
      if (now - mtimeMs <= maxAgeMs) found.push({ id, path, modifiedAt: mtimeMs });
    } catch {
      continue; // deleted between readdir and stat
    }
  }
  return found.sort((a, b) => b.modifiedAt - a.modifiedAt).slice(0, limit);
}

export interface DiscoverOptions {
  readonly root?: string;
  readonly now?: number;
  readonly readState?: (path: string) => Promise<TranscriptState | null>;
}

/** Seeds the store with recent sessions it doesn't know yet. Returns how many were added. */
export async function discoverSessions(store: SessionStore, opts: DiscoverOptions = {}): Promise<number> {
  const root = opts.root ?? TRANSCRIPTS_DIR;
  const readState = opts.readState ?? readTranscriptState;
  const found = await recentTranscripts(root, opts.now ?? Date.now());
  let added = 0;
  for (const f of found) {
    try {
      const t = await readState(f.path);
      if (t?.cwd && store.seed(f.id, f.path, t)) added++;
    } catch {
      continue; // unreadable transcript: the session shows up on its next hook
    }
  }
  if (added > 0) log.info('discovered sessions', { found: found.length, added });
  return added;
}
