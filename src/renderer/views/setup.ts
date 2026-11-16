import type { HooksState } from '../../shared/types';
import { h } from '../dom';
import type { Actions } from './types';

// First-run / not-connected card. Explains exactly what Connect changes before
// the user agrees to it.

const COPY: Readonly<Record<Exclude<HooksState, 'connected'>, { title: string; body: string; button: string | null }>> = {
  disconnected: {
    title: 'Connect meetUp to Claude Code',
    body: 'Adds meetUp hooks to ~/.claude/settings.json (a backup is saved first) and starts meetUp at login. Disconnect anytime from the ◉ menu-bar item.',
    button: 'Connect',
  },
  outdated: {
    title: 'Reconnect meetUp',
    body: 'Your Claude Code hooks point to an older copy of meetUp. Reconnect to use this one.',
    button: 'Reconnect',
  },
  'needs-move': {
    title: 'Move meetUp to Applications',
    body: 'Drag meetUp into your Applications folder, then open it from there to connect.',
    button: null,
  },
  error: {
    title: 'Can’t read Claude Code settings',
    body: '~/.claude/settings.json isn’t valid JSON, so meetUp won’t touch it. Fix the file, then reopen meetUp.',
    button: null,
  },
};

export function setupCard(state: HooksState, a: Actions): HTMLElement | null {
  if (state === 'connected') return null;
  const copy = COPY[state] as (typeof COPY)[keyof typeof COPY] | undefined;
  if (!copy) return null; // unknown state: never let the card break rendering
  return h('div', { class: 'setup' }, [
    h('div', { class: 'q', text: copy.title }),
    h('div', { class: 'status', text: copy.body }),
    copy.button
      ? h('div', { class: 'btns' }, [
          h('button', { class: 'btn primary', text: copy.button, onClick: a.connect }),
          h('span', { class: 'hint', text: 'Then restart open Claude Code sessions.' }),
        ])
      : null,
  ]);
}
