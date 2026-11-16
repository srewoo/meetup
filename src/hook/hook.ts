// Entry point Claude Code runs for every registered hook event.
//
// Contract: this script must NEVER break or noticeably slow Claude Code.
// - Any failure (app not running, bad token, timeout) → exit 0 with no output,
//   so Claude Code behaves exactly as if meetUp were not installed.
// - Ordinary events are fire-and-forget with a short timeout.
// - Permission prompts and AskUserQuestion block until the user decides in the
//   widget, hands off to VS Code, or the hold window expires.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { AUTH_HEADER, EVENT_TIMEOUT_MS, HOST, MAX_HOLD_SECONDS, TOKEN_FILE } from '../shared/config';
import { readPort } from '../shared/portFile';
import { brokerReplySchema, type Envelope, type HostInfo } from '../shared/hookEvent';
import { modeFor } from './mode';
import { permissionOutput, questionOutput, replyOutput, serializeOutput, type HookOutput } from './decision';

const MAX_STDIN_BYTES = 5_000_000;

/** Frequent events skip the tty lookup to keep every tool call fast. */
const FREQUENT: ReadonlySet<unknown> = new Set(['PreToolUse', 'PostToolUse', 'PostToolUseFailure']);

/**
 * Terminal device of the Claude session (e.g. "ttys005"), inherited by this
 * hook process. Lets "Jump" select the exact Terminal / iTerm tab.
 */
function terminalDevice(): string | undefined {
  if (process.platform === 'win32') return undefined; // no ttys; tab jump is macOS-only
  try {
    const out = execFileSync('/bin/ps', ['-o', 'tty=', '-p', String(process.ppid)], { encoding: 'utf8', timeout: 500 }).trim();
    return /^ttys\d{1,4}$/.test(out) ? out : undefined;
  } catch {
    return undefined;
  }
}

function hostInfo(event: unknown): HostInfo {
  const info: { termProgram?: string; entrypoint?: string; bundleId?: string; tty?: string } = {};
  if (process.env.TERM_PROGRAM) info.termProgram = process.env.TERM_PROGRAM.slice(0, 100);
  if (process.env.CLAUDE_CODE_ENTRYPOINT) info.entrypoint = process.env.CLAUDE_CODE_ENTRYPOINT.slice(0, 100);
  if (process.env.__CFBundleIdentifier) info.bundleId = process.env.__CFBundleIdentifier.slice(0, 200);
  if (!FREQUENT.has(event)) {
    const tty = terminalDevice();
    if (tty) info.tty = tty;
  }
  return info;
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    const buf = chunk as Buffer;
    size += buf.length;
    if (size > MAX_STDIN_BYTES) throw new Error('stdin too large');
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function post(port: number, path: string, body: string, token: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: HOST,
        port,
        path,
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(body),
          [AUTH_HEADER]: token,
        },
        timeout: timeoutMs,
      },
      (res) => {
        const parts: Buffer[] = [];
        res.on('data', (c: Buffer) => parts.push(c));
        res.on('end', () =>
          res.statusCode === 200 ? resolve(Buffer.concat(parts).toString('utf8')) : reject(new Error(`HTTP ${res.statusCode}`)),
        );
      },
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end(body);
  });
}

async function run(): Promise<HookOutput | null> {
  const raw = await readStdin();
  const payload: unknown = JSON.parse(raw);
  if (typeof payload !== 'object' || payload === null) return null;
  const token = readFileSync(TOKEN_FILE, 'utf8').trim();
  const host = hostInfo((payload as Record<string, unknown>).hook_event_name);
  const envelope: Envelope = { payload: payload as Envelope['payload'], host };
  const body = JSON.stringify(envelope);
  const mode = modeFor(payload as Record<string, unknown>, host);
  const port = readPort();

  if (mode === 'event') {
    await post(port, '/event', body, token, EVENT_TIMEOUT_MS);
    return null;
  }
  const replyRaw = await post(port, '/prompt', body, token, (MAX_HOLD_SECONDS + 5) * 1000);
  const reply = brokerReplySchema.parse(JSON.parse(replyRaw));
  if (mode === 'permission') return permissionOutput(reply);
  if (mode === 'reply') return replyOutput(reply);
  return questionOutput(reply, (payload as Record<string, unknown>).tool_input);
}

run()
  .then((out) => {
    if (out) process.stdout.write(serializeOutput(out));
    process.exit(0);
  })
  .catch(() => process.exit(0)); // fail-open: never block Claude Code
