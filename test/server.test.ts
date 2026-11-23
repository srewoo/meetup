import { execFile, spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PromptBroker } from '../src/main/promptBroker';
import { boundPort, startServer } from '../src/main/server';
import { writePort } from '../src/shared/portFile';
import { createServer } from 'node:http';
import { SessionStore } from '../src/main/sessionStore';
import { UsageStore } from '../src/main/usageStore';

const PORT = 47899;
const TOKEN = 'a'.repeat(64);
const URL_BASE = `http://127.0.0.1:${PORT}`;

let server: Server;
let store: SessionStore;
let broker: PromptBroker;
let usage: UsageStore;
let hookJs: string;
let home: string;

const envelope = (event: string, extra: Record<string, unknown> = {}) => ({
  payload: { session_id: 'e2e', hook_event_name: event, cwd: '/tmp/demo', ...extra },
  host: {},
});

async function post(path: string, body: unknown, headers: Record<string, string> = { 'x-meetup-token': TOKEN }) {
  return fetch(`${URL_BASE}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
}

function runHook(payload: unknown): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [hookJs], { env: { ...process.env, MEETUP_HOME: home, MEETUP_PORT: String(PORT), MEETUP_HOLD_SECONDS: '5' } });
    let out = '';
    child.stdout.on('data', (c: Buffer) => (out += c.toString()));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`exit ${code}`))));
    child.stdin.end(JSON.stringify(payload));
  });
}

beforeAll(async () => {
  store = new SessionStore();
  usage = new UsageStore();
  broker = new PromptBroker(store, 5_000);
  server = await startServer({ store, broker, usage, token: TOKEN, ports: [PORT] });
  home = mkdtempSync(join(tmpdir(), 'meetup-test-'));
  writeFileSync(join(home, 'token'), TOKEN);
  hookJs = join(home, 'hook.js');
  await build({ entryPoints: ['src/hook/hook.ts'], bundle: true, platform: 'node', format: 'cjs', outfile: hookJs, logLevel: 'silent' });
});

afterAll(() => {
  server.close();
});

describe('local server', () => {
  it('rejects requests without the token', async () => {
    expect((await post('/event', envelope('Stop'), {})).status).toBe(401);
    expect((await post('/event', envelope('Stop'), { 'x-meetup-token': 'b'.repeat(64) })).status).toBe(401);
  });

  it('rejects foreign Host headers (DNS rebinding)', async () => {
    const res = await new Promise<number>((resolve) => {
      execFile('curl', ['-s', '-o', '/dev/null', '-w', '%{http_code}', '-H', 'Host: evil.com', `${URL_BASE}/health`], (_e, stdout) =>
        resolve(Number(stdout)),
      );
    });
    expect(res).toBe(403);
  });

  it('rejects invalid payloads and unknown envelope fields', async () => {
    expect((await post('/event', { nope: true })).status).toBe(400);
    expect((await post('/event', { ...envelope('Stop'), extra: 1 })).status).toBe(400);
  });

  it('rejects oversized bodies', async () => {
    const res = await post('/event', envelope('UserPromptSubmit', { prompt: 'x'.repeat(1_100_000) })).catch(() => null);
    expect(res === null || res.status === 413).toBe(true);
  });

  it('applies events to the store', async () => {
    expect((await post('/event', envelope('UserPromptSubmit', { prompt: 'hello there' }))).status).toBe(200);
    expect(store.views().find((s) => s.id === 'e2e')?.title).toBe('hello there');
  });
});

describe('hook.js end-to-end', () => {
  it('forwards ordinary events and prints nothing', async () => {
    const out = await runHook({ session_id: 'hook1', hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: '/a/b.md' } });
    expect(out).toBe('');
    expect(store.views().find((s) => s.id === 'hook1')?.status).toBe('Reading b.md');
  });

  it('blocks on PermissionRequest and prints the allow decision', async () => {
    const pending = runHook({ session_id: 'hook2', hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'ls' } });
    let promptId: string | undefined;
    for (let i = 0; i < 50 && !promptId; i++) {
      await new Promise((r) => setTimeout(r, 50));
      promptId = store.views().find((s) => s.id === 'hook2')?.pending?.id;
    }
    expect(promptId).toBeDefined();
    broker.resolve('hook2', promptId as string, { kind: 'allow' });
    expect(JSON.parse(await pending)).toEqual({
      hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } },
    });
  });

  it('fails open (exit 0, no output) when the app is not running', async () => {
    const child = spawn(process.execPath, [hookJs], { env: { ...process.env, MEETUP_HOME: home, MEETUP_PORT: '1' } });
    let out = '';
    child.stdout.on('data', (c: Buffer) => (out += c.toString()));
    child.stdin.end(JSON.stringify({ session_id: 'x', hook_event_name: 'PermissionRequest', tool_name: 'Bash' }));
    const code = await new Promise((r) => child.on('close', r));
    expect(code).toBe(0);
    expect(out).toBe('');
  });

  it('finds the app on a fallback port via the port file', async () => {
    const base = 47910;
    const squatter = createServer().listen(base, '127.0.0.1');
    await new Promise((r) => squatter.once('listening', r));
    const s2 = await startServer({ store, broker, usage, token: TOKEN, ports: [base, base + 1, base + 2] });
    try {
      expect(boundPort(s2)).toBe(base + 1);
      const home2 = mkdtempSync(join(tmpdir(), 'meetup-test-'));
      writeFileSync(join(home2, 'token'), TOKEN);
      writePort(base + 1, join(home2, 'port'));
      const child = spawn(process.execPath, [hookJs], { env: { ...process.env, MEETUP_HOME: home2, MEETUP_PORT: String(base) } });
      child.stdin.end(JSON.stringify({ session_id: 'fallback', hook_event_name: 'UserPromptSubmit', prompt: 'via fallback' }));
      expect(await new Promise((r) => child.on('close', r))).toBe(0);
      expect(store.views().find((s) => s.id === 'fallback')?.title).toBe('via fallback');
    } finally {
      s2.close();
      squatter.close();
    }
  });

  it('gives up with a clear error when every port is busy', async () => {
    await expect(startServer({ store, broker, usage, token: TOKEN, ports: [PORT] })).rejects.toThrow(/no free port/);
  });

  it('fails open on garbage stdin', async () => {
    await expect(runHook('not json at all')).resolves.toBe('');
  });
});
