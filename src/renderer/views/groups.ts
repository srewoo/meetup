import { layoutList, type ListItem } from '../../shared/listLayout';
import type { SessionView } from '../../shared/types';
import { h } from '../dom';
import { icons } from '../icons';
import { row } from './row';
import type { Actions, HeaderState } from './types';

// The agent list: repo groups and single rows (most urgent first), then a
// collapsed "Earlier" section for agents that have sat idle a long time.

const needsYou = (s: SessionView): boolean => s.phase === 'needs-you' || s.pending !== null;

function groupHead(item: Extract<ListItem, { kind: 'group' }>, open: boolean, a: Actions): HTMLElement {
  const waiting = item.sessions.filter(needsYou).length;
  const summary = `${item.sessions.length} agents${waiting > 0 ? ` · ${waiting} need${waiting === 1 ? 's' : ''} you` : ''}`;
  const btn = h('button', { class: 'group-head', label: `${open ? 'Collapse' : 'Expand'} ${item.repo}, ${summary}`, onClick: () => a.toggleGroup(item.key) }, [
    h('span', { class: 'group-name', text: item.repo }),
    h('span', { class: `group-count ${waiting > 0 ? 'hl' : ''}`.trim(), text: summary }),
  ]);
  btn.prepend(open ? icons.chevronUp() : icons.chevronDown());
  btn.setAttribute('aria-expanded', String(open));
  return btn;
}

function groupBlock(item: Extract<ListItem, { kind: 'group' }>, state: HeaderState, a: Actions): HTMLElement {
  const open = !state.closedGroups.has(item.key);
  // A closed group still shows anyone waiting on the user.
  const shown = open ? item.sessions : item.sessions.filter(needsYou);
  return h('div', { class: 'group' }, [groupHead(item, open, a), ...shown.map((s) => row(s, a, true))]);
}

function earlierBlock(sessions: readonly SessionView[], open: boolean, a: Actions): HTMLElement | null {
  if (sessions.length === 0) return null;
  const btn = h('button', { class: 'group-head earlier', label: `${open ? 'Hide' : 'Show'} ${sessions.length} idle agents`, onClick: a.toggleEarlier }, [
    h('span', { class: 'group-name', text: 'Earlier' }),
    h('span', { class: 'group-count', text: `${sessions.length} idle over an hour` }),
  ]);
  btn.prepend(open ? icons.chevronUp() : icons.chevronDown());
  btn.setAttribute('aria-expanded', String(open));
  return h('div', { class: 'group' }, [btn, ...(open ? sessions.map((s) => row(s, a)) : [])]);
}

export function sessionList(sessions: readonly SessionView[], state: HeaderState, a: Actions, now = Date.now()): HTMLElement {
  const layout = layoutList(sessions, now);
  const blocks = layout.items.map((item) => (item.kind === 'row' ? row(item.session, a) : groupBlock(item, state, a)));
  const earlier = earlierBlock(layout.earlier, state.showEarlier, a);
  return h('div', { class: 'list' }, [...blocks, earlier]);
}
