import type { BrowserWindowConstructorOptions } from 'electron';
import { release } from 'node:os';
import type { Surface } from '../shared/types';

// Native translucent ("frosted") window material. CSS backdrop-filter cannot
// blur the desktop behind a transparent Electron window, so real frosting needs
// the OS material: macOS vibrancy, Windows 11 22H2+ acrylic. The material fills
// the whole window rectangle, so a glass window is created opaque-framed with
// OS-rounded corners instead of the classic transparent window + CSS panel.
// That choice is made at window creation, hence "applies on next launch".

/** First Windows 11 build with system backdrops (22H2). */
const WIN_BACKDROP_BUILD = 22621;

export function materialSupported(platform: NodeJS.Platform = process.platform, osRelease: string = release()): boolean {
  if (platform === 'darwin') return true;
  if (platform !== 'win32') return false;
  const build = Number(osRelease.split('.')[2]);
  return Number.isInteger(build) && build >= WIN_BACKDROP_BUILD;
}

/** Window options for a native-material window; {} keeps the classic transparent window. */
export function materialWindowOptions(native: boolean, platform: NodeJS.Platform = process.platform): BrowserWindowConstructorOptions {
  if (!native) return { transparent: true, hasShadow: false };
  const common: BrowserWindowConstructorOptions = { transparent: false, hasShadow: true, roundedCorners: true };
  return platform === 'darwin' ? { ...common, vibrancy: 'popover', visualEffectState: 'active' } : { ...common, backgroundMaterial: 'acrylic' };
}

/**
 * What the renderer paints. A native window stays native for its lifetime, but
 * goes solid whenever the OS asks to reduce transparency (it can change live).
 */
export function surfaceFor(nativeWindow: boolean, reduceTransparency: boolean): Surface {
  if (!nativeWindow) return 'classic';
  return reduceTransparency ? 'native-solid' : 'glass';
}
