import { modelLabel } from '../../shared/modelLabel';
import type { SessionStats } from '../../shared/sessionStats';
import { h } from '../dom';

// Small colour-coded pill naming the model a session runs on. Colour follows
// the family so a glance tells Opus from Sonnet; the tooltip has the raw id.

/** Fast mode adds ⚡; effort and thinking go in the tooltip. */
export function modelChip(model: string | null, stats: SessionStats | null = null): HTMLElement | null {
  if (!model) return null;
  const m = modelLabel(model);
  const fast = stats?.fastMode === true;
  const extra = [stats?.effort ? `${stats.effort} effort` : null, fast ? 'fast mode' : null].filter(Boolean).join(', ');
  const title = `Model: ${m.id}${extra ? ` · ${extra}` : ''}`;
  return h('span', { class: `model-chip ${m.family}`, title, label: `Model ${m.short}${extra ? `, ${extra}` : ''}` }, [
    h('i', { class: 'model-dot' }),
    fast ? `${m.short} ⚡` : m.short,
  ]);
}
