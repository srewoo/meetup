import { nextTheme } from '../shared/theme';
import type { MeetUpApi, SessionPhase, Snapshot } from '../shared/types';
import type { HistoryDay } from '../shared/history';
import { startAnimationClock, syncAnimationClock } from './animationClock';
import { startCountdowns } from './countdowns';
import { installOverflowTooltips } from './overflowTooltip';
import { chime } from './sound';
import { detailView } from './views/detail';
import { historyView } from './views/history';
import { FILTER_KEY, listView } from './views/list';
import { usageFooter, usagePlaceholder } from './views/usage';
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

type View = { readonly mode: 'list' } | { readonly mode: 'detail'; readonly id: string } | { readonly mode: 'history' };

let snap: Snapshot = { sessions: [], serverOk: true, portRange: '', hooks: 'connected', contract: [], usage: null, theme: 'system', costToday: null, surface: 'classic' };
let view: View = { mode: 'list' };
/** Asked from main each time the History screen opens; null while loading. */
let history: readonly HistoryDay[] | null = null;
let collapsed = false;
let confirmQuit = false;
let menuOpen = false;
let muted = readMuted();
/** Repo groups the user closed, and whether "Earlier" is open. UI-only state. */
const closedGroups = new Set<string>();
let showEarlier = false;
const selections = new Map<string, Map<string, Set<string>>>();
/** Typed text per input, keyed "promptId|field". Survives re-renders. */
const drafts = new Map<string, string>();
const lastPhase = new Map<string, SessionPhase>();
/** Pinned in the previous snapshot: main unpins as it notifies, so remember it here. */
const wasPinned = new Set<string>();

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
  openPr: (id) => api.openPr(id),
  back: () => ((view = { mode: 'list' }), render()),
  openHistory: () => {
    view = { mode: 'history' };
    history = null;
    menuOpen = false;
    render();
    void api.getHistory().then((days) => {
      history = days;
      if (view.mode === 'history') render();
    });
  },
  clearFilter: () => (drafts.delete(FILTER_KEY), render()),
  resolve: (sessionId, promptId, resolution) => {
    api.resolvePrompt(sessionId, promptId, resolution);
    selections.delete(promptId);
    for (const key of [...drafts.keys()]) if (key.startsWith(`${promptId}|`)) drafts.delete(key);
  },
  draft: (key) => drafts.get(key) ?? '',
  setDraft: (key, value) => {
    const wasEmpty = !(drafts.get(key) ?? '').trim();
    drafts.set(key, value);
    // Re-render only when emptiness flips (button labels / Submit state change); the list filter always.
    if (key === FILTER_KEY || wasEmpty !== !value.trim()) render();
  },
  dismiss: (id) => api.dismissSession(id),
  jump: (id) => api.jumpToSession(id),
  toggleCollapsed: () => ((collapsed = !collapsed), render()),
  toggleMuted: () => ((muted = !muted), writeMuted(muted), render()),
  toggleMenu: () => ((menuOpen = !menuOpen), render()),
  // Main saves it, applies it, and pushes a snapshot with the new theme.
  cycleTheme: () => api.setTheme(nextTheme(snap.theme)),
  hide: () => api.hideWindow(),
  connect: (force) => api.connectHooks(force),
  clearContractWarning: () => api.clearContractWarning(),
  askQuit: () => {
    confirmQuit = true;
    menuOpen = false;
    view = { mode: 'list' };
    render();
    root.querySelector<HTMLElement>('[aria-label="Cancel quit"]')?.focus(); // Enter won't quit by accident
  },
  cancelQuit: () => ((confirmQuit = false), render()),
  quit: () => api.quitApp(),
  toggleGroup: (key) => {
    if (!closedGroups.delete(key)) closedGroups.add(key);
    render();
  },
  toggleEarlier: () => ((showEarlier = !showEarlier), render()),
  togglePin: (id, pinned) => api.setPinned(id, pinned),
  copyRule: (id, rule) => api.copyAllowRule(id, rule),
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
  let pinnedFinished = false;
  for (const s of next.sessions) {
    const prev = lastPhase.get(s.id);
    if (prev !== undefined && prev !== s.phase) {
      if (s.phase === 'needs-you') attention = true;
      if (s.phase === 'done') done = true;
      if (prev === 'working' && wasPinned.has(s.id)) pinnedFinished = true;
    }
    lastPhase.set(s.id, s.phase);
  }
  wasPinned.clear();
  for (const s of next.sessions) if (s.pinned) wasPinned.add(s.id);
  // The user asked to hear about a pinned agent, so it chimes even when muted.
  if (pinnedFinished || (!muted && attention)) chime('attention');
  else if (!muted && done) chime('done');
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
  document.body.dataset.surface = snap.surface;
  const restoreFocus = captureFocus();
  const prevScroll = root.querySelector<HTMLElement>('.scroll')?.scrollTop ?? 0;
  const active = view.mode === 'detail' ? snap.sessions.find((s) => s.id === (view as { id: string }).id) : undefined;
  if (view.mode === 'detail' && !active) view = { mode: 'list' };
  if (active) menuOpen = false; // the menu belongs to the list header
  const state = { collapsed, muted, confirmQuit, menuOpen, closedGroups, showEarlier, filter: drafts.get(FILTER_KEY) ?? '' };
  const [head, ...rest] = active ? detailView(active, actions) : view.mode === 'history' ? historyView(history, actions) : listView(snap, state, actions);
  // Header and usage footer stay fixed; everything between them scrolls.
  const scroll = document.createElement('div');
  scroll.className = 'scroll';
  scroll.append(...rest);
  // The collapsed pill stays minimal; otherwise the footer is always there, with a hint until numbers arrive.
  const footer = usageFooter(snap.usage, Date.now(), snap.costToday) ?? (collapsed ? null : usagePlaceholder(snap.hooks === 'connected'));
  root.replaceChildren(...(head ? [head] : []), scroll, ...(footer ? [footer] : []));
  // Re-renders happen several times a second: keep the user's place, but
  // start at the top when they switch between the list and an agent.
  const screen = active ? `detail:${active.id}` : view.mode;
  scroll.scrollTop = screen === scrollScreen ? prevScroll : 0;
  scrollScreen = screen;
  syncAnimationClock(root);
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
  // Body padding frames the classic CSS panel; a native window has none.
  const style = getComputedStyle(document.body);
  const frame = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
  api.setContentHeight(root.getBoundingClientRect().height + hidden + frame);
}

startAnimationClock(root);

// Keep the native window exactly as tall as the panel.
new ResizeObserver(reportHeight).observe(root);

startCountdowns(root);

// Agents drift into "Earlier" with time alone, not on a snapshot: re-lay the list
// each minute (render keeps focus, caret and scroll).
setInterval(() => {
  if (view.mode === 'list' && !document.hidden) render();
}, 60_000);

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && menuOpen) {
    actions.toggleMenu();
    root.querySelector<HTMLElement>('.more-btn')?.focus();
  } else if (e.key === 'Escape' && confirmQuit) actions.cancelQuit();
  else if (e.key === 'Escape' && view.mode !== 'list') actions.back();
  else if (e.key === '/' && view.mode === 'list') {
    const filter = root.querySelector<HTMLInputElement>('input.filter');
    if (!filter) return;
    e.preventDefault(); // don't type the "/" into the box
    filter.focus();
  }
});

/** What the widget would actually show; timestamps alone don't need a redraw. */
function visibleKey(s: Snapshot): string {
  return JSON.stringify(s, (key, value: unknown) => (key === 'updatedAt' || key === 'at' ? undefined : value));
}
let lastKey = '';
/** A snapshot arrived while the widget was hidden and has not been drawn yet. */
let stale = false;

api.onSnapshot((next) => {
  playTransitions(next);
  snap = next;
  const key = visibleKey(next);
  if (key === lastKey) return; // nothing visible changed → skip the rebuild
  lastKey = key;
  // Hidden: sounds above still play, but nobody sees the list, so don't rebuild it.
  if (document.hidden) stale = true;
  else render();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden || !stale) return;
  stale = false;
  render();
});

installOverflowTooltips();
render();
