import { Notification, type BrowserWindow } from 'electron';
import type { SessionView } from '../shared/types';
import { finishMessage, needsYouMessage } from './finishWatch';
import type { SessionStore } from './sessionStore';

// System notifications. Clicking one shows the widget.

function show(win: BrowserWindow, msg: { readonly title: string; readonly body: string }): void {
  if (!Notification.isSupported()) return;
  const n = new Notification({ ...msg, silent: false });
  n.on('click', () => {
    if (!win.isDestroyed()) win.showInactive();
  });
  n.show();
}

/** A pinned agent stopped working: tell the user once, then unpin. */
export function notifyFinished(win: BrowserWindow, store: SessionStore, v: SessionView): void {
  store.setPinned(v.id, false);
  show(win, finishMessage(v));
}

export function notifyNeedsYou(win: BrowserWindow, hits: readonly SessionView[]): void {
  if (hits.length > 0) show(win, needsYouMessage(hits));
}

/** meetUp's hooks vanished from Claude Code's settings (another tool or an update rewrote it). */
export function notifyHooksLost(win: BrowserWindow): void {
  show(win, { title: 'meetUp lost its Claude Code hooks', body: 'Something changed ~/.claude/settings.json. Open meetUp and click Reconnect.' });
}
