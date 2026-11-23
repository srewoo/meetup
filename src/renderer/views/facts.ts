import type { SessionStats } from '../../shared/sessionStats';
import type { PermissionMode, SessionView } from '../../shared/types';
import { h } from '../dom';
import { cacheLong, cacheShort, fmtCost, fmtDuration, fmtLines, MODES } from './format';
import type { Actions } from './types';

// Per-session facts from the status line and hooks: permission-mode badge,
// cost / lines / prompt-cache line on rows, and a fuller block in detail.

export function modeBadge(mode: PermissionMode | null): HTMLElement | null {
  if (!mode) return null;
  const m = MODES[mode];
  return h('span', { class: `mode-badge ${m.level}`, text: m.short, title: m.long, label: m.long, role: 'img' });
}

/** Ticks in place every second (app.ts) via data-cache-expires. */
function cacheTag(st: SessionStats, now: number): HTMLElement | null {
  if (st.cacheWarm === null) return null;
  const long = cacheLong(st.cacheExpiresAt, st.cacheWarm, now);
  const short = cacheShort(st.cacheExpiresAt, st.cacheWarm, now);
  const el = h('span', { class: `cache ${short === 'cache cold' ? 'cold' : 'warm'}`, text: short, title: long, label: long });
  if (st.cacheWarm && st.cacheExpiresAt !== null) el.dataset.cacheExpires = String(st.cacheExpiresAt);
  return el;
}

function prButton(s: SessionView, a: Actions): HTMLElement | null {
  const pr = s.stats?.pr;
  if (!pr) return null;
  const state = pr.reviewState ? ` · ${pr.reviewState.replace(/_/g, ' ')}` : '';
  return h('button', { class: 'pr-chip', text: `PR #${pr.number}`, title: `Open pull request #${pr.number}${state}`, label: `Open pull request ${pr.number}`, onClick: () => a.openPr(s.id) });
}

/** Cache only matters while the agent waits on you; while working it refreshes itself. */
const IDLE = new Set(['done', 'waiting', 'needs-you']);

export function factsLine(s: SessionView, a: Actions, now = Date.now()): HTMLElement | null {
  const st = s.stats;
  if (!st) return null;
  const lines = fmtLines(st);
  const parts = [
    st.costUsd !== null ? h('span', { text: fmtCost(st.costUsd), title: 'Cost of this session so far' }) : null,
    lines ? h('span', { text: lines, title: 'Lines added / removed this session' }) : null,
    IDLE.has(s.phase) ? cacheTag(st, now) : null,
    prButton(s, a),
  ].filter((p): p is HTMLElement => p !== null);
  return parts.length ? h('div', { class: 'facts' }, parts) : null;
}

function pair(label: string, value: string | HTMLElement | null): HTMLElement | null {
  if (value === null || value === '') return null;
  return h('div', { class: 'fact' }, [h('dt', { text: label }), h('dd', {}, [value])]);
}

function effortText(st: SessionStats): string {
  return [st.effort ? `${st.effort} effort` : null, st.thinking === true ? 'thinking on' : st.thinking === false ? 'thinking off' : null, st.fastMode ? 'fast mode' : null]
    .filter(Boolean)
    .join(' · ');
}

export function statsBlock(s: SessionView, a: Actions, now = Date.now()): HTMLElement | null {
  const st = s.stats;
  if (!st && !s.permissionMode) return null;
  const time = st?.durationMs != null ? `${fmtDuration(st.durationMs)}${st.apiDurationMs != null ? ` (API ${fmtDuration(st.apiDurationMs)})` : ''}` : null;
  return h('dl', { class: 'stats' }, [
    s.permissionMode ? pair('Mode', MODES[s.permissionMode].long) : null,
    st?.costUsd != null ? pair('Cost', fmtCost(st.costUsd)) : null,
    pair('Time', time),
    st ? pair('Lines', fmtLines(st)) : null,
    st ? pair('Cache', cacheTag(st, now)) : null,
    st ? pair('Model', effortText(st)) : null,
    pair('Worktree', st?.worktree ?? null),
    pair('Agent', st?.agent ?? null),
    pair('PR', prButton(s, a)),
  ]);
}
