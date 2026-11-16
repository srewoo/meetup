import { describe, expect, it } from 'vitest';
import { defaultPosition, keepRightEdge, MARGIN, restorePosition } from '../src/main/placement';

const primary = { x: 0, y: 25, width: 1440, height: 875 };
const left = { x: -1920, y: 0, width: 1920, height: 1080 };

describe('window placement', () => {
  it('defaults to the top-right corner of the primary screen', () => {
    expect(defaultPosition(primary, 344)).toEqual({ x: 1440 - 344 - MARGIN, y: 25 + MARGIN });
  });

  it('restores a saved spot on any connected screen, including a left monitor', () => {
    expect(restorePosition({ x: -800, y: 100 }, 344, [primary, left], primary)).toEqual({ x: -800, y: 100 });
  });

  it('falls back to the corner when the saved screen is gone', () => {
    expect(restorePosition({ x: -800, y: 100 }, 344, [primary], primary)).toEqual(defaultPosition(primary, 344));
    expect(restorePosition(null, 344, [primary], primary)).toEqual(defaultPosition(primary, 344));
  });

  it('rejects a spot where the header would be off-screen', () => {
    expect(restorePosition({ x: 100, y: 5 }, 344, [primary], primary)).toEqual(defaultPosition(primary, 344)); // above the menu bar
    expect(restorePosition({ x: 1420, y: 100 }, 344, [primary], primary)).toEqual(defaultPosition(primary, 344)); // hanging off the right
  });

  it('keeps the right edge fixed when the width changes', () => {
    expect(keepRightEdge(1000, 344, 480)).toBe(864);
  });
});
