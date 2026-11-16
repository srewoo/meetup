// Shows the full text as a native tooltip when a label is cut off with an
// ellipsis (or line clamp). Short labels get no tooltip. One delegated
// listener covers every render, since the DOM is rebuilt on each snapshot.

const TRUNCATABLE = [
  '.title',
  '.status',
  '.progress-label',
  '.header .name',
  '.steps .label',
  '.hstatus',
  '.hlabel',
  '.terminal .cmd',
  '.terminal .out',
].join(',');

interface Box {
  readonly scrollWidth: number;
  readonly clientWidth: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
}

/** True when content is wider or taller than the visible box (1px slack for subpixel rounding). */
export function isTruncated(b: Box): boolean {
  return b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1;
}

export function installOverflowTooltips(root: Document = document): void {
  root.addEventListener('mouseover', (e) => {
    const target = e.target instanceof Element ? e.target.closest<HTMLElement>(TRUNCATABLE) : null;
    if (!target) return;
    const text = target.textContent?.trim() ?? '';
    if (text && isTruncated(target)) target.title = text;
    else target.removeAttribute('title');
  });
}
