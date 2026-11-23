import type { HelperView, SessionView } from '../../shared/types';
import { avatar } from '../avatar';
import { h } from '../dom';
import { stepList } from './steps';

// Subagents ("helpers"): shown only on the parent agent's detail screen.
// The main list keeps just the "N/M helpers done" progress line.

function miniRobot(helper: HelperView): SVGElement {
  return avatar(helper.colorIndex, helper.phase === 'working' ? 'working' : 'done', { mini: true });
}

/** Full section for the detail view: each helper with its own steps. */
export function helperSection(s: SessionView): HTMLElement | null {
  if (s.helpers.length === 0) return null;
  return h(
    'div',
    { class: 'helper-section' },
    s.helpers.map((helper) =>
      h('div', { class: `helper-block ${helper.failed ? 'failed' : ''}` }, [
        h('div', { class: 'helper-head' }, [
          miniRobot(helper),
          h('span', { class: 'htype', text: helper.agentType }),
          h('span', { class: 'hlabel', text: helper.label }),
        ]),
        h('div', { class: `status ${helper.failed ? 'bad' : helper.phase === 'done' ? '' : 'hl'}`, text: helper.status }),
        helper.steps.length > 0 ? stepList(helper.steps) : null,
      ]),
    ),
  );
}
