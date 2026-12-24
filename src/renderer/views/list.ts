import type { ContractFailure, Snapshot } from '../../shared/types';
import { avatar } from '../avatar';
import { h, iconButton } from '../dom';
import { headerPulse, pulseClass } from '../../shared/indicators';
import { themeButtonLabel } from '../../shared/theme';
import { icons } from '../icons';
import { words } from '../platform';
import { FILTER_MIN_SESSIONS, filterSessions } from '../../shared/sessionFilter';
import { sessionList } from './groups';
import { row } from './row';
import { setupCard } from './setup';
import { textField } from './textField';
import type { Actions, HeaderState } from './types';

// Collapsed pill + list of agent rows (the reel's main view).

export function header(snap: Snapshot, state: HeaderState, a: Actions): HTMLElement {
  const active = snap.sessions.filter((s) => s.phase !== 'ended');
  const pulse = headerPulse(snap.sessions);
  const more = iconButton(icons.more(), 'More options', a.toggleMenu, 'more-btn');
  more.setAttribute('aria-expanded', String(state.menuOpen));
  more.setAttribute('aria-controls', MENU_ID);
  return h('div', { class: 'header' }, [
    h('span', { class: `dot ${pulseClass(pulse)}${pulse === 'needs' || pulse === 'live' ? ' live' : ''}` }),
    h('span', { class: 'name', text: 'meetUp' }),
    h('span', { class: 'count', text: String(active.length) }),
    h('span', { class: 'spacer' }),
    h('div', { class: 'actions' }, [
      // Muted is a state worth seeing at a glance, so only that case earns a header slot.
      state.muted ? iconButton(icons.soundOff(), 'Unmute sounds', a.toggleMuted, 'muted-btn') : null,
      iconButton(state.collapsed ? icons.chevronDown() : icons.chevronUp(), state.collapsed ? 'Expand' : 'Collapse', a.toggleCollapsed),
      more,
    ]),
  ]);
}

const MENU_ID = 'more-menu';
/** Draft key of the filter box (drafts survive re-renders; see app.ts). */
export const FILTER_KEY = 'list|filter';

function filterBox(a: Actions): HTMLElement {
  const input = textField(a, { key: FILTER_KEY, label: 'Filter agents by title, repo, status or model', placeholder: 'Filter agents…   /', maxLength: 100 });
  input.classList.add('filter');
  input.spellcheck = false;
  return h('div', { class: 'filter-row' }, [input]);
}
const THEME_ICON = { system: icons.themeAuto, light: icons.sun, dark: icons.moon } as const;

function menuItem(icon: SVGElement, text: string, onClick: () => void, extra = ''): HTMLElement {
  const btn = h('button', { class: `menu-item ${extra}`.trim(), onClick }, [h('span', { text })]);
  btn.prepend(icon);
  return btn;
}

/** Less frequent settings behind "More": icon + text label, so nothing is guessed from a glyph. */
export function moreMenu(snap: Snapshot, state: HeaderState, a: Actions): HTMLElement {
  return h('div', { class: 'menu', role: 'group', label: 'More options' }, [
    menuItem(state.muted ? icons.soundOn() : icons.soundOff(), state.muted ? 'Unmute sounds' : 'Mute sounds', a.toggleMuted),
    menuItem(THEME_ICON[snap.theme](), themeButtonLabel(snap.theme), a.cycleTheme),
    menuItem(icons.history(), 'History', a.openHistory),
    h('div', { class: 'menu-sep', role: 'separator' }),
    menuItem(icons.power(), 'Quit meetUp…', a.askQuit, 'danger'),
  ]);
}

/** Second step of quitting: explicit confirmation inside the widget. */
export function quitConfirm(snap: Snapshot, a: Actions): HTMLElement {
  const waiting = snap.sessions.filter((s) => s.pending).length;
  const note =
    waiting > 0
      ? `${waiting} agent${waiting === 1 ? ' is' : 's are'} waiting on you here — ${waiting === 1 ? 'it' : 'they'} will ask in VS Code instead.`
      : 'Your agents keep running; meetUp just stops watching them.';
  return h('div', { class: 'confirm', role: 'alertdialog', label: 'Quit meetUp?' }, [
    h('div', { class: 'q', text: 'Quit meetUp completely?' }),
    h('div', { class: 'status', text: note }),
    h('div', { class: 'btns' }, [
      h('button', { class: 'btn danger', text: 'Quit meetUp', label: 'Confirm quit meetUp', onClick: a.quit }),
      h('button', { class: 'btn', text: 'Cancel', label: 'Cancel quit', onClick: a.cancelQuit }),
      h('button', { class: 'handoff', text: `Just hide (${words.shortcut})`, onClick: a.hide }),
    ]),
  ]);
}

const CONTRACT_WHAT: Readonly<Record<ContractFailure['kind'], string>> = {
  permission: 'an Allow/Deny',
  answer: 'an answer',
  reply: 'a reply',
};

/** Shown once Claude Code has ignored something meetUp sent back. */
export function contractBanner(failures: readonly ContractFailure[], a: Actions): HTMLElement | null {
  if (failures.length === 0) return null;
  const what = failures.map((f) => CONTRACT_WHAT[f.kind]).join(', ');
  return h('div', { class: 'banner', role: 'alert' }, [
    h('div', { text: `Claude Code ignored ${what} sent from meetUp. Its hook format may have changed in an update — answer in VS Code until meetUp is updated.` }),
    h('div', { class: 'btns' }, [h('button', { class: 'btn', text: 'OK', label: 'Dismiss hook warning', onClick: a.clearContractWarning })]),
  ]);
}

export function listView(snap: Snapshot, state: HeaderState, a: Actions): HTMLElement[] {
  const out: HTMLElement[] = [header(snap, state, a)];
  if (state.menuOpen) {
    const menu = moreMenu(snap, state, a);
    menu.id = MENU_ID;
    out.push(menu);
  }
  if (state.confirmQuit) out.push(quitConfirm(snap, a));
  if (!snap.serverOk) {
    out.push(h('div', { class: 'banner', role: 'alert', text: `Ports ${snap.portRange} are all busy, so meetUp can’t hear agents. Free one (or set MEETUP_PORT) and restart meetUp.` }));
  }
  const setup = setupCard(snap.hooks, a);
  if (setup) out.push(setup);
  const contract = contractBanner(snap.contract, a);
  if (contract) out.push(contract);
  if (state.collapsed) {
    // Collapsed hides the list, but never a prompt that is waiting on the user.
    const waiting = snap.sessions.filter((s) => s.pending);
    if (waiting.length > 0) out.push(h('div', { class: 'list' }, waiting.map((s) => row(s, a))));
    return out;
  }
  if (snap.sessions.length === 0) {
    out.push(h('div', { class: 'empty' }, [avatar(0, 'ended'), h('span', { text: 'No agents running. Start Claude Code and they’ll show up here.' })]));
    return out;
  }
  // A filter box once the list is long (or while a filter is set, so it can always be cleared).
  if (snap.sessions.length >= FILTER_MIN_SESSIONS || state.filter) out.push(filterBox(a));
  const shown = filterSessions(snap.sessions, state.filter);
  if (shown.length === 0) {
    out.push(
      h('div', { class: 'empty' }, [
        h('span', { text: `No agents match “${state.filter.trim()}”.` }),
        h('button', { class: 'btn small', text: 'Clear filter', onClick: a.clearFilter }),
      ]),
    );
    return out;
  }
  out.push(sessionList(shown, state, a));
  return out;
}
