// Decides when the widget is sent a new snapshot. A busy agent emits many
// events a second and each snapshot rebuilds the view, so pushes are limited
// to one per interval. The first change after a quiet spell goes out at once
// (an agent that starts needing you shows without delay); changes that follow
// inside the interval are sent together when it ends.

export class PushScheduler {
  private timer: NodeJS.Timeout | null = null;
  private lastAt = Number.NEGATIVE_INFINITY;

  /**
   * intervalMs is read on every request, so it can be longer while nobody is
   * looking (a hidden widget only needs its sounds and notifications kept right).
   */
  constructor(
    private readonly send: () => void,
    private readonly intervalMs: () => number,
    private readonly now: () => number = Date.now,
  ) {}

  request(): void {
    if (this.timer) return;
    const wait = Math.max(0, this.lastAt + this.intervalMs() - this.now());
    // Even "at once" waits a tick: one hook often changes the store several times.
    this.timer = setTimeout(() => {
      this.timer = null;
      this.lastAt = this.now();
      this.send();
    }, wait);
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
