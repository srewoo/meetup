import type { HelperView, SessionView } from '../../shared/types';
import { avatar } from '../avatar';
import { h } from '../dom';
import { stepList } from './steps';

// Subagents ("helpers") shown as mini robots under their parent agent.

const ROW_LIMIT = 4;

function miniRobot(helper: HelperView): SVGElement {
  return avatar(helper.colorIndex, helper.phase === 'working' ? 'working' : 'done', { mini: true });
}

function line(helper: HelperView): HTMLElement {
  return h('div', { class: `helper ${helper.phase}`, title: helper.label }, [
    miniRobot(helper),
    h('span', { class: 'htype', text: helper.agentType }),
    h('span', { class: 'hstatus', text: helper.phase === 'done' ? `✓ ${helper.label}` : helper.status }),
  ]);
}

/** Compact list for the agent row (first few helpers + "+N more"). */
export function helperLines(s: SessionView): HTMLElement | null {
  if (s.helpers.length === 0) return null;
  const shown = s.helpers.slice(0, ROW_LIMIT).map(line);
  const more = s.helpers.length - ROW_LIMIT;
  return h('div', { class: 'helpers' }, [...shown, more > 0 ? h('div', { class: 'helper more', text: `+${more} more` }) : null]);
}

/** Full section for the detail view: each helper with its own steps. */
export function helperSection(s: SessionView): HTMLElement | null {
  if (s.helpers.length === 0) return null;
  return h(
    'div',
    { class: 'helper-section' },
    s.helpers.map((helper) =>
      h('div', { class: 'helper-block' }, [
        h('div', { class: 'helper-head' }, [
          miniRobot(helper),
          h('span', { class: 'htype', text: helper.agentType }),
          h('span', { class: 'hlabel', text: helper.label }),
        ]),
        h('div', { class: `status ${helper.phase === 'done' ? '' : 'hl'}`, text: helper.status }),
        helper.steps.length > 0 ? stepList(helper.steps) : null,
      ]),
    ),
  );
}
