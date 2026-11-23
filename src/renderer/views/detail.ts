import type { DenialView, SessionView } from '../../shared/types';
import { avatarFor } from '../avatar';
import { h, iconButton } from '../dom';
import { icons } from '../icons';
import { helperSection } from './helpers';
import { modeBadge, statsBlock } from './facts';
import { statusRow } from './meta';
import { modelChip } from './modelChip';
import { pinButton, progressBlock } from './row';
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

/** Refused calls, each as the allow rule that would let it through, with a Copy button. */
function denialSection(s: SessionView, a: Actions): HTMLElement | null {
  if (s.denials.length === 0) return null;
  const item = (d: DenialView): HTMLElement => {
    const copy = h('button', { class: 'btn small', text: 'Copy', label: `Copy allow rule ${d.rule}` });
    copy.addEventListener('click', (e) => {
      e.stopPropagation();
      a.copyRule(s.id, d.rule);
      copy.textContent = 'Copied';
      setTimeout(() => (copy.textContent = 'Copy'), 1500);
    });
    return h('li', {}, [h('code', { text: d.rule }), h('span', { class: 'n', text: `×${d.count}` }), copy]);
  };
  return h('div', { class: 'denials' }, [
    h('div', { class: 'tlabel', text: `⊘ Blocked by permissions · ${s.blocked}` }),
    h('ul', {}, s.denials.map(item)),
    h('div', { class: 'hint', text: 'Add a rule to "permissions.allow" in .claude/settings.json so the agent stops getting refused.' }),
  ]);
}

export function detailView(s: SessionView, a: Actions): HTMLElement[] {
  const head = h('div', { class: 'header' }, [
    iconButton(icons.back(), 'Back to all agents', a.back, 'back-btn'),
    h('span', { class: 'name', text: s.project }),
    modelChip(s.model, s.stats),
    modeBadge(s.permissionMode),
    h('span', { class: 'spacer' }),
    h('div', { class: 'actions' }, [
      s.canJump ? iconButton(icons.jump(), 'Jump to this agent', () => a.jump(s.id)) : null,
      pinButton(s, a, 'this agent'),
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
        statusRow(s),
        ...progressBlock(s),
      ]),
    ]),
    promptCard(s, a),
    statsBlock(s, a),
    denialSection(s, a),
    helperSection(s),
    steps,
    terminal(s),
  ]);
  return [head, body];
}
