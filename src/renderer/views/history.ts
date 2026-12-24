import type { HistoryDay, RepoTotals } from '../../shared/history';
import { h, iconButton } from '../dom';
import { icons } from '../icons';
import { fmtCost } from './format';
import type { Actions } from './types';

// History: what the agents cost and how many turns they finished, per day and
// per repository. Numbers come from status lines and Stop hooks (main keeps
// them in ~/.meetup/cost.json); nothing here is an estimate of tokens.

const DAY_MS = 86_400_000;

function dayKey(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "Today", "Yesterday", else "Mon, Dec 21". */
export function dayLabel(day: string, now: number): string {
  if (day === dayKey(now)) return 'Today';
  if (day === dayKey(now - DAY_MS)) return 'Yesterday';
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y ?? 0, (m ?? 1) - 1, d ?? 1).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

export function turnsLabel(n: number): string {
  return `${n} turn${n === 1 ? '' : 's'}`;
}

function repoRow(r: RepoTotals, dayUsd: number): HTMLElement {
  const share = dayUsd > 0 ? Math.round((r.usd / dayUsd) * 100) : 0;
  const bar = h('i', {});
  bar.style.width = `${share}%`;
  return h('li', { title: `${r.repo} · ${fmtCost(r.usd)} · ${turnsLabel(r.turns)}` }, [
    h('span', { class: 'hrepo', text: r.repo }),
    h('span', { class: 'hbar' }, [bar]),
    h('span', { class: 'hnum', text: r.usd > 0 ? fmtCost(r.usd) : '–' }),
    h('span', { class: 'hnum turns', text: String(r.turns) }),
  ]);
}

function dayBlock(d: HistoryDay, now: number): HTMLElement {
  return h('div', { class: 'hday' }, [
    h('div', { class: 'hday-head' }, [
      h('span', { class: 'hday-name', text: dayLabel(d.day, now) }),
      h('span', { class: 'spacer' }),
      h('b', { text: d.usd > 0 ? fmtCost(d.usd) : '–' }),
      h('span', { class: 'hday-turns', text: turnsLabel(d.turns) }),
    ]),
    h('ul', {}, d.repos.map((r) => repoRow(r, d.usd))),
  ]);
}

/** days: null while main is being asked. */
export function historyView(days: readonly HistoryDay[] | null, a: Actions, now = Date.now()): HTMLElement[] {
  const head = h('div', { class: 'header' }, [
    iconButton(icons.back(), 'Back to all agents', a.back, 'back-btn'),
    h('span', { class: 'name', text: 'History' }),
    h('span', { class: 'spacer' }),
  ]);
  if (days === null) return [head, h('div', { class: 'detail' }, [h('div', { class: 'status', text: 'Loading…' })])];
  if (days.length === 0) {
    const empty = 'Nothing recorded yet. Each day’s spend and finished turns show up here as your agents work.';
    return [head, h('div', { class: 'detail' }, [h('div', { class: 'status wrap', text: empty })])];
  }
  return [
    head,
    h('div', { class: 'detail history' }, [
      ...days.map((d) => dayBlock(d, now)),
      h('div', { class: 'hint', text: 'Spend is what status lines reported while meetUp was running; turns count finished replies. Kept for 30 days.' }),
    ]),
  ];
}
