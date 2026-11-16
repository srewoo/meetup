import type { MeetUpApi, SessionPhase, Snapshot } from '../shared/types';
import { installOverflowTooltips } from './overflowTooltip';
import { chime } from './sound';
import { detailView } from './views/detail';
import { listView } from './views/list';
import type { Actions } from './views/types';

// Renderer controller: holds UI-only state, re-renders on every snapshot,
// keeps the window sized to content, and plays chimes on transitions.

declare global {
  interface Window {
    readonly meetup: MeetUpApi;
  }
}

const api = window.meetup;
const root = document.getElementById('root') as HTMLElement;

type View = { readonly mode: 'list' } | { readonly mode: 'detail'; readonly id: string };

let snap: Snapshot = { sessions: [], serverOk: true, portRange: '', hooks: 'connected', contract: [] };
let view: View = { mode: 'list' };
let collapsed = false;
let confirmQuit = false;
let muted = readMuted();
const selections = new Map<string, Map<string, Set<string>>>();
/** Typed text per input, keyed "promptId|field". Survives re-renders. */
const drafts = new Map<string, string>();
const lastPhase = new Map<string, SessionPhase>();

function readMuted(): boolean {
  try {
    return localStorage.getItem('meetup.muted') === '1';
  } catch {
    return false;
  }
}

function writeMuted(value: boolean): void {
  try {
    localStorage.setItem('meetup.muted', value ? '1' : '0');
  } catch {
    /* storage unavailable — preference just won't persist */
  }
}

function selectionFor(promptId: string, question: string): Set<string> {
  let byQ = selections.get(promptId);
  if (!byQ) selections.set(promptId, (byQ = new Map<string, Set<string>>()));
  let set = byQ.get(question);
  if (!set) byQ.set(question, (set = new Set<string>()));
  return set;
}

const actions: Actions = {
  open: (id) => ((view = { mode: 'detail', id }), render()),
  back: () => ((view = { mode: 'list' }), render()),
  resolve: (sessionId, promptId, resolution) => {
    api.resolvePrompt(sessionId, promptId, resolution);
    selections.delete(promptId);
    for (const key of [...drafts.keys()]) if (key.startsWith(`${promptId}|`)) drafts.delete(key);
  },
  draft: (key) => drafts.get(key) ?? '',
  setDraft: (key, value) => {
    const wasEmpty = !(drafts.get(key) ?? '').trim();
    drafts.set(key, value);
    // Re-render only when emptiness flips (button labels / Submit state change).
    if (wasEmpty !== !value.trim()) render();
  },
  dismiss: (id) => api.dismissSession(id),
  jump: (id) => api.jumpToSession(id),
  toggleCollapsed: () => ((collapsed = !collapsed), render()),
  toggleMuted: () => ((muted = !muted), writeMuted(muted), render()),
  hide: () => api.hideWindow(),
  connect: (force) => api.connectHooks(force),
  clearContractWarning: () => api.clearContractWarning(),
  askQuit: () => {
    confirmQuit = true;
    view = { mode: 'list' };
    render();
    root.querySelector<HTMLElement>('[aria-label="Cancel quit"]')?.focus(); // Enter won't quit by accident
  },
  cancelQuit: () => ((confirmQuit = false), render()),
  quit: () => api.quitApp(),
  selection: (promptId, question) => selectionFor(promptId, question),
  toggleSelection: (promptId, question, label, multi) => {
    const set = selectionFor(promptId, question);
    if (set.has(label)) set.delete(label);
    else {
      if (!multi) set.clear();
      set.add(label);
    }
    render();
  },
};

function playTransitions(next: Snapshot): void {
  let attention = false;
  let done = false;
  for (const s of next.sessions) {
    const prev = lastPhase.get(s.id);
    if (prev !== undefined && prev !== s.phase) {
      if (s.phase === 'needs-you') attention = true;
      if (s.phase === 'done') done = true;
    }
    lastPhase.set(s.id, s.phase);
  }
  if (!muted && attention) chime('attention');
  else if (!muted && done) chime('done');
}

/**
 * Every render rebuilds the DOM, which would restart CSS animations (visible
 * jitter once a second while a countdown runs). Infinite animations use
 * `animation-delay: var(--t)`, a negative delay equal to wall-clock time, so a
 * freshly created robot resumes at exactly the frame the old one was on.
 */
function syncAnimationClock(): void {
  const seconds = (Date.now() % 3_600_000) / 1000;
  document.documentElement.style.setProperty('--t', `${(-seconds).toFixed(3)}s`);
}

/** Remembers what had focus (and the caret, for text fields) across a render. */
function captureFocus(): () => void {
  const el = document.activeElement;
  if (el instanceof HTMLInputElement && el.dataset.key) {
    const { key } = el.dataset;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    return () => {
      const next = root.querySelector<HTMLInputElement>(`input[data-key="${CSS.escape(key)}"]`);
      if (!next) return;
      next.focus();
      if (start !== null && end !== null) next.setSelectionRange(start, end);
    };
  }
  const label = el?.getAttribute('aria-label');
  return () => {
    if (label) root.querySelector<HTMLElement>(`[aria-label="${CSS.escape(label)}"]`)?.focus();
  };
}

/** Which screen is showing; scroll position is kept per screen. */
let scrollScreen = '';

function render(): void {
  syncAnimationClock();
  const restoreFocus = captureFocus();
  const prevScroll = root.querySelector<HTMLElement>('.scroll')?.scrollTop ?? 0;
  const active = view.mode === 'detail' ? snap.sessions.find((s) => s.id === (view as { id: string }).id) : undefined;
  if (view.mode === 'detail' && !active) view = { mode: 'list' };
  const [head, ...rest] = active ? detailView(active, actions) : listView(snap, { collapsed, muted, confirmQuit }, actions);
  // Header stays fixed; everything below it scrolls when taller than the window.
  const scroll = document.createElement('div');
  scroll.className = 'scroll';
  scroll.append(...rest);
  root.replaceChildren(...(head ? [head] : []), scroll);
  // Re-renders happen several times a second: keep the user's place, but
  // start at the top when they switch between the list and an agent.
  const screen = active ? `detail:${active.id}` : 'list';
  scroll.scrollTop = screen === scrollScreen ? prevScroll : 0;
  scrollScreen = screen;
  restoreFocus();
  reportHeight();
}

/**
 * Ask main for a window tall enough for ALL content (main caps it to the
 * screen). Uses the scroller's full scrollHeight, not its clipped height,
 * otherwise a capped window could never grow again.
 */
function reportHeight(): void {
  const scroll = root.querySelector<HTMLElement>('.scroll');
  const hidden = scroll ? scroll.scrollHeight - scroll.clientHeight : 0;
  api.setContentHeight(root.getBoundingClientRect().height + hidden + 16);
}

/**
 * Animation clock. All CSS animations are paused (robot.css / styles.css);
 * advancing --t seeks them, so this interval IS the frame rate. 12 fps looks
 * lively for 38px robots and costs a fraction of native 120 Hz animation.
 * Nothing ticks while the widget is hidden or nothing is animated.
 */
const BUSY_FPS = 12; // an agent is working or needs you
const IDLE_FPS = 4; // only gentle idle motion (sway, sparkle, z)
const BUSY = '.avatar.working, .avatar.needs-you, .spinner, .bar.indeterminate';
const ANY = `${BUSY}, .avatar, .dot.live`;

function animationTick(): void {
  const busy = !document.hidden && root.querySelector(BUSY) !== null;
  if (!document.hidden && root.querySelector(ANY)) syncAnimationClock();
  setTimeout(animationTick, 1000 / (busy ? BUSY_FPS : IDLE_FPS));
}
animationTick();

// Keep the native window exactly as tall as the panel.
new ResizeObserver(reportHeight).observe(root);

// Countdowns tick in place (no re-render, so typing is never disturbed).
setInterval(() => {
  root.querySelectorAll<HTMLElement>('[data-expires]').forEach((btn) => {
    const left = Math.max(0, Math.ceil((Number(btn.dataset.expires) - Date.now()) / 1000));
    btn.textContent = `${btn.dataset.label ?? ''} · ${left}s`;
  });
}, 1000);

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && confirmQuit) actions.cancelQuit();
  else if (e.key === 'Escape' && view.mode === 'detail') actions.back();
});

/** What the widget would actually show; timestamps alone don't need a redraw. */
function visibleKey(s: Snapshot): string {
  return JSON.stringify(s, (key, value: unknown) => (key === 'updatedAt' || key === 'at' ? undefined : value));
}
let lastKey = '';

api.onSnapshot((next) => {
  playTransitions(next);
  snap = next;
  const key = visibleKey(next);
  if (key === lastKey) return; // nothing visible changed → skip the rebuild
  lastKey = key;
  render();
});

installOverflowTooltips();
render();
