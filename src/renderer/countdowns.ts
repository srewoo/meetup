import { cacheShort, quietShort, waitingLevel, waitingShort } from './views/format';

// Countdowns and timers tick in place once a second (no re-render, so typing
// is never disturbed). Skipped while the widget is hidden: the next render
// writes fresh values anyway.

export function startCountdowns(root: HTMLElement): void {
  setInterval(() => {
    if (document.hidden) return;
    const now = Date.now();
    root.querySelectorAll<HTMLElement>('[data-expires]').forEach((btn) => {
      const left = Math.max(0, Math.ceil((Number(btn.dataset.expires) - now) / 1000));
      btn.textContent = `${btn.dataset.label ?? ''} · ${left}s`;
    });
    root.querySelectorAll<HTMLElement>('[data-since]').forEach((el) => {
      const since = Number(el.dataset.since);
      const text = waitingShort(since, now);
      el.hidden = text === null;
      el.textContent = text ?? '';
      el.className = `wait ${waitingLevel(since, now)}`.trim();
    });
    root.querySelectorAll<HTMLElement>('[data-quiet]').forEach((el) => {
      const text = quietShort(Number(el.dataset.quiet), now);
      el.hidden = text === null;
      el.textContent = text ?? '';
    });
    root.querySelectorAll<HTMLElement>('[data-cache-expires]').forEach((el) => {
      const text = cacheShort(Number(el.dataset.cacheExpires), true, now);
      el.textContent = text;
      el.classList.toggle('cold', text === 'cache cold');
      el.classList.toggle('warm', text !== 'cache cold');
    });
  }, 1000);
}
