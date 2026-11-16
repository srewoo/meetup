import type { Step } from '../../shared/types';
import { h } from '../dom';
import { icons } from '../icons';

// Checklist of steps with done / running / failed / pending marks.

function mark(step: Step): HTMLElement {
  const el = h('span', { class: 'mark' });
  if (step.status === 'running') el.append(h('span', { class: 'spinner' }));
  else if (step.status === 'done') el.append(icons.check());
  else if (step.status === 'failed') el.append(icons.cross());
  else el.append(icons.circle());
  return el;
}

export function stepList(steps: readonly Step[]): HTMLElement {
  return h(
    'ul',
    { class: 'steps' },
    steps.map((st) => h('li', { class: st.status }, [mark(st), h('span', { class: 'label', text: st.label })])),
  );
}
