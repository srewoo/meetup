import { app, Menu, nativeImage, Tray, type BrowserWindow } from 'electron';
import { PORT, REPLY_HOLD_SECONDS } from '../shared/config';
import type { HookStatus } from './hooksSetup';

// Menu-bar item: status, show/hide, Connect/Disconnect, start at login, quit.

export interface TrayDeps {
  readonly win: BrowserWindow;
  readonly shortcut: string;
  readonly serverOk: () => boolean;
  readonly hookStatus: () => HookStatus;
  readonly connect: () => void;
  readonly disconnect: () => void;
  readonly toggle: () => void;
  readonly replyBox: () => boolean;
  readonly setReplyBox: (on: boolean) => void;
}

function statusLabel(deps: TrayDeps): string {
  if (!deps.serverOk()) return `Port ${PORT} busy — not listening`;
  switch (deps.hookStatus()) {
    case 'connected':
      return 'Connected to Claude Code';
    case 'outdated':
      return 'Hooks point to an old copy — reconnect';
    case 'error':
      return 'Can’t read ~/.claude/settings.json';
    case 'needs-move':
      return 'Move meetUp to Applications first';
    default:
      return 'Not connected to Claude Code';
  }
}

export function createTray(deps: TrayDeps): Tray {
  const tray = new Tray(nativeImage.createEmpty());
  tray.setTitle('◉ meetUp');
  tray.setToolTip('meetUp — Claude Code agents');

  const menu = (): Menu => {
    const status = deps.hookStatus();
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
      {
        label: `Let me reply to finished agents (${REPLY_HOLD_SECONDS}s)`,
        type: 'checkbox',
        checked: deps.replyBox(),
        click: (item) => deps.setReplyBox(item.checked),
      },
      {
        label: 'Start at login',
        type: 'checkbox',
        enabled: app.isPackaged,
        checked: app.getLoginItemSettings().openAtLogin,
        click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked }),
      },
      { type: 'separator' },
      { label: 'Quit meetUp', role: 'quit' },
    ]);
  };
  tray.on('click', () => tray.popUpContextMenu(menu()));
  tray.on('right-click', () => tray.popUpContextMenu(menu()));
  return tray;
}
