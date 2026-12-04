import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// WCAG AA check on the real theme tokens in styles.css: every text colour
// must reach 4.5:1 on every surface it is drawn on, in both themes.

type RGBA = readonly [number, number, number, number];

const css = readFileSync('src/renderer/styles.css', 'utf8');

function tokens(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/--([\w-]+):\s*([^;]+);/g)) out[m[1] as string] = (m[2] as string).trim();
  return out;
}

const darkBlock = css.slice(css.indexOf(':root {'), css.indexOf('@media (prefers-color-scheme: light)'));
const lightStart = css.indexOf('@media (prefers-color-scheme: light)');
const lightBlock = css.slice(lightStart, css.indexOf('\n}\n', lightStart));
const DARK = tokens(darkBlock);
const LIGHT = { ...DARK, ...tokens(lightBlock) };

function parse(color: string): RGBA {
  const hex = /^#([0-9a-f]{6})$/i.exec(color);
  if (hex) {
    const n = parseInt(hex[1] as string, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const rgba = /^rgba\(([\d.]+),\s*([\d.]+),\s*([\d.]+),\s*([\d.]+)\)$/.exec(color);
  if (rgba) return [Number(rgba[1]), Number(rgba[2]), Number(rgba[3]), Number(rgba[4])];
  throw new Error(`unparsed colour ${color}`);
}

/** Paints layers bottom-up (first is opaque). */
function composite(...layers: RGBA[]): RGBA {
  let [r, g, b] = layers[0] as RGBA;
  for (const [lr, lg, lb, a] of layers.slice(1)) {
    r = lr * a + r * (1 - a);
    g = lg * a + g * (1 - a);
    b = lb * a + b * (1 - a);
  }
  return [r, g, b, 1];
}

function luminance([r, g, b]: RGBA): number {
  const ch = (v: number): number => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}

function ratio(fg: RGBA, bg: RGBA): number {
  const [a, b] = [luminance(fg), luminance(bg)].sort((x, y) => y - x) as [number, number];
  return (a + 0.05) / (b + 0.05);
}

describe.each([
  ['dark', DARK],
  ['light', LIGHT],
] as const)('%s theme contrast', (_name, t) => {
  const c = (name: string): RGBA => parse(t[name] as string);
  const desktop: RGBA = _name === 'dark' ? [0, 0, 0, 1] : [255, 255, 255, 1]; // under the 97% panel
  const panel = composite(desktop, c('bg'));
  const surfaces: Record<string, RGBA> = {
    panel,
    card: c('card'),
    'card-hover': c('card-hover'),
    'prompt card': composite(c('card'), c('sunken')),
    'text field': composite(c('card'), c('sunken'), c('wash-1')),
    terminal: c('terminal'),
  };
  const texts = ['text', 'text-soft', 'muted', 'faint', 'accent-text', 'danger'];

  // Glass header/footer: the tint over the worst-case desktop for that theme
  // (white behind dark, black behind light). Only these texts appear there.
  const opposite: RGBA = _name === 'dark' ? [255, 255, 255, 1] : [0, 0, 0, 1];
  const glass = composite(opposite, c('bg-glass'));
  for (const text of ['text', 'text-soft', 'muted']) {
    it(`--${text} on the glass header/footer is at least 4.5:1`, () => {
      expect(ratio(c(text), glass)).toBeGreaterThanOrEqual(4.5);
    });
  }

  for (const text of texts) {
    for (const [surface, bg] of Object.entries(surfaces)) {
      it(`--${text} on ${surface} is at least 4.5:1`, () => {
        expect(ratio(c(text), bg)).toBeGreaterThanOrEqual(4.5);
      });
    }
  }

  it('button text on the lime and red buttons is at least 4.5:1', () => {
    expect(ratio(c('on-accent'), c('lime'))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(c('on-danger'), c('danger'))).toBeGreaterThanOrEqual(4.5);
  });

  it('model-chip text is at least 4.5:1 on a card', () => {
    for (const chip of ['chip-fallback', 'chip-fable', 'chip-opus', 'chip-sonnet', 'chip-haiku']) {
      const tint = c(chip);
      const bg = composite(c('card'), [tint[0], tint[1], tint[2], 0.14]);
      expect(ratio(tint, bg), chip).toBeGreaterThanOrEqual(4.5);
    }
  });
});
