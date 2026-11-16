import type { ContractFailure, SessionView, Snapshot } from '../../shared/types';
import { avatar, avatarFor } from '../avatar';
import { h, iconButton } from '../dom';
import { icons } from '../icons';
import { words } from '../platform';
import { helperLines } from './helpers';
import { modelChip } from './modelChip';
import { promptCard } from './prompt';
import { setupCard } from './setup';
import type { Actions, HeaderState } from './types';

// Collapsed pill + list of agent rows (the reel's main view).

export function header(snap: Snapshot, state: HeaderState, a: Actions): HTMLElement {
  const active = snap.sessions.filter((s) => s.phase !== 'ended');
  const live = active.some((s) => s.phase === 'working' || s.phase === 'needs-you');
  return h('div', { class: 'header' }, [
    h('span', { class: `dot ${live ? 'live' : active.length ? '' : 'idle'}` }),
    h('span', { class: 'name', text: 'meetUp' }),
    h('span', { class: 'count', text: String(active.length) }),
    h('span', { class: 'spacer' }),
    h('div', { class: 'actions' }, [
      iconButton(state.muted ? icons.soundOff() : icons.soundOn(), state.muted ? 'Unmute' : 'Mute', a.toggleMuted),
      iconButton(state.collapsed ? icons.chevronDown() : icons.chevronUp(), state.collapsed ? 'Expand' : 'Collapse', a.toggleCollapsed),
      iconButton(icons.close(), 'Quit meetUp', a.askQuit),
    ]),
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

export function progressBlock(s: SessionView): HTMLElement[] {
  const hasTasks = s.progressTotal > 0;
  const label = hasTasks ? `${s.progressDone}/${s.progressTotal} ${s.progressLabel}`.trim() : s.phase === 'working' ? 'Working' : '';
  const bar = h('div', { class: `bar ${!hasTasks && s.phase === 'working' ? 'indeterminate' : ''}` }, [h('i')]);
  const fill = bar.firstElementChild as HTMLElement;
  if (hasTasks) fill.style.setProperty('width', `${Math.round((s.progressDone / s.progressTotal) * 100)}%`);
  else if (s.phase === 'done') fill.style.setProperty('width', '100%');
  else if (s.phase !== 'working') fill.style.setProperty('width', '0%');
  return [label ? h('div', { class: `progress-label ${hasTasks ? '' : 'muted'}`, text: label }) : null, bar].filter(
    (n): n is HTMLElement => n !== null,
  );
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

/**
 * One agent. The whole card is clickable with a mouse, but for keyboard and
 * screen-reader users the title is the "open" button, so the ↗ / ✕ buttons
 * are siblings of it rather than buttons nested inside a button.
 */
function row(s: SessionView, a: Actions): HTMLElement {
  const name = `${s.project} · ${s.title}`;
  return h('div', { class: `row ${s.phase}`, onClick: () => a.open(s.id) }, [
    avatarFor(s),
    h('div', { class: 'body' }, [
      h('div', { class: 'title-line' }, [
        h('button', { class: 'title', text: name, label: `Open ${name}`, onClick: () => a.open(s.id) }),
        modelChip(s.model),
      ]),
      h('div', { class: `status ${s.statusHighlight ? 'hl' : ''}`, text: s.status }),
      ...progressBlock(s),
      helperLines(s),
      promptCard(s, a),
    ]),
    h('div', { class: 'side' }, [
      s.canJump ? iconButton(icons.jump(), `Jump to ${name}`, () => a.jump(s.id)) : null,
      iconButton(icons.close(), `Cross off ${name}`, () => a.dismiss(s.id)),
    ]),
  ]);
}

export function listView(snap: Snapshot, state: HeaderState, a: Actions): HTMLElement[] {
  const out: HTMLElement[] = [header(snap, state, a)];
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
  out.push(h('div', { class: 'list' }, snap.sessions.map((s) => row(s, a))));
  return out;
}
