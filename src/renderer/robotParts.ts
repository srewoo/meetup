import type { SessionPhase } from '../shared/types';
import { svg } from './dom';

// Building blocks of the robot avatar, drawn on a 48×48 grid. Each part carries
// a class that styles.css animates per phase (see "Robot" section there).

export const INK = '#16161b';
const FACE = '#f8f8f3';

/** Darken a #rrggbb colour by `amount` (0–1) for ears, arms and outlines. */
export function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (shift: number): number => Math.round(((n >> shift) & 255) * (1 - amount));
  return `rgb(${c(16)}, ${c(8)}, ${c(0)})`;
}

export function antenna(variant: number, color: string): SVGElement {
  const bulb = (cx: number, cy: number, r: number): SVGElement => svg('circle', { class: 'bulb', cx, cy, r, fill: color });
  const stroke = { stroke: shade(color, 0.25), 'stroke-width': 1.8, 'stroke-linecap': 'round', fill: 'none' };
  if (variant === 1) {
    return svg('g', { class: 'antenna' }, [
      svg('path', { d: 'M19 11L16.5 5.5M29 11l2.5-5.5', ...stroke }),
      bulb(16.2, 4.8, 2),
      bulb(31.8, 4.8, 2),
    ]);
  }
  if (variant === 2) {
    return svg('g', { class: 'antenna' }, [svg('path', { d: 'M24 11l-2-3.2 3.2-1.4L23.6 3', ...stroke }), bulb(23.5, 2.8, 2.2)]);
  }
  return svg('g', { class: 'antenna' }, [svg('path', { d: 'M24 11V5.5', ...stroke }), bulb(24, 4.2, 2.6)]);
}

export function head(color: string): SVGElement[] {
  return [
    svg('rect', { x: 4.5, y: 18, width: 4.5, height: 10, rx: 2.2, fill: shade(color, 0.22) }),
    svg('rect', { x: 39, y: 18, width: 4.5, height: 10, rx: 2.2, fill: shade(color, 0.22) }),
    svg('rect', { x: 8, y: 10, width: 32, height: 26, rx: 9.5, fill: color }),
    svg('rect', { x: 12, y: 12.2, width: 11, height: 2.6, rx: 1.3, fill: '#fff', opacity: 0.28 }),
    svg('rect', { x: 12, y: 15, width: 24, height: 16, rx: 6.5, fill: FACE }),
  ];
}

function openEye(cx: number): SVGElement {
  return svg('g', { class: 'eye' }, [
    svg('ellipse', { cx, cy: 22.3, rx: 2.7, ry: 3.2, fill: INK }),
    svg('circle', { cx: cx + 0.9, cy: 21.1, r: 0.95, fill: '#fff' }),
  ]);
}

const arc = (d: string): SVGElement =>
  svg('path', { d, stroke: INK, 'stroke-width': 1.7, fill: 'none', 'stroke-linecap': 'round' });

export function face(phase: SessionPhase): SVGElement[] {
  const cheeks = [
    svg('circle', { class: 'cheek', cx: 15.6, cy: 26.6, r: 1.7, fill: '#ff8fa3', opacity: 0.6 }),
    svg('circle', { class: 'cheek', cx: 32.4, cy: 26.6, r: 1.7, fill: '#ff8fa3', opacity: 0.6 }),
  ];
  if (phase === 'done') return [arc('M17 23q2-2.4 4 0'), arc('M27 23q2-2.4 4 0'), arc('M21 26.6q3 2.6 6 0'), ...cheeks];
  if (phase === 'ended') return [arc('M17 22.6h4'), arc('M27 22.6h4'), arc('M22.5 27.6h3')];
  const mouth =
    phase === 'needs-you'
      ? svg('ellipse', { class: 'mouth', cx: 24, cy: 27.9, rx: 1.4, ry: 1.2, fill: INK })
      : phase === 'working'
        ? arc('M22.4 27.8h3.2')
        : arc('M22 27.3q2 1.5 4 0');
  return [svg('g', { class: 'pupils' }, [openEye(19), openEye(29)]), mouth, ...cheeks];
}

/** Arms + hands. Working: typing on the laptop. Needs-you: one arm waving. */
export function arms(phase: SessionPhase, color: string): SVGElement[] {
  const dark = shade(color, 0.22);
  const hand = (cls: string, cx: number, cy: number): SVGElement => svg('circle', { class: `hand ${cls}`, cx, cy, r: 2.4, fill: dark });
  if (phase === 'working') return [hand('l', 16.5, 38.6), hand('r', 31.5, 38.6)];
  if (phase === 'needs-you') {
    return [
      hand('l', 6.5, 33),
      svg('g', { class: 'wave' }, [
        svg('path', { d: 'M40 28q4-2 5-7', stroke: dark, 'stroke-width': 2.2, fill: 'none', 'stroke-linecap': 'round' }),
        svg('circle', { cx: 45, cy: 20, r: 2.4, fill: dark }),
      ]),
    ];
  }
  return [hand('l', 6.5, 33), hand('r', 41.5, 33)];
}

export function laptop(): SVGElement {
  return svg('g', { class: 'laptop' }, [
    svg('rect', { x: 13, y: 34.5, width: 22, height: 6.5, rx: 1.6, fill: '#2b2b33' }),
    svg('rect', { class: 'glow', x: 19, y: 37, width: 10, height: 1.4, rx: 0.7, fill: '#d4f53c' }),
    svg('rect', { x: 11, y: 40.6, width: 26, height: 2, rx: 1, fill: '#3a3a44' }),
  ]);
}

/** Speech bubble ("!" / "?"), sparkle (done) or z (asleep). */
export function badge(phase: SessionPhase, mark: '!' | '?' | null): SVGElement | null {
  if (phase === 'needs-you' && mark) {
    const text = svg('text', { x: 41, y: 9.6, 'text-anchor': 'middle', 'font-size': 8, 'font-weight': 800, fill: INK, 'font-family': '-apple-system, sans-serif' });
    text.textContent = mark;
    return svg('g', { class: 'bubble' }, [svg('circle', { cx: 41, cy: 7, r: 5.6, fill: '#d4f53c' }), text]);
  }
  if (phase === 'done') {
    return svg('path', { class: 'sparkle', d: 'M41 3l1.2 3.3L45.5 7.5l-3.3 1.2L41 12l-1.2-3.3L36.5 7.5l3.3-1.2z', fill: '#ffd84d' });
  }
  if (phase === 'ended') {
    const z = svg('text', { class: 'zzz', x: 39, y: 10, 'font-size': 7, 'font-weight': 800, fill: '#8e8e93', 'font-family': '-apple-system, sans-serif' });
    z.textContent = 'z';
    return z;
  }
  return null;
}
