import { svg } from './dom';

// Mini ring gauge shared by the usage footer and each agent's context meter.

const R = 6;
const CIRCUMFERENCE = 2 * Math.PI * R;

export type Level = 'ok' | 'warn' | 'crit';

export function levelOf(percent: number, warnAt = 75, critAt = 90): Level {
  if (percent >= critAt) return 'crit';
  return percent >= warnAt ? 'warn' : 'ok';
}

/** 14px ring; colour comes from the parent's .ok / .warn / .crit class. */
export function ring(percent: number): SVGElement {
  const filled = Math.min(Math.max(percent, 0), 100) / 100;
  return svg('svg', { class: 'ring', viewBox: '0 0 16 16', 'aria-hidden': 'true' }, [
    svg('circle', { class: 'track', cx: 8, cy: 8, r: R }),
    svg('circle', {
      class: 'arc',
      cx: 8,
      cy: 8,
      r: R,
      'stroke-dasharray': CIRCUMFERENCE.toFixed(2),
      'stroke-dashoffset': (CIRCUMFERENCE * (1 - filled)).toFixed(2),
      transform: 'rotate(-90 8 8)',
    }),
  ]);
}
