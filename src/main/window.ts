import { BrowserWindow, screen } from 'electron';
import { join } from 'node:path';
import { materialWindowOptions } from './material';
import { keepRightEdge, MARGIN, restorePosition } from './placement';
import type { WindowPos } from './prefs';

// Frameless, transparent, always-on-top panel. Opens where the user last left
// it (if that screen is still connected), else the primary display's top-right
// corner. Visible on every Space / virtual desktop, incl. full-screen apps.

const MIN_HEIGHT = 56;
const MAX_HEIGHT = 900;
const SAVE_DELAY_MS = 400;

export interface WidgetOptions {
  readonly width: number;
  /** Native OS material (frosted) window instead of the transparent one. */
  readonly native: boolean;
  readonly position: WindowPos | null;
  /** Called (debounced) after the user drags the widget somewhere new. */
  readonly onMoved: (pos: WindowPos) => void;
}

export function createWidgetWindow(opts: WidgetOptions): BrowserWindow {
  const areas = screen.getAllDisplays().map((d) => d.workArea);
  const { x, y } = restorePosition(opts.position, opts.width, areas, screen.getPrimaryDisplay().workArea);
  const win = new BrowserWindow({
    width: opts.width,
    height: 120,
    x,
    y,
    frame: false,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    show: false,
    backgroundColor: '#00000000',
    ...materialWindowOptions(opts.native),
    webPreferences: {
      preload: join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });

  win.setAlwaysOnTop(true, 'floating');
  if (process.platform === 'darwin') win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  // The widget never navigates or opens windows.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  let saveTimer: NodeJS.Timeout | null = null;
  win.on('moved', () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (win.isDestroyed()) return;
      const b = win.getBounds();
      opts.onMoved({ x: b.x, y: b.y });
    }, SAVE_DELAY_MS);
  });

  void win.loadFile(join(__dirname, '../renderer/index.html'));
  win.once('ready-to-show', () => win.showInactive());
  return win;
}

/** Changes the width, keeping the right edge anchored (the widget hugs the right). */
export function setWidth(win: BrowserWindow, width: number): void {
  const b = win.getBounds();
  if (b.width !== width) win.setBounds({ x: keepRightEdge(b.x, b.width, width), y: b.y, width, height: b.height });
}

/** Back to the primary display's top-right corner. */
export function resetPosition(win: BrowserWindow): void {
  const { workArea } = screen.getPrimaryDisplay();
  const b = win.getBounds();
  win.setBounds({ x: workArea.x + workArea.width - b.width - MARGIN, y: workArea.y + MARGIN, width: b.width, height: b.height });
}

/**
 * Resizes the window to fit the content, keeping the top edge. Never taller
 * than the space left below the widget on its screen (the renderer scrolls
 * the rest), and never taller than MAX_HEIGHT.
 */
export function fitHeight(win: BrowserWindow, contentHeight: number): void {
  const b = win.getBounds();
  const { workArea } = screen.getDisplayMatching(b);
  const room = workArea.y + workArea.height - b.y - MARGIN;
  const max = Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, room));
  const height = Math.round(Math.min(max, Math.max(MIN_HEIGHT, contentHeight)));
  if (b.height !== height) win.setBounds({ x: b.x, y: b.y, width: b.width, height });
}
