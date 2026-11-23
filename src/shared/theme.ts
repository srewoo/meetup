// Widget appearance. Shared by the tray's Appearance menu and the header
// button, which both write the same saved preference (prefs.json).

export const THEMES = ['system', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

/** Header button order: System → Light → Dark → System. */
export function nextTheme(t: Theme): Theme {
  return THEMES[(THEMES.indexOf(t) + 1) % THEMES.length] as Theme;
}

export const THEME_NAMES: Readonly<Record<Theme, string>> = { system: 'Match system', light: 'Light', dark: 'Dark' };

/** Button label: what it is now, and what a click does. */
export function themeButtonLabel(t: Theme): string {
  return `Theme: ${THEME_NAMES[t]}. Switch to ${THEME_NAMES[nextTheme(t)]}`;
}
