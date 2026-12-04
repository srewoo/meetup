import type { SessionView } from '../../shared/types';
import { avatarFor } from '../avatar';
import { h, iconButton } from '../dom';
import { icons } from '../icons';
import { factsLine, modeBadge } from './facts';
import { statusRow } from './meta';
import { modelChip } from './modelChip';
import { promptCard } from './prompt';
import type { Actions } from './types';

// One agent row, plus the progress bar it shares with the detail screen.

export function progressBlock(s: SessionView): HTMLElement[] {
  const hasTasks = s.progressTotal > 0;
  // Without a task list the status line already says "Working…"; the bar alone shows motion.
  const label = hasTasks ? `${s.progressDone}/${s.progressTotal} ${s.progressLabel}`.trim() : '';
  const bar = h('div', { class: `bar ${!hasTasks && s.phase === 'working' ? 'indeterminate' : ''}` }, [h('i')]);
  const fill = bar.firstElementChild as HTMLElement;
  if (hasTasks) fill.style.setProperty('width', `${Math.round((s.progressDone / s.progressTotal) * 100)}%`);
  else if (s.phase === 'done') fill.style.setProperty('width', '100%');
  else if (s.phase !== 'working') fill.style.setProperty('width', '0%');
  return [label ? h('div', { class: 'progress-label', text: label }) : null, bar].filter(
    (n): n is HTMLElement => n !== null,
  );
}

/** Bell: notify once when this agent finishes. Offered while it works (or already pinned). */
export function pinButton(s: SessionView, a: Actions, name: string): HTMLElement | null {
  if (!s.pinned && s.phase !== 'working') return null;
  const label = s.pinned ? `Stop notifying when ${name} finishes` : `Notify me when ${name} finishes`;
  return iconButton(s.pinned ? icons.bellOn() : icons.bell(), label, () => a.togglePin(s.id, !s.pinned), s.pinned ? 'pin on' : 'pin');
}

/** Inside a repo group the repo is in the group header, so the row names the worktree instead. */
function rowName(s: SessionView, inGroup: boolean): string {
  const where = inGroup ? s.worktree : s.worktree ? `${s.project} · ${s.worktree}` : s.project;
  return where ? `${where} · ${s.title}` : s.title;
}

/**
 * One agent. The whole card is clickable with a mouse, but for keyboard and
 * screen-reader users the title is the "open" button, so the ↗ / ✕ buttons
 * are siblings of it rather than buttons nested inside a button.
 */
export function row(s: SessionView, a: Actions, inGroup = false): HTMLElement {
  const name = rowName(s, inGroup);
  return h('div', { class: `row ${s.phase}`, onClick: () => a.open(s.id) }, [
    avatarFor(s),
    h('div', { class: 'body' }, [
      h('div', { class: 'title-line' }, [
        h('button', { class: 'title', text: name, label: `Open ${name}`, onClick: () => a.open(s.id) }),
        modelChip(s.model, s.stats),
        modeBadge(s.permissionMode),
      ]),
      statusRow(s),
      ...progressBlock(s),
      factsLine(s, a),
      promptCard(s, a),
    ]),
    h('div', { class: 'side' }, [
      s.canJump ? iconButton(icons.jump(), `Jump to ${name}`, () => a.jump(s.id)) : null,
      pinButton(s, a, name),
      iconButton(icons.archive(), `Cross off ${name}`, () => a.dismiss(s.id)),
    ]),
  ]);
}
