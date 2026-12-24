import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodeOriginal } from '../src/shared/statusLineChain';

// Differential test: the native Rust hook / status-line binaries must behave
// exactly like hook.js / statusline.js. Both run on the same stdin and env
// against a capturing fake server; stdout, exit code, and every request
// (path, headers, body) must match byte for byte. Skipped when the native
// binaries have not been built (`cargo build --release` in native/).

const BIN_DIR = join('native', 'target', 'release');
const ext = process.platform === 'win32' ? '.exe' : '';
const HOOK_BIN = join(BIN_DIR, `meetup-hook${ext}`);
const STATUS_BIN = join(BIN_DIR, `meetup-statusline${ext}`);
const built = existsSync(HOOK_BIN) && existsSync(STATUS_BIN);

const TOKEN = 'd'.repeat(64);

interface Captured {
  readonly method: string;
  readonly url: string;
  readonly headers: Readonly<Record<string, string | undefined>>;
  readonly body: string;
}
interface Run {
  readonly code: number;
  readonly stdout: string;
  readonly requests: readonly Captured[];
}

let server: Server;
let port = 0;
let home: string;
let hookJs: string;
let statusJs: string;
let captured: Captured[] = [];
let respond: (req: Captured) => { status: number; body: string } = () => ({ status: 200, body: '{"ok":true}' });

function capture(req: IncomingMessage, body: string): Captured {
  const pick = ['host', 'content-type', 'content-length', 'x-meetup-token'];
  return { method: req.method ?? '', url: req.url ?? '', headers: Object.fromEntries(pick.map((h) => [h, req.headers[h] as string | undefined])), body };
}

function exec(file: string, args: readonly string[], stdin: string, env: Record<string, string>): Promise<Run> {
  captured = [];
  return new Promise((resolve) => {
    const child = execFile(file, [...args], { env: { ...process.env, MEETUP_HOME: home, MEETUP_PORT: String(port), ...env }, encoding: 'utf8' }, (err, stdout) =>
      resolve({ code: err && typeof err.code === 'number' ? err.code : 0, stdout, requests: captured }),
    );
    child.stdin?.on('error', () => undefined);
    child.stdin?.end(stdin);
  });
}

/** Runs the JS script and the native binary on the same input; returns both. */
async function both(kind: 'hook' | 'statusline', stdin: string, opts: { env?: Record<string, string>; arg?: string } = {}): Promise<[Run, Run]> {
  const env = { TERM_PROGRAM: '', CLAUDE_CODE_ENTRYPOINT: '', __CFBundleIdentifier: '', ...opts.env };
  const args = opts.arg === undefined ? [] : [opts.arg];
  const js = await exec(process.execPath, [kind === 'hook' ? hookJs : statusJs, ...args], stdin, env);
  const native = await exec(kind === 'hook' ? HOOK_BIN : STATUS_BIN, args, stdin, env);
  return [js, native];
}

async function same(kind: 'hook' | 'statusline', stdin: string, opts: { env?: Record<string, string>; arg?: string } = {}): Promise<Run> {
  const [js, native] = await both(kind, stdin, opts);
  expect(native).toEqual(js);
  expect(native.code).toBe(0);
  return native;
}

beforeAll(async () => {
  server = createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (c: Buffer) => parts.push(c));
    req.on('end', () => {
      const c = capture(req, Buffer.concat(parts).toString('utf8'));
      captured.push(c);
      const r = respond(c);
      res.writeHead(r.status, { 'content-type': 'application/json' });
      res.end(r.body);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
  home = mkdtempSync(join(tmpdir(), 'meetup-parity-'));
  writeFileSync(join(home, 'token'), `${TOKEN}\n`);
  hookJs = join(home, 'hook.js');
  statusJs = join(home, 'statusline.js');
  const opts = { bundle: true, platform: 'node', format: 'cjs', logLevel: 'silent' } as const;
  await build({ ...opts, entryPoints: ['src/hook/hook.ts'], outfile: hookJs });
  await build({ ...opts, entryPoints: ['src/hook/statusline.ts'], outfile: statusJs });
});

afterAll(() => {
  server.close();
});

const reply = (body: unknown, status = 200): void => {
  respond = () => ({ status, body: typeof body === 'string' ? body : JSON.stringify(body) });
};

describe.skipIf(!built)('native hook matches hook.js', () => {
  it('fire-and-forget events: same request, no output', async () => {
    reply({ ok: true });
    for (const event of ['PreToolUse', 'PostToolUse', 'SessionStart', 'UserPromptSubmit', 'Notification']) {
      const run = await same('hook', JSON.stringify({ session_id: 's1', hook_event_name: event, tool_name: 'Bash', tool_input: { command: 'ls' } }));
      expect(run.requests.map((r) => r.url)).toEqual(['/event']);
      expect(run.stdout).toBe('');
    }
  });

  it('passes env host info through, sliced like JS', async () => {
    reply({ ok: true });
    const env = { TERM_PROGRAM: `iTerm.app${'x'.repeat(150)}`, CLAUDE_CODE_ENTRYPOINT: 'cli', __CFBundleIdentifier: 'com.microsoft.VSCode' };
    const run = await same('hook', JSON.stringify({ session_id: 's1', hook_event_name: 'PostToolUse' }), { env });
    const sent = JSON.parse(run.requests[0]?.body ?? '{}') as { host: { termProgram: string } };
    expect(sent.host.termProgram).toHaveLength(100);
  });

  it('keeps awkward payloads byte-identical (unicode, integral floats, index keys, big numbers)', async () => {
    reply({ ok: true });
    const raw = '{"session_id":"s1","hook_event_name":"PostToolUse","tool_input":{"b":1,"10":2,"2":3,"x":5.0,"y":1.5,"big":12345678901234567,"s":"é 🚀 \\u0001 \\u2028","n":null,"a":[true,false]}}';
    await same('hook', raw);
  });

  it.each([
    ['allow', { resolution: 'allow' }],
    ['always allow', { resolution: 'allow', permissions: [{ type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'rm -rf build' }], behavior: 'allow', destination: 'localSettings' }] }],
    ['always allow, nothing to add', { resolution: 'allow', permissions: [] }],
    ['permissions of the wrong type', { resolution: 'allow', permissions: ['Bash'] }],
    ['deny with a note', { resolution: 'deny', message: '  use pnpm — not npm ✓ 🚀 ' }],
    ['deny with a blank note', { resolution: 'deny', message: '   ' }],
    ['handoff', { resolution: 'handoff' }],
    ['unknown key', { resolution: 'allow', extra: 1 }],
    ['bad resolution', { resolution: 'maybe' }],
    ['over-long message', { resolution: 'deny', message: 'x'.repeat(8001) }],
  ])('PermissionRequest: %s', async (_name, body) => {
    reply(body);
    const run = await same('hook', JSON.stringify({ session_id: 's1', hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'rm -rf build' } }));
    expect(run.requests.map((r) => r.url)).toEqual(['/prompt']);
  });

  it.each([
    ['answer merged into tool input', { resolution: 'answer', answers: { 'Which DB?': 'Postgres ✓' } }, { questions: [{ question: 'Which DB?' }], answers: { old: 'x' }, '3': 'idx' }],
    ['answer with array tool input', { resolution: 'answer', answers: { q: 'a' } }, [1, 2]],
    ['dismissed', { resolution: 'deny' }, { questions: [] }],
    ['handoff', { resolution: 'handoff' }, { questions: [] }],
  ])('AskUserQuestion: %s', async (_name, body, toolInput) => {
    reply(body);
    await same('hook', JSON.stringify({ session_id: 's1', hook_event_name: 'PreToolUse', tool_name: 'AskUserQuestion', tool_input: toolInput }));
  });

  it('Stop: reply text, blank reply, subagent and SDK runs', async () => {
    reply({ resolution: 'reply', message: '\n now add tests 🧪 ' });
    expect((await same('hook', JSON.stringify({ session_id: 's1', hook_event_name: 'Stop' }))).stdout).not.toBe('');
    reply({ resolution: 'reply', message: '  ' });
    expect((await same('hook', JSON.stringify({ session_id: 's1', hook_event_name: 'Stop' }))).stdout).toBe('');
    reply({ ok: true });
    expect((await same('hook', JSON.stringify({ session_id: 's1', hook_event_name: 'Stop', agent_id: 'a1' }))).requests[0]?.url).toBe('/event');
    const sdk = await same('hook', JSON.stringify({ session_id: 's1', hook_event_name: 'Stop' }), { env: { CLAUDE_CODE_ENTRYPOINT: 'sdk-cli' } });
    expect(sdk.requests[0]?.url).toBe('/event');
  });

  it('fails open: server errors, bad JSON stdin, non-object payloads', async () => {
    reply({ error: 'bad request' }, 400);
    await same('hook', JSON.stringify({ session_id: 's1', hook_event_name: 'PermissionRequest', tool_name: 'Bash' }));
    reply('not json');
    await same('hook', JSON.stringify({ session_id: 's1', hook_event_name: 'PermissionRequest', tool_name: 'Bash' }));
    reply({ ok: true });
    for (const raw of ['', '{', 'null', '42', '"x"', '[1,2]']) await same('hook', raw);
  });

  it('fails open with no server listening, and when the token is missing', async () => {
    const event = JSON.stringify({ session_id: 's1', hook_event_name: 'PermissionRequest', tool_name: 'Bash' });
    await same('hook', event, { env: { MEETUP_PORT: '1' } });
    await same('hook', event, { env: { MEETUP_HOME: join(home, 'missing') } });
  });

  it('answers --self-test without reading stdin', async () => {
    const run = await exec(HOOK_BIN, ['--self-test'], '', {});
    expect(run.stdout.trim()).toMatch(/^meetup-hook ok \d+\.\d+\.\d+$/);
    expect(run.requests).toEqual([]);
  });
});

describe.skipIf(!built)('native status line matches statusline.js', () => {
  const full = JSON.stringify({
    session_id: 'cli-1',
    session_name: `name ${'n'.repeat(250)} 🚀`,
    cwd: '/secret',
    transcript_path: '/x',
    model: { id: 'claude-opus-5-5', display_name: 'Opus' },
    context_window: { used_percentage: 37.5, context_window_size: 1_000_000 },
    cost: { total_cost_usd: 1.25, total_duration_ms: 5.0, total_api_duration_ms: -1, total_lines_added: 10, total_lines_removed: 2.5 },
    effort: { level: 'high' },
    fast_mode: true,
    thinking: { enabled: false },
    prompt_cache: { warm: true, expires_at: 1_800_000_000 },
    pr: { number: 7, url: 'https://github.com/acme/app/pull/7', review_state: 'changes requested' },
    workspace: { git_worktree: 'feature-x' },
    agent: { name: 'reviewer' },
    rate_limits: {
      five_hour: { used_percentage: 86, resets_at: 1_800_000_100 },
      seven_day: { used_percentage: null },
      spend_limit: { used_percentage: 12.5, resets_at: 1_800_000_200, used_usd: 3, limit_usd: 'x', period: 'month' },
    },
  });

  it.each([
    ['full report', full],
    ['limits only, no session', JSON.stringify({ rate_limits: { five_hour: { used_percentage: 1, resets_at: 2 } } })],
    ['session facts only', JSON.stringify({ session_id: 's', cost: { total_cost_usd: 0.5 } })],
    ['nothing worth sending', JSON.stringify({ session_id: 's', cwd: '/x' })],
    ['invalid JSON', '{nope'],
    ['empty stdin', ''],
  ])('relays the same body: %s', async (_name, input) => {
    reply({ ok: true });
    await same('statusline', input, { arg: 'none' });
  });

  it('runs the original status line with the same stdin and output', async () => {
    reply({ ok: true });
    const original = encodeOriginal({ type: 'command', command: "printf 'line:'; wc -c | tr -d ' '; echo err >&2" });
    const run = await same('statusline', full, { arg: original });
    expect(run.stdout).toBe(`line:${Buffer.byteLength(full)}\n`);
  });

  it('ignores a missing, blank, non-command or garbled original', async () => {
    reply({ ok: true });
    for (const arg of ['', 'not base64!', encodeOriginal({ type: 'static', text: 'x' }), encodeOriginal({ type: 'command', command: '  ' })]) {
      await same('statusline', full, { arg });
    }
  });

  it('survives an original that exits without reading stdin', async () => {
    reply({ ok: true });
    const big = JSON.stringify({ session_id: 's', pad: 'p'.repeat(900_000) });
    await same('statusline', big, { arg: encodeOriginal({ type: 'command', command: 'echo done' }) });
  });
});
