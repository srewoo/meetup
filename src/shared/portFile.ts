import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { PORT, PORT_ATTEMPTS, PORT_FILE } from './config';

// The app records the port it actually bound so hook.js can find it when the
// default port was taken. Only ports inside meetUp's own range are accepted,
// so a stale or edited file can never point the token at an unrelated port.

export function portCandidates(first = PORT, attempts = PORT_ATTEMPTS): number[] {
  return Array.from({ length: attempts }, (_, i) => first + i);
}

export function readPort(file = PORT_FILE, first = PORT, attempts = PORT_ATTEMPTS): number {
  try {
    const n = Number(readFileSync(file, 'utf8').trim());
    return Number.isInteger(n) && n >= first && n < first + attempts ? n : first;
  } catch {
    return first; // no file → app not running yet, or an older app version
  }
}

export function writePort(port: number, file = PORT_FILE): void {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, String(port), { mode: 0o600 });
}

export function clearPort(file = PORT_FILE): void {
  rmSync(file, { force: true });
}
