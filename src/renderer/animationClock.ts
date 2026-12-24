// Animation clock. All CSS animations are paused (robot.css / styles.css) and
// use `animation-delay: var(--t)`, a negative delay equal to wall-clock time.
// Advancing --t seeks them, so this interval IS the frame rate, and a robot
// rebuilt by a re-render resumes at exactly the frame the old one was on.
//
// --t is set on the animated elements themselves, not on the root: a custom
// property on the root is inherited by everything, so each frame would make
// the browser restyle the whole widget instead of a few robots.
//
// 8 fps still reads as lively for 38px robots and costs a fraction of native
// 120 Hz animation. Nothing ticks while the widget is hidden.

const BUSY_FPS = 8; // an agent is working or needs you
const IDLE_FPS = 2; // only gentle idle motion (sway, sparkle, z)
const BUSY = '.avatar.working, .avatar.needs-you, .spinner, .bar.indeterminate';
const ANY = `${BUSY}, .avatar, .dot.live`;

export function syncAnimationClock(root: HTMLElement): void {
  const seconds = (Date.now() % 3_600_000) / 1000;
  const t = `${(-seconds).toFixed(3)}s`;
  root.querySelectorAll<HTMLElement>(ANY).forEach((el) => el.style.setProperty('--t', t));
}

export function startAnimationClock(root: HTMLElement): void {
  const tick = (): void => {
    const busy = !document.hidden && root.querySelector(BUSY) !== null;
    if (!document.hidden) syncAnimationClock(root);
    setTimeout(tick, 1000 / (busy ? BUSY_FPS : IDLE_FPS));
  };
  tick();
}
