import { modelLabel } from '../../shared/modelLabel';
import { h } from '../dom';

// Small colour-coded pill naming the model a session runs on. Colour follows
// the family so a glance tells Opus from Sonnet; the tooltip has the raw id.

export function modelChip(model: string | null): HTMLElement | null {
  if (!model) return null;
  const m = modelLabel(model);
  return h('span', { class: `model-chip ${m.family}`, title: `Model: ${m.id}`, label: `Model ${m.short}` }, [
    h('i', { class: 'model-dot' }),
    m.short,
  ]);
}
