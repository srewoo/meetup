import { svg } from './dom';

// Stroke icons drawn inline (no external assets, CSP-friendly).

const base = { viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };

const path = (d: string): SVGElement => svg('path', { d });

export const icons = {
  /** "Cross off" a session: file it away. Deliberately not ✕, which reads as close/quit. */
  archive: () => svg('svg', base, [path('M2.5 3.5h11v3h-11z'), path('M3.5 6.5V12a1 1 0 001 1h7a1 1 0 001-1V6.5'), path('M6.5 9h3')]),
  more: () => svg('svg', base, [svg('circle', { cx: 3.5, cy: 8, r: 0.9, fill: 'currentColor' }), svg('circle', { cx: 8, cy: 8, r: 0.9, fill: 'currentColor' }), svg('circle', { cx: 12.5, cy: 8, r: 0.9, fill: 'currentColor' })]),
  power: () => svg('svg', base, [path('M8 2.5v5'), path('M4.8 4.6a4.6 4.6 0 106.4 0')]),
  /** Clock: History. */
  history: () => svg('svg', base, [svg('circle', { cx: 8, cy: 8, r: 5.8 }), path('M8 4.8V8l2.2 1.6')]),
  chevronUp: () => svg('svg', base, [path('M4 10l4-4 4 4')]),
  chevronDown: () => svg('svg', base, [path('M4 6l4 4 4-4')]),
  back: () => svg('svg', base, [path('M10 3.5L5.5 8l4.5 4.5')]),
  jump: () => svg('svg', base, [path('M9 3h4v4'), path('M13 3L7.5 8.5'), path('M11 9.5V12a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1h2.5')]),
  soundOn: () => svg('svg', base, [path('M3 6.2h2l3-2.4v8.4l-3-2.4H3z'), path('M10.5 6a3 3 0 010 4'), path('M12.3 4.4a5.3 5.3 0 010 7.2')]),
  soundOff: () => svg('svg', base, [path('M3 6.2h2l3-2.4v8.4l-3-2.4H3z'), path('M10.5 6.2l3.3 3.6M13.8 6.2l-3.3 3.6')]),
  sun: () => svg('svg', base, [svg('circle', { cx: 8, cy: 8, r: 2.6 }), path('M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M3.6 12.4l1.1-1.1M11.3 4.7l1.1-1.1')]),
  moon: () => svg('svg', base, [path('M13 9.6A5.4 5.4 0 016.4 3a5.4 5.4 0 106.6 6.6z')]),
  /** Half-filled disc: "follows the system". */
  themeAuto: () => svg('svg', base, [svg('circle', { cx: 8, cy: 8, r: 5.6 }), svg('path', { d: 'M8 2.4a5.6 5.6 0 010 11.2z', fill: 'currentColor', stroke: 'none' })]),
  check: () => svg('svg', { ...base, stroke: 'currentColor' }, [svg('circle', { cx: 8, cy: 8, r: 6.2, opacity: 0.45 }), path('M5.4 8.2l1.8 1.8 3.4-3.6')]),
  circle: () => svg('svg', base, [svg('circle', { cx: 8, cy: 8, r: 6.2, opacity: 0.4 })]),
  bell: () => svg('svg', base, [path('M4.2 11V7.4a3.8 3.8 0 017.6 0V11l1 1.2H3.2z'), path('M6.6 13.6a1.5 1.5 0 002.8 0')]),
  bellOn: () => svg('svg', base, [svg('path', { d: 'M4.2 11V7.4a3.8 3.8 0 017.6 0V11l1 1.2H3.2z', fill: 'currentColor' }), path('M6.6 13.6a1.5 1.5 0 002.8 0')]),
  cross: () => svg('svg', base, [svg('circle', { cx: 8, cy: 8, r: 6.2, opacity: 0.45 }), path('M6 6l4 4M10 6l-4 4')]),
};
