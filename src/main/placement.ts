import type { WindowPos } from './prefs';

// Pure window-placement math, kept free of Electron so it can be unit-tested.

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export const MARGIN = 14;
/** How much of the widget's header must stay on a screen to be grabbable. */
const VISIBLE_SLACK = 60;

/** Default spot: top-right corner of the given work area. */
export function defaultPosition(workArea: Rect, width: number): WindowPos {
  return { x: workArea.x + workArea.width - width - MARGIN, y: workArea.y + MARGIN };
}

/**
 * The saved position if its header strip is still on one of the connected
 * screens (a monitor may have been unplugged since), otherwise the default.
 */
export function restorePosition(saved: WindowPos | null, width: number, workAreas: readonly Rect[], primary: Rect): WindowPos {
  if (saved) {
    const onScreen = workAreas.some(
      (a) =>
        saved.x + width - VISIBLE_SLACK >= a.x &&
        saved.x + VISIBLE_SLACK <= a.x + a.width &&
        saved.y >= a.y &&
        saved.y + VISIBLE_SLACK / 2 <= a.y + a.height,
    );
    if (onScreen) return saved;
  }
  return defaultPosition(primary, width);
}

/** New x when the width changes, keeping the right edge where it was. */
export function keepRightEdge(x: number, oldWidth: number, newWidth: number): number {
  return x + oldWidth - newWidth;
}
