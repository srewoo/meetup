import type { HooksState } from '../../shared/types';
import { h } from '../dom';
import { words } from '../platform';
import type { Actions } from './types';

// First-run / not-connected card. Explains exactly what Connect changes before
// the user agrees to it.

interface Copy {
  readonly title: string;
  readonly body: string;
  readonly button: string | null;
  /** Connect even though the check behind this state failed. */
  readonly force?: boolean;
}

const COPY: Readonly<Record<Exclude<HooksState, 'connected'>, Copy>> = {
  disconnected: {
    title: 'Connect meetUp to Claude Code',
    body: `Adds meetUp hooks to ${words.settingsFile} (a backup is saved first) and starts meetUp at login. Your status line keeps working; meetUp only reads its usage limits. Disconnect anytime from ${words.trayItem}.`,
    button: 'Connect',
  },
  'needs-git-bash': {
    title: 'Install Git for Windows first',
    body: 'Claude Code runs hooks in Git Bash on Windows, and meetUp couldn’t find it. Install Git for Windows (git-scm.com), then click Connect. If Git is installed somewhere unusual, set CLAUDE_CODE_GIT_BASH_PATH or connect anyway.',
    button: 'Connect anyway',
    force: true,
  },
  outdated: {
    title: 'Reconnect meetUp',
    body: 'Your Claude Code hooks point to an older copy or version of meetUp. Reconnect to update them and show your usage limits. Your status line keeps working.',
    button: 'Reconnect',
  },
  'needs-move': {
    title: 'Move meetUp to Applications',
    body: 'Drag meetUp into your Applications folder, then open it from there to connect.',
    button: null,
  },
  error: {
    title: 'Can’t read Claude Code settings',
    body: `${words.settingsFile} isn’t valid JSON, so meetUp won’t touch it. Fix the file, then reopen meetUp.`,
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
          h('button', { class: 'btn primary', text: copy.button, onClick: () => a.connect(copy.force === true) }),
          h('span', { class: 'hint', text: 'Then restart open Claude Code sessions.' }),
        ])
      : null,
  ]);
}
