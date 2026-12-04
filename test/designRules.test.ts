import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pulseClass } from '../src/shared/indicators';

// Guards for the design system rules the stylesheets rely on, so later edits
// can't quietly undo them.

const sheets = ['src/renderer/styles.css', 'src/renderer/facts.css', 'src/renderer/robot.css'].map((f) => ({ f, css: readFileSync(f, 'utf8') }));

/** Each rule as "selector { body }", ignoring the :root token blocks. */
function rules(css: string): { selector: string; body: string }[] {
  const out: { selector: string; body: string }[] = [];
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = (m[1] as string).trim();
    if (selector === ':root') continue;
    out.push({ selector, body: m[2] as string });
  }
  return out;
}

describe('lime is reserved for "needs you" and the primary action', () => {
  // Selectors allowed to paint with the accent. Anything else must stay neutral.
  // .setup is the "connect hooks" card: it needs the user before anything works.
  const ALLOWED = [/needs/, /^\.setup$/, /\.btn\.primary/, /\.btn\.option\.selected/, /\.status\.hl/, /focus/];
  for (const { f, css } of sheets) {
    for (const { selector, body } of rules(css)) {
      if (!/var\(--(lime|accent-text|accent-line)\)/.test(body)) continue;
      it(`${f}: ${selector} may use the accent`, () => {
        expect(ALLOWED.some((re) => re.test(selector))).toBe(true);
      });
    }
  }
});

describe('header dot state classes', () => {
  it('are not used by any other rule (a bare "quiet" once picked up the .quiet badge style)', () => {
    for (const pulse of ['needs', 'live', 'quiet', 'idle'] as const) {
      const cls = pulseClass(pulse);
      for (const { f, css } of sheets) {
        for (const { selector } of rules(css)) {
          if (selector.includes(`.${cls}`)) expect(selector, f).toMatch(new RegExp(`^\\.header \\.dot\\.${cls}$`));
        }
      }
    }
  });
});

describe('type scale', () => {
  it('uses only the three --fs tokens for font sizes', () => {
    for (const { f, css } of sheets) {
      const raw = [...css.matchAll(/font-size:\s*([^;]+);/g)].map((m) => (m[1] as string).trim()).filter((v) => !/^var\(--fs-[123]\)$/.test(v));
      expect(raw, f).toEqual([]);
    }
  });
});
