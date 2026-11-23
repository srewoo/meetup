import { describe, expect, it } from 'vitest';
import { nextTheme, themeButtonLabel, THEMES } from '../src/shared/theme';

describe('header theme button', () => {
  it('cycles System → Light → Dark → System', () => {
    expect(nextTheme('system')).toBe('light');
    expect(nextTheme('light')).toBe('dark');
    expect(nextTheme('dark')).toBe('system');
    expect(THEMES.map(nextTheme).sort()).toEqual([...THEMES].sort());
  });

  it('says what the theme is now and what a click does', () => {
    expect(themeButtonLabel('system')).toBe('Theme: Match system. Switch to Light');
    expect(themeButtonLabel('dark')).toBe('Theme: Dark. Switch to Match system');
  });
});
