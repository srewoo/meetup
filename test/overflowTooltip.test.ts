import { describe, expect, it } from 'vitest';
import { isTruncated } from '../src/renderer/overflowTooltip';

const box = (sw: number, cw: number, sh = 10, ch = 10) => ({ scrollWidth: sw, clientWidth: cw, scrollHeight: sh, clientHeight: ch });

describe('isTruncated', () => {
  it('is false when text fits', () => expect(isTruncated(box(100, 100))).toBe(false));
  it('ignores 1px subpixel rounding', () => expect(isTruncated(box(101, 100))).toBe(false));
  it('detects horizontal ellipsis', () => expect(isTruncated(box(240, 100))).toBe(true));
  it('detects a line-clamped title', () => expect(isTruncated(box(100, 100, 60, 36))).toBe(true));
});
