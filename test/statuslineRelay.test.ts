import { execFile } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PromptBroker } from '../src/main/promptBroker';
import { startServer } from '../src/main/server';
import { SessionStore } from '../src/main/sessionStore';
import { UsageStore } from '../src/main/usageStore';
import { buildStatusCommand } from '../src/scripts/statusLineMerge';
import { encodeOriginal } from '../src/shared/statusLineChain';

// End-to-end: the exact command meetUp writes into statusLine, run by /bin/sh
// the way Claude Code runs it, against a live meetUp server.

const PORT = 47931;
const TOKEN = 'c'.repeat(64);
const RUNNER = { exe: process.execPath, electron: false };

let server: Server;
let usage: UsageStore;
let store: SessionStore;
let script: string;
let home: string;

const resetIn = (ms: number): number => Math.floor((Date.now() + ms) / 1000);
const input = JSON.stringify({
  session_id: 'cli-1',
  cwd: '/tmp',
  context_window: { used_percentage: 37, context_window_size: 1_000_000 },
  model: { display_name: 'Opus' },
  cost: { total_cost_usd: 1.25, total_lines_added: 10, total_lines_removed: 2 },
  pr: { number: 7, url: 'https://github.com/acme/app/pull/7' },
  rate_limits: { five_hour: { used_percentage: 86, resets_at: resetIn(3_600_000) }, seven_day: { used_percentage: 22, resets_at: resetIn(86_400_000) } },
});

function runStatusLine(command: string, env: Record<string, string> = {}): Promise<{ code: number; stdout: string }> {
  return new Promise((resolve) => {
    const child = execFile('/bin/sh', ['-c', command], { env: { ...process.env, MEETUP_HOME: home, MEETUP_PORT: String(PORT), ...env } }, (err, stdout) =>
      resolve({ code: err && typeof err.code === 'number' ? err.code : 0, stdout }),
    );
    child.stdin?.end(input);
  });
}

beforeAll(async () => {
  store = new SessionStore();
  usage = new UsageStore();
  server = await startServer({ store, broker: new PromptBroker(store, 5_000), usage, token: TOKEN, ports: [PORT] });
  home = mkdtempSync(join(tmpdir(), 'meetup-sl-'));
  writeFileSync(join(home, 'token'), TOKEN);
  script = join(home, 'statusline.js');
  await build({ entryPoints: ['src/hook/statusline.ts'], bundle: true, platform: 'node', format: 'cjs', outfile: script, logLevel: 'silent' });
});

afterAll(() => {
  server.close();
});

describe('statusline.js', () => {
  it('prints the original status line unchanged and relays usage to meetUp', async () => {
    const original = { type: 'command', command: "printf 'line:'; wc -c | tr -d ' '" };
    const res = await runStatusLine(buildStatusCommand(RUNNER, script, encodeOriginal(original)));
    expect(res).toEqual({ code: 0, stdout: `line:${Buffer.byteLength(input)}\n` }); // original saw the full stdin
    expect(usage.view()).toMatchObject({ fiveHour: { usedPercent: 86 }, sevenDay: { usedPercent: 22 } });
  });

  it('puts the context fill on the matching session', async () => {
    store.apply({ payload: { session_id: 'cli-1', hook_event_name: 'SessionStart' }, host: {} });
    await runStatusLine(buildStatusCommand(RUNNER, script, 'none'));
    expect(store.views().find((s) => s.id === 'cli-1')?.context).toMatchObject({ percent: 37, window: 1_000_000, exact: true });
  });

  it('puts cost, lines and the PR on the matching session', async () => {
    store.apply({ payload: { session_id: 'cli-1', hook_event_name: 'SessionStart' }, host: {} });
    await runStatusLine(buildStatusCommand(RUNNER, script, 'none'));
    expect(store.views().find((s) => s.id === 'cli-1')?.stats).toMatchObject({ costUsd: 1.25, linesAdded: 10, linesRemoved: 2, pr: { number: 7 } });
  });

  it('prints nothing (exit 0) when there was no original status line', async () => {
    expect(await runStatusLine(buildStatusCommand(RUNNER, script, 'none'))).toEqual({ code: 0, stdout: '' });
  });

  it('still prints the original when meetUp is not running', async () => {
    const original = { type: 'command', command: 'cat >/dev/null; printf ok' };
    const res = await runStatusLine(buildStatusCommand(RUNNER, script, encodeOriginal(original)), { MEETUP_PORT: '1' });
    expect(res).toEqual({ code: 0, stdout: 'ok' });
  });

  it('rejects malformed usage reports', async () => {
    const res = await fetch(`http://127.0.0.1:${PORT}/usage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-meetup-token': TOKEN },
      body: JSON.stringify({ rate_limits: { five_hour: { used_percentage: 'lots', resets_at: 1 } } }),
    });
    expect(res.status).toBe(400);
  });
});
