import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { discoverSessions, recentTranscripts } from '../src/main/discovery';
import { SessionStore } from '../src/main/sessionStore';
import type { TranscriptState } from '../src/main/transcriptTurn';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const none = (): Promise<null> => Promise.resolve(null);

function tree(now: number): string {
  const root = mkdtempSync(join(tmpdir(), 'meetup-projects-'));
  const proj = join(root, '-Users-me-polish');
  mkdirSync(join(proj, A, 'subagents'), { recursive: true });
  const file = (path: string, ageMs: number): void => {
    writeFileSync(path, '{}\n');
    const at = (now - ageMs) / 1000;
    utimesSync(path, at, at);
  };
  file(join(proj, `${A}.jsonl`), 60_000);
  file(join(proj, `${B}.jsonl`), 5_000);
  file(join(proj, `${C}.jsonl`), 3 * 60 * 60_000); // too old
  file(join(proj, 'notes.jsonl'), 1_000); // not a session id
  file(join(proj, A, 'subagents', `${C}.jsonl`), 1_000); // subagent transcript: not listed
  return root;
}

describe('discovery', () => {
  it('lists recent main-thread transcripts, newest first', async () => {
    const now = Date.now();
    const found = await recentTranscripts(tree(now), now);
    expect(found.map((f) => f.id)).toEqual([B, A]);
  });

  it('returns nothing when the projects folder is missing', async () => {
    expect(await recentTranscripts(join(tmpdir(), 'meetup-does-not-exist'), Date.now())).toEqual([]);
  });

  it('seeds the store with sessions that have a known cwd', async () => {
    const now = Date.now();
    const store = new SessionStore(none, none, Date.now, none, none);
    const readState = (path: string): Promise<TranscriptState | null> =>
      Promise.resolve({ turnEndedAt: now - 1_000, turnOpen: false, lastAssistantAt: null, cwd: path.includes(A) ? '/Users/me/polish' : null, modifiedAt: now - 1_000 });
    const added = await discoverSessions(store, { root: tree(now), now, readState });
    expect(added).toBe(1);
    expect(store.views().map((v) => v.id)).toEqual([A]);
  });
});
