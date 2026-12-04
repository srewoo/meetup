import { describe, expect, it } from 'vitest';
import { materialSupported, materialWindowOptions, surfaceFor } from '../src/main/material';

describe('materialSupported', () => {
  it('is always available on macOS', () => {
    expect(materialSupported('darwin', '23.4.0')).toBe(true);
  });

  it('needs Windows 11 22H2 (build 22621) or later', () => {
    expect(materialSupported('win32', '10.0.22621')).toBe(true);
    expect(materialSupported('win32', '10.0.26100')).toBe(true);
    expect(materialSupported('win32', '10.0.22000')).toBe(false); // Windows 11 21H2
    expect(materialSupported('win32', '10.0.19045')).toBe(false); // Windows 10
  });

  it('is off on Linux and on unparseable versions', () => {
    expect(materialSupported('linux', '6.8.0')).toBe(false);
    expect(materialSupported('win32', 'garbage')).toBe(false);
  });
});

describe('materialWindowOptions', () => {
  it('keeps the classic transparent window by default', () => {
    expect(materialWindowOptions(false, 'darwin')).toEqual({ transparent: true, hasShadow: false });
  });

  it('uses vibrancy with native rounded corners and shadow on macOS', () => {
    expect(materialWindowOptions(true, 'darwin')).toMatchObject({ transparent: false, hasShadow: true, roundedCorners: true, vibrancy: 'popover' });
  });

  it('uses acrylic on Windows', () => {
    const o = materialWindowOptions(true, 'win32');
    expect(o).toMatchObject({ transparent: false, backgroundMaterial: 'acrylic' });
    expect(o.vibrancy).toBeUndefined();
  });
});

describe('surfaceFor', () => {
  it('is classic for the transparent window, whatever the OS says', () => {
    expect(surfaceFor(false, false)).toBe('classic');
    expect(surfaceFor(false, true)).toBe('classic');
  });

  it('is glass for a native window, and goes solid when the OS reduces transparency', () => {
    expect(surfaceFor(true, false)).toBe('glass');
    expect(surfaceFor(true, true)).toBe('native-solid');
  });
});
