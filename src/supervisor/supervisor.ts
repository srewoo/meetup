import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { CONFIG_DIR } from '../shared/config';
import { createFileSink } from '../main/logFile';
import { decide } from './policy';

// Windows start-at-login supervisor. The startup entry runs
// `meetUp.exe --supervise`, which re-launches meetUp.exe in Node mode
// (ELECTRON_RUN_AS_NODE=1) with this script: a ~20 MB process, no Chromium.
// It starts the widget and restarts it if it crashes; Quit (exit 0) ends both.
// macOS gets the same behaviour from launchd (see main/loginItem.ts).

const log = createFileSink(join(CONFIG_DIR, 'logs'));
const write = (level: 'warn' | 'error', msg: string, extra: Record<string, unknown> = {}): void =>
  log(JSON.stringify({ ts: new Date().toISOString(), level, app: 'meetup-supervisor', msg, ...extra }));

const crashes: number[] = [];

function start(): void {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE; // the child is the real (Electron) app
  // detached: a non-detached Windows child sits in a job object that is killed
  // with its parent, and the widget must outlive a supervisor that dies.
  const child = spawn(process.execPath, ['--supervised'], { env, detached: true, stdio: 'ignore' });
  child.on('error', (err) => {
    write('error', 'could not start meetUp', { error: err.message });
    process.exit(1);
  });
  child.on('exit', (code) => {
    const now = Date.now();
    const next = decide(code, crashes, now);
    if (next.kind === 'stop') process.exit(0);
    crashes.push(now);
    if (next.kind === 'give-up') {
      write('error', 'meetUp keeps crashing; not restarting it again', { code, crashes: crashes.length });
      process.exit(1);
    }
    write('warn', 'meetUp exited unexpectedly; restarting', { code });
    setTimeout(start, next.delayMs);
  });
}

start();
