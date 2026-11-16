// Platform-specific wording for the widget. The app's platform comes from the
// preload bridge (process.platform), so this works in the sandboxed renderer.

const IS_MAC = (window as unknown as { meetup?: { platform?: string } }).meetup?.platform === 'darwin';

export const words = {
  shortcut: IS_MAC ? '⌃⌥M' : 'Ctrl+Alt+M',
  trayItem: IS_MAC ? 'the ◉ menu-bar item' : 'the meetUp tray icon',
  settingsFile: IS_MAC ? '~/.claude/settings.json' : '%USERPROFILE%\\.claude\\settings.json',
} as const;
