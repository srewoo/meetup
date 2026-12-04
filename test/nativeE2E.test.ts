import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PromptBroker } from '../src/main/promptBroker';
import { boundPort, startServer } from '../src/main/server';
import { SessionStore } from '../src/main/sessionStore';
import { UsageStore } from '../src/main/usageStore';
import { buildCommand, type Runner } from '../src/scripts/settingsMerge';
import { buildStatusCommand } from '../src/scripts/statusLineMerge';
import { writePort } from '../src/shared/portFile';
import { encodeOriginal } from '../src/shared/statusLineChain';

// End-to-end with the real meetUp server: the exact commands meetUp writes
// into ~/.claude/settings.json for the native binaries, run by /bin/sh the
// way Claude Code runs them. Skipped when native/ has not been built.

const BIN = resolve('native', 'target', 'release');
const HOOK: Runner = { exe: join(BIN, 'meetup-hook'), electron: false };
const STATUS: Runner = { exe: join(BIN, 'meetup-statusline'), electron: false };
const built = process.platform !== 'win32' && existsSync(HOOK.exe) && existsSync(STATUS.exe);

const PORT = 47951;
const TOKEN = 'e'.repeat(64);

let server: Server;
let store: SessionStore;
let broker: PromptBroker;
let usage: UsageStore;
let home: string;

function sh(command: string, stdin: string, env: Record<string, string> = {}): Promise<{ code: number; stdout: string }> {
  return new Promise((done) => {
    const child = execFile('/bin/sh', ['-c', command], { env: { ...process.env, MEETUP_HOME: home, MEETUP_PORT: String(PORT), ...env } }, (err, stdout) =>
      done({ code: err && typeof err.code === 'number' ? err.code : 0, stdout }),
    );
    child.stdin?.end(stdin);
  });
}

const hook = (payload: unknown, env: Record<string, string> = {}) => sh(buildCommand(HOOK, null), JSON.stringify(payload), env);

async function pendingId(sessionId: string): Promise<string> {
  for (let i = 0; i < 100; i++) {
    const id = store.views().find((s) => s.id === sessionId)?.pending?.id;
    if (id) return id;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('prompt never arrived');
}

beforeAll(async () => {
  store = new SessionStore();
  usage = new UsageStore();
  broker = new PromptBroker(store, 5_000);
  server = await startServer({ store, broker, usage, token: TOKEN, ports: [PORT] });
  home = mkdtempSync(join(tmpdir(), 'meetup-native-'));
  writeFileSync(join(home, 'token'), TOKEN);
});

afterAll(() => {
  server.close();
});

describe.skipIf(!built)('native hook end-to-end', () => {
  it('forwards ordinary events and prints nothing', async () => {
    const res = await hook({ session_id: 'n1', hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: '/a/b.md' } });
    expect(res).toEqual({ code: 0, stdout: '' });
    expect(store.views().find((s) => s.id === 'n1')?.status).toBe('Reading b.md');
  });

  it('holds a PermissionRequest until the widget allows it', async () => {
    const pending = hook({ session_id: 'n2', hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'ls' } });
    broker.resolve('n2', await pendingId('n2'), { kind: 'allow' });
    expect(JSON.parse((await pending).stdout)).toEqual({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } } });
  });

  it('passes a deny note back to Claude', async () => {
    const pending = hook({ session_id: 'n3', hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'npm i' } });
    broker.resolve('n3', await pendingId('n3'), { kind: 'deny', message: 'use pnpm ✓' });
    const out = JSON.parse((await pending).stdout) as { hookSpecificOutput: { decision: { message: string } } };
    expect(out.hookSpecificOutput.decision.message).toBe('The user denied this from meetUp and said: use pnpm ✓');
  });

  it('answers AskUserQuestion from the widget', async () => {
    const input = { questions: [{ question: 'Which DB?', options: [{ label: 'Postgres' }, { label: 'SQLite' }] }] };
    const pending = hook({ session_id: 'n4', hook_event_name: 'PreToolUse', tool_name: 'AskUserQuestion', tool_input: input });
    broker.resolve('n4', await pendingId('n4'), { kind: 'answer', answers: { 'Which DB?': 'Postgres' } });
    const out = JSON.parse((await pending).stdout) as { hookSpecificOutput: { updatedInput: unknown } };
    expect(out.hookSpecificOutput.updatedInput).toEqual({ ...input, answers: { 'Which DB?': 'Postgres' } });
  });

  it('fails open when the app is not running, or meetUp was deleted', async () => {
    expect(await hook({ session_id: 'x', hook_event_name: 'PermissionRequest', tool_name: 'Bash' }, { MEETUP_PORT: '1' })).toEqual({ code: 0, stdout: '' });
    const gone = buildCommand({ exe: '/nope/meetup-hook', electron: false }, null);
    expect(await sh(gone, '{}')).toEqual({ code: 0, stdout: '' });
  });

  it('finds the app on a fallback port via the port file', async () => {
    const base = 47960;
    const squatter = createServer().listen(base, '127.0.0.1');
    await new Promise((r) => squatter.once('listening', r));
    const s2 = await startServer({ store, broker, usage, token: TOKEN, ports: [base, base + 1] });
    try {
      expect(boundPort(s2)).toBe(base + 1);
      writePort(base + 1, join(home, 'port'));
      await hook({ session_id: 'nfb', hook_event_name: 'UserPromptSubmit', prompt: 'via fallback' }, { MEETUP_PORT: String(base) });
      expect(store.views().find((s) => s.id === 'nfb')?.title).toBe('via fallback');
    } finally {
      s2.close();
      squatter.close();
      writePort(PORT, join(home, 'port'));
    }
  });
});

describe.skipIf(!built)('native status line end-to-end', () => {
  const input = JSON.stringify({
    session_id: 'n1',
    context_window: { used_percentage: 37, context_window_size: 1_000_000 },
    rate_limits: { five_hour: { used_percentage: 86, resets_at: Math.floor(Date.now() / 1000) + 3600 } },
  });

  it('prints the original status line unchanged and relays usage', async () => {
    const original = { type: 'command', command: "printf 'line:'; wc -c | tr -d ' '" };
    const res = await sh(buildStatusCommand(STATUS, null, encodeOriginal(original)), input);
    expect(res).toEqual({ code: 0, stdout: `line:${Buffer.byteLength(input)}\n` });
    expect(usage.view()).toMatchObject({ fiveHour: { usedPercent: 86 } });
    expect(store.views().find((s) => s.id === 'n1')?.context).toMatchObject({ percent: 37, window: 1_000_000 });
  });
});
