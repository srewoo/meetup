import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadPrefs, savePrefs } from '../src/main/prefs';

describe('prefs', () => {
  it('defaults the reply box to off when there is no file', () => {
    expect(loadPrefs(join(mkdtempSync(join(tmpdir(), 'meetup-prefs-')), 'missing.json'))).toEqual({ replyBox: false });
  });

  it('round-trips and ignores junk values', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'meetup-prefs-')), 'prefs.json');
    savePrefs({ replyBox: true }, file);
    expect(loadPrefs(file)).toEqual({ replyBox: true });
    writeFileSync(file, '{"replyBox":"yes"}');
    expect(loadPrefs(file)).toEqual({ replyBox: false });
  });
});
