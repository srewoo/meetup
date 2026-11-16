import type { SessionView } from '../../shared/types';
import { avatarFor } from '../avatar';
import { h, iconButton } from '../dom';
import { icons } from '../icons';
import { helperSection } from './helpers';
import { modelChip } from './modelChip';
import { progressBlock } from './list';
import { promptCard } from './prompt';
import { stepList } from './steps';
import type { Actions } from './types';

// Step-by-step view of one agent: helpers, checklist, latest terminal command.

function terminal(s: SessionView): HTMLElement | null {
  if (!s.terminal) return null;
  return h('div', { class: 'terminal' }, [
    h('div', { class: 'tlabel', text: '▣ Terminal' }),
    h('div', { class: 'cmd' }, [h('b', { text: '$ ' }), s.terminal.command]),
    h('div', { class: 'out', text: s.terminal.output }),
  ]);
}

export function detailView(s: SessionView, a: Actions): HTMLElement[] {
  const head = h('div', { class: 'header' }, [
    iconButton(icons.back(), 'Back to all agents', a.back, 'back-btn'),
    h('span', { class: 'name', text: s.project }),
    modelChip(s.model),
    h('span', { class: 'spacer' }),
    h('div', { class: 'actions' }, [
      s.canJump ? iconButton(icons.jump(), 'Jump to this agent', () => a.jump(s.id)) : null,
      iconButton(icons.close(), 'Cross off this session', () => {
        a.dismiss(s.id);
        a.back();
      }),
    ]),
  ]);

  const steps = s.steps.length ? stepList(s.steps) : h('div', { class: 'status', text: 'No steps yet.' });

  const body = h('div', { class: 'detail' }, [
    h('div', { class: 'hero' }, [
      avatarFor(s, true),
      h('div', { class: 'body' }, [
        h('div', { class: 'title', text: s.title }),
        h('div', { class: `status ${s.statusHighlight ? 'hl' : ''}`, text: s.status }),
        ...progressBlock(s),
      ]),
    ]),
    promptCard(s, a),
    helperSection(s),
    steps,
    terminal(s),
  ]);
  return [head, body];
}
