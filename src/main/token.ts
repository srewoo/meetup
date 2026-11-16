import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { CONFIG_DIR, TOKEN_FILE } from '../shared/config';

// Per-install shared secret between hook.js and the app. Stored owner-only
// (0600) in ~/.meetup/token; created on first launch.

export function ensureToken(): string {
  mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  if (existsSync(TOKEN_FILE)) {
    const existing = readFileSync(TOKEN_FILE, 'utf8').trim();
    if (/^[a-f0-9]{64}$/.test(existing)) {
      chmodSync(TOKEN_FILE, 0o600);
      return existing;
    }
  }
  const token = randomBytes(32).toString('hex');
  writeFileSync(TOKEN_FILE, token, { mode: 0o600 });
  return token;
}
