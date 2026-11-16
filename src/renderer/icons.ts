import { svg } from './dom';

// Stroke icons drawn inline (no external assets, CSP-friendly).

const base = { viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };

const path = (d: string): SVGElement => svg('path', { d });

export const icons = {
  close: () => svg('svg', base, [path('M4 4l8 8M12 4l-8 8')]),
  chevronUp: () => svg('svg', base, [path('M4 10l4-4 4 4')]),
  chevronDown: () => svg('svg', base, [path('M4 6l4 4 4-4')]),
  back: () => svg('svg', base, [path('M10 3.5L5.5 8l4.5 4.5')]),
  jump: () => svg('svg', base, [path('M9 3h4v4'), path('M13 3L7.5 8.5'), path('M11 9.5V12a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1h2.5')]),
  soundOn: () => svg('svg', base, [path('M3 6.2h2l3-2.4v8.4l-3-2.4H3z'), path('M10.5 6a3 3 0 010 4'), path('M12.3 4.4a5.3 5.3 0 010 7.2')]),
  soundOff: () => svg('svg', base, [path('M3 6.2h2l3-2.4v8.4l-3-2.4H3z'), path('M10.5 6.2l3.3 3.6M13.8 6.2l-3.3 3.6')]),
  check: () => svg('svg', { ...base, stroke: 'currentColor' }, [svg('circle', { cx: 8, cy: 8, r: 6.2, opacity: 0.45 }), path('M5.4 8.2l1.8 1.8 3.4-3.6')]),
  circle: () => svg('svg', base, [svg('circle', { cx: 8, cy: 8, r: 6.2, opacity: 0.4 })]),
  cross: () => svg('svg', base, [svg('circle', { cx: 8, cy: 8, r: 6.2, opacity: 0.45 }), path('M6 6l4 4M10 6l-4 4')]),
};
