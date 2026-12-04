import type { ContextView } from '../../shared/contextWindow';
import { countLabel } from '../../shared/indicators';
import type { SessionView } from '../../shared/types';
import { h } from '../dom';
import { levelOf, ring } from '../ring';
import { quietShort, waitingLevel, waitingShort } from './format';

// Status line with at-a-glance meters on the right: how full the context
// window is, and how many tool calls failed since the user's last prompt.

/** Amber from 70% (compaction gets close), red from 90%. */
export const CONTEXT_WARN = 70;
export const CONTEXT_CRIT = 90;

const k = (n: number): string => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : `${Math.round(n / 1000)}k`);

export function contextText(c: ContextView): string {
  const pct = Math.round(c.percent);
  const amount = c.tokens !== null ? `${k(c.tokens)} of ${k(c.window)} tokens` : `${k(c.window)} window`;
  return `Context ${c.exact ? '' : '~'}${pct}% full · ${amount}${c.exact ? '' : ' (window size estimated)'}`;
}

function contextMeter(c: ContextView | null): HTMLElement | null {
  if (!c) return null;
  const pct = Math.round(c.percent);
  const text = contextText(c);
  const el = h('span', { class: `ctx ${levelOf(pct, CONTEXT_WARN, CONTEXT_CRIT)}`, title: text, label: text, role: 'img' }, [`${pct}%`]);
  el.prepend(ring(pct));
  return el;
}

function failureBadge(n: number): HTMLElement | null {
  if (n <= 0) return null;
  const text = `${n} tool call${n === 1 ? '' : 's'} failed since your last message`;
  return h('span', { class: 'fail-badge', text: countLabel(n, 'failed'), title: text, label: text, role: 'img' });
}

/** Calls the permission system refused; the detail screen lists allow rules for them. */
function blockedBadge(n: number): HTMLElement | null {
  if (n <= 0) return null;
  const text = `${n} tool call${n === 1 ? '' : 's'} blocked by permission rules · open for allow rules`;
  return h('span', { class: 'blocked-badge', text: countLabel(n, 'blocked'), title: text, label: text, role: 'img' });
}

/** How long the agent has waited on the user; app.ts ticks it every second. */
export function waitChip(since: number | null, now = Date.now()): HTMLElement | null {
  if (since === null) return null;
  const text = waitingShort(since, now);
  const el = h('span', { class: `wait ${waitingLevel(since, now)}`.trim(), text: text ?? '', title: 'Waiting on you', role: 'timer' });
  el.dataset.since = String(since);
  el.hidden = text === null;
  return el;
}

/** A working agent with no activity for 10+ minutes (a hung command, a stalled API call). app.ts ticks it. */
export function quietChip(s: SessionView, now = Date.now()): HTMLElement | null {
  if (s.quietSince === null) return null;
  const text = quietShort(s.quietSince, now);
  const running = s.terminal?.output === 'running…' ? ` The last command is still running: ${s.terminal.command}` : '';
  const el = h('span', { class: 'quiet', text: text ?? '', title: `No activity from this agent for a while; it may be stuck.${running}`, role: 'timer' });
  el.dataset.quiet = String(s.quietSince);
  el.hidden = text === null;
  return el;
}

/** The transcript changes but meetUp gets no hooks from this session. */
function silentBadge(silent: boolean): HTMLElement | null {
  if (!silent) return null;
  const text = 'meetUp isn’t receiving hooks from this session, so it may be out of date. Restart the session (or run /hooks in it) to load them.';
  return h('span', { class: 'silent-badge', text: 'no hooks', title: text, label: text, role: 'img' });
}

export function statusRow(s: SessionView): HTMLElement {
  return h('div', { class: 'status-row' }, [
    h('div', { class: `status ${s.statusHighlight ? 'hl' : ''}`, text: s.status }),
    waitChip(s.waitingSince),
    quietChip(s),
    silentBadge(s.hooksSilent),
    blockedBadge(s.blocked),
    failureBadge(s.failures),
    contextMeter(s.context),
  ]);
}
