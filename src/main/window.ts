import { BrowserWindow, screen } from 'electron';
import { join } from 'node:path';

// Frameless, transparent, always-on-top panel pinned to the top-right corner
// of the primary display, visible on every Space (incl. full-screen apps).

export const WIDTH = 344;
const MARGIN = 14;
const MIN_HEIGHT = 56;
const MAX_HEIGHT = 900;

export function createWidgetWindow(): BrowserWindow {
  const { workArea } = screen.getPrimaryDisplay();
  const win = new BrowserWindow({
    width: WIDTH,
    height: 120,
    x: workArea.x + workArea.width - WIDTH - MARGIN,
    y: workArea.y + MARGIN,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });

  win.setAlwaysOnTop(true, 'floating');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  // The widget never navigates or opens windows.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  void win.loadFile(join(__dirname, '../renderer/index.html'));
  win.once('ready-to-show', () => win.showInactive());
  return win;
}

/**
 * Resizes the window to fit the content, keeping the top-right anchor. Never
 * taller than the space left below the widget on its screen (the renderer
 * scrolls the rest), and never taller than MAX_HEIGHT.
 */
export function fitHeight(win: BrowserWindow, contentHeight: number): void {
  const b = win.getBounds();
  const { workArea } = screen.getDisplayMatching(b);
  const room = workArea.y + workArea.height - b.y - MARGIN;
  const max = Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, room));
  const height = Math.round(Math.min(max, Math.max(MIN_HEIGHT, contentHeight)));
  if (b.height !== height) win.setBounds({ x: b.x, y: b.y, width: WIDTH, height });
}
