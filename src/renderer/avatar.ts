import type { SessionPhase, SessionView } from '../shared/types';
import { svg } from './dom';
import { antenna, arms, badge, face, head, laptop } from './robotParts';

// Each agent's "little buddy". The phase class on the root <svg> drives the
// CSS animations (typing, hopping + waving, swaying, sleeping).
// --o staggers each robot so a row of them never moves in lockstep.

export const PALETTE: readonly string[] = [
  '#4f7df7', // blue
  '#f25fa8', // pink
  '#f5a142', // orange
  '#8b5cf6', // purple
  '#2cc7b0', // teal
  '#f0524f', // red
  '#f2c94c', // yellow
  '#38bdf8', // sky
];

export interface AvatarOptions {
  readonly big?: boolean;
  /** 18px helper (subagent) robot. */
  readonly mini?: boolean;
  readonly mark?: '!' | '?' | null;
}

export function avatar(colorIndex: number, phase: SessionPhase, opts: AvatarOptions = {}): SVGElement {
  const color = PALETTE[colorIndex % PALETTE.length] ?? '#4f7df7';
  const bot = svg('g', { class: 'bot' }, [
    antenna(colorIndex % 3, color),
    ...head(color),
    ...face(phase),
    ...(phase === 'working' ? [laptop()] : []),
    ...arms(phase, color),
  ]);
  const parts = [svg('ellipse', { class: 'shadow', cx: 24, cy: 46, rx: 11, ry: 1.8, fill: '#000', opacity: 0.35 }), bot];
  const extra = badge(phase, opts.mark ?? null);
  if (extra) parts.push(extra);

  const size = opts.big ? 'big' : opts.mini ? 'mini' : '';
  const root = svg('svg', { class: `avatar ${size} ${phase}`, viewBox: '0 0 48 48', 'aria-hidden': 'true' }, parts);
  root.style.setProperty('--o', `${(colorIndex * 0.37).toFixed(2)}s`);
  return root;
}

/** Avatar for a session: "!" for a permission request, "?" for a question. */
export function avatarFor(s: SessionView, big = false): SVGElement {
  // A VS Code-side permission prompt (no held prompt) still gets "!".
  const mark = s.pending?.kind === 'question' ? '?' : s.phase === 'needs-you' ? '!' : null;
  return avatar(s.colorIndex, s.phase, { big, mark });
}
