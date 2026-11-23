// Status-line relay. Claude Code runs this as its `statusLine` command because
// the status line is the only place it reveals plan usage limits (5-hour and
// weekly); hooks never see them.
//
// Contract: the user's terminal must look exactly as it did before meetUp.
// - The original status-line command (argv[2], see statusLineChain.ts) runs
//   with the same stdin, and its output goes straight to our stdout.
// - Only what the widget shows is sent (usageBody.ts): limits, context fill,
//   cost/lines/cache/PR facts. Never paths, cwd or the transcript.
// - Sending is fire-and-forget with a short timeout, in parallel with the
//   original, and every failure is ignored. Exit code is always 0.

import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { TOKEN_FILE } from '../shared/config';
import { readPort } from '../shared/portFile';
import { decodeOriginal, originalCommand } from '../shared/statusLineChain';
import { post } from './post';
import { usageBody } from './usageBody';

const MAX_STDIN_BYTES = 1_000_000;
const RELAY_TIMEOUT_MS = 300;

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    const buf = chunk as Buffer;
    size += buf.length;
    if (size > MAX_STDIN_BYTES) break; // relay what we have; the original still runs
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function relay(raw: string): Promise<void> {
  const body = usageBody(raw);
  if (!body) return;
  const token = readFileSync(TOKEN_FILE, 'utf8').trim();
  await post(readPort(), '/usage', body, token, RELAY_TIMEOUT_MS);
}

/** Runs the user's original status line; its stdout is ours. */
function runOriginal(command: string | null, raw: string): Promise<void> {
  if (!command) return Promise.resolve();
  const shell = process.platform === 'win32' ? 'bash' : '/bin/sh'; // Claude Code uses Git Bash on Windows
  return new Promise((resolve) => {
    const child = spawn(shell, ['-c', command], { stdio: ['pipe', 'inherit', 'inherit'] });
    child.on('error', () => resolve());
    child.on('close', () => resolve());
    child.stdin.on('error', () => undefined); // original may exit without reading stdin
    child.stdin.end(raw);
  });
}

async function main(): Promise<void> {
  const raw = await readStdin();
  const command = originalCommand(decodeOriginal(process.argv[2]));
  await Promise.allSettled([relay(raw), runOriginal(command, raw)]);
}

main()
  .catch(() => undefined)
  .finally(() => process.exit(0));
