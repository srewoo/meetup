import { Menu, nativeImage, Tray, type MenuItemConstructorOptions } from 'electron';
import { join } from 'node:path';
import { HOLD_CHOICES, PORT, PORT_ATTEMPTS, REPLY_HOLD_SECONDS } from '../shared/config';
import type { HookStatus } from './hooksSetup';
import { THEME_NAMES, THEMES } from '../shared/theme';
import type { Prefs, Theme, WidthChoice } from './prefs';

// Menu-bar item (macOS) / notification-area icon (Windows): status, show/hide,
// Connect/Disconnect, preferences, start at login, quit.

export interface TrayDeps {
  readonly shortcut: string;
  readonly serverOk: () => boolean;
  readonly hookStatus: () => HookStatus;
  readonly connect: () => void;
  readonly disconnect: () => void;
  readonly toggle: () => void;
  readonly prefs: () => Prefs;
  readonly setPrefs: (patch: Partial<Prefs>) => void;
  readonly resetPosition: () => void;
  /** Packaged and (on macOS) running from /Applications. */
  readonly canStartAtLogin: boolean;
  /** The OS offers a native frosted material (macOS, Windows 11 22H2+). */
  readonly materialSupported: boolean;
}

const IS_MAC = process.platform === 'darwin';
const SETTINGS_PATH = IS_MAC ? '~/.claude/settings.json' : '%USERPROFILE%\\.claude\\settings.json';

function statusLabel(deps: TrayDeps): string {
  if (!deps.serverOk()) return `Ports ${PORT}–${PORT + PORT_ATTEMPTS - 1} all busy — not listening`;
  switch (deps.hookStatus()) {
    case 'connected':
      return 'Connected to Claude Code';
    case 'outdated':
      return 'Hooks need updating — reconnect';
    case 'error':
      return `Can’t read ${SETTINGS_PATH}`;
    case 'needs-move':
      return 'Move meetUp to Applications first';
    case 'needs-git-bash':
      return 'Git for Windows not found';
    default:
      return 'Not connected to Claude Code';
  }
}

function radio<T>(label: string, value: T, current: T, set: (v: T) => void): MenuItemConstructorOptions {
  return { label, type: 'radio', checked: value === current, click: () => set(value) };
}

function prefsItems(deps: TrayDeps): MenuItemConstructorOptions[] {
  const p = deps.prefs();
  const themes = THEMES.map((t): readonly [Theme, string] => [t, THEME_NAMES[t]]);
  const widths: readonly [WidthChoice, string][] = [
    ['compact', 'Compact'],
    ['comfortable', 'Comfortable'],
    ['wide', 'Wide'],
  ];
  return [
    {
      label: 'Wait in widget before VS Code asks',
      submenu: HOLD_CHOICES.map((s) => radio(`${s} seconds`, s, p.holdSeconds, (v) => deps.setPrefs({ holdSeconds: v }))),
    },
    {
      label: `Keep finished agents open for a reply (${REPLY_HOLD_SECONDS}s)`,
      type: 'checkbox',
      checked: p.replyBox,
      click: (item) => deps.setPrefs({ replyBox: item.checked }),
    },
    {
      label: 'Notify when an agent needs me (widget hidden or I’m away)',
      type: 'checkbox',
      checked: p.notifyNeedsYou,
      click: (item) => deps.setPrefs({ notifyNeedsYou: item.checked }),
    },
    { label: 'Appearance', submenu: themes.map(([v, l]) => radio(l, v, p.theme, (t) => deps.setPrefs({ theme: t }))) },
    {
      label: deps.materialSupported ? 'Translucent panel (applies on next launch)' : 'Translucent panel (needs macOS or Windows 11)',
      type: 'checkbox',
      checked: p.translucent,
      enabled: deps.materialSupported,
      click: (item) => deps.setPrefs({ translucent: item.checked }),
    },
    { label: 'Width', submenu: widths.map(([v, l]) => radio(l, v, p.width, (w) => deps.setPrefs({ width: w }))) },
    { label: 'Move widget back to the corner', click: deps.resetPosition },
  ];
}

function trayImage(): Electron.NativeImage {
  if (IS_MAC) return nativeImage.createEmpty(); // the macOS item is text-only (setTitle)
  const icon = nativeImage.createFromPath(join(__dirname, '../assets/tray.png'));
  return icon.isEmpty() ? icon : icon.resize({ width: 16, height: 16, quality: 'best' });
}

export function createTray(deps: TrayDeps): Tray {
  const tray = new Tray(trayImage());
  if (IS_MAC) tray.setTitle('◉ meetUp');
  tray.setToolTip('meetUp — Claude Code agents');

  const menu = (): Menu => {
    const status = deps.hookStatus();
    // buildFromTemplate is Electron's own factory for Menu; the rule can't see that.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
    return Menu.buildFromTemplate([
      { label: statusLabel(deps), enabled: false },
      { type: 'separator' },
      { label: `Show / hide widget  (${deps.shortcut})`, click: deps.toggle },
      status === 'connected'
        ? { label: 'Disconnect from Claude Code', click: deps.disconnect }
        : {
            label: status === 'outdated' ? 'Reconnect to Claude Code' : 'Connect to Claude Code',
            enabled: status !== 'needs-move',
            click: deps.connect,
          },
      { type: 'separator' },
      ...prefsItems(deps),
      { type: 'separator' },
      {
        label: 'Start at login',
        type: 'checkbox',
        enabled: deps.canStartAtLogin,
        checked: deps.canStartAtLogin && deps.prefs().openAtLogin,
        click: (item) => deps.setPrefs({ openAtLogin: item.checked }),
      },
      { type: 'separator' },
      { label: 'Quit meetUp', role: 'quit' },
    ]);
  };
  // macOS: either click opens the menu. Windows convention: left click
  // toggles the widget, right click opens the menu.
  tray.on('click', () => (IS_MAC ? tray.popUpContextMenu(menu()) : deps.toggle()));
  tray.on('right-click', () => tray.popUpContextMenu(menu()));
  return tray;
}
