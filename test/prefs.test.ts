import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULTS, loadPrefs, parsePrefs, savePrefs } from '../src/main/prefs';

describe('prefs', () => {
  it('defaults: reply box off, no saved position, theme follows the system', () => {
    const p = loadPrefs(join(mkdtempSync(join(tmpdir(), 'meetup-prefs-')), 'missing.json'));
    expect(p).toEqual(DEFAULTS);
    expect(p.replyBox).toBe(false);
    expect(p.position).toBeNull();
    expect(p.theme).toBe('system');
    expect(p.openAtLogin).toBe(true); // start at login unless the user turns it off
    expect(p.notifyNeedsYou).toBe(true); // fires only when the widget can't be seen
  });

  it('round-trips and ignores junk values', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'meetup-prefs-')), 'prefs.json');
    const custom = { replyBox: true, holdSeconds: 60, theme: 'light', width: 'wide', position: { x: -1200, y: 40 }, openAtLogin: false, notifyNeedsYou: false, translucent: true } as const;
    savePrefs(custom, file);
    expect(loadPrefs(file)).toEqual(custom);
    writeFileSync(file, '{"replyBox":"yes"}');
    expect(loadPrefs(file)).toEqual(DEFAULTS);
  });

  it('rejects values outside the allowed choices', () => {
    expect(parsePrefs({ holdSeconds: 7, theme: 'neon', width: 9000, position: { x: 1.5, y: 2 }, openAtLogin: 'yes', notifyNeedsYou: 1, translucent: 'on' })).toEqual(DEFAULTS);
    expect(parsePrefs({ position: { x: 1e9, y: 0 } }).position).toBeNull();
    expect(parsePrefs(null)).toEqual(DEFAULTS);
  });
});
