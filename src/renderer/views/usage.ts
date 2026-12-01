import type { SpendWindow, UsageView, UsageWindow } from '../../shared/usage';
import { h } from '../dom';
import { levelOf, ring } from '../ring';
import { fmtCost, spendAmount, spendReset } from './format';

// Footer: plan usage limits as mini ring gauges on one line (5-hour, weekly,
// and the spend cap on API / Enterprise plans).
// "◕ 5h 86% · 8:00 PM   ◔ Wk 22% · Sun". The tooltip has the full wording.

export const WARN_AT = 75;
export const CRIT_AT = 90;

const time = (ms: number): string => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const weekday = (ms: number): string => new Date(ms).toLocaleDateString([], { weekday: 'short' });
const sameDay = (a: number, b: number): boolean => new Date(a).toDateString() === new Date(b).toDateString();

/** Short reset text: a time if it resets today, else the weekday. */
export function shortReset(resetsAt: number, now = Date.now()): string {
  return sameDay(resetsAt, now) ? time(resetsAt) : weekday(resetsAt);
}

export function fullReset(resetsAt: number, now = Date.now()): string {
  return sameDay(resetsAt, now) ? time(resetsAt) : `${weekday(resetsAt)} ${time(resetsAt)}`;
}

function gauge(short: string, long: string, w: UsageWindow, now: number): HTMLElement {
  const pct = Math.round(w.usedPercent);
  const text = `${long} · ${pct}% used · resets ${fullReset(w.resetsAt, now)}`;
  const el = h('div', { class: `u ${levelOf(pct, WARN_AT, CRIT_AT)}`, title: text, label: text, role: 'img' }, [
    h('b', { text: `${pct}%` }),
    h('span', { text: `${short} · ${shortReset(w.resetsAt, now)}` }),
  ]);
  el.prepend(ring(pct));
  return el;
}

function spendGauge(w: SpendWindow): HTMLElement {
  const pct = Math.round(w.usedPercent);
  const amount = spendAmount(w.usedUsd, w.limitUsd);
  const period = w.period ? `${w.period.charAt(0).toUpperCase()}${w.period.slice(1).replace(/_/g, ' ')} spend limit` : 'Spend limit';
  const text = `${period} · ${pct}% used${amount ? ` · ${amount}` : ''} · resets ${spendReset(w.resetsAt)}`;
  const el = h('div', { class: `u ${levelOf(pct, WARN_AT, CRIT_AT)}`, title: text, label: text, role: 'img' }, [
    h('b', { text: `${pct}%` }),
    h('span', { text: `Spend · ${spendReset(w.resetsAt)}` }),
  ]);
  el.prepend(ring(pct));
  return el;
}

function costToday(usd: number): HTMLElement {
  const text = `About ${fmtCost(usd)} spent today across agents (from their status lines)`;
  return h('div', { class: 'u cost', title: text, label: text, role: 'img' }, [h('b', { text: fmtCost(usd) }), h('span', { text: 'today' })]);
}

/** null when no current limits or spend are known (nothing to show). */
export function usageFooter(u: UsageView | null, now = Date.now(), cost: number | null = null): HTMLElement | null {
  const live = (w: UsageWindow | null): UsageWindow | null => (w && w.resetsAt > now ? w : null);
  const five = live(u?.fiveHour ?? null);
  const week = live(u?.sevenDay ?? null);
  const spend = u?.spend && u.spend.resetsAt > now ? u.spend : null;
  if (!five && !week && !spend && cost === null) return null;
  return h('div', { class: 'usage', role: 'group', label: 'Usage limits' }, [
    five ? gauge('5h', '5-hour limit', five, now) : null,
    week ? gauge('Wk', 'Weekly limit', week, now) : null,
    spend ? spendGauge(spend) : null,
    cost !== null ? costToday(cost) : null,
  ]);
}
