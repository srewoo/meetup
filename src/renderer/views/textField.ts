import { h } from '../dom';
import type { Actions } from './types';

// Single-line text input whose value lives in the controller's draft store,
// so it survives the widget re-rendering while the user types. `data-key`
// lets app.ts restore focus and caret after each render.

export interface TextFieldOptions {
  readonly key: string;
  readonly placeholder: string;
  readonly label: string;
  readonly maxLength: number;
  /** Called on Enter with the trimmed text (only if non-empty). */
  readonly onEnter?: (text: string) => void;
}

export function textField(a: Actions, o: TextFieldOptions): HTMLInputElement {
  const input = h('input', { class: 'field', label: o.label }) as HTMLInputElement;
  input.type = 'text';
  input.placeholder = o.placeholder;
  input.maxLength = o.maxLength;
  input.value = a.draft(o.key);
  input.dataset.key = o.key;
  input.spellcheck = true;
  input.autocomplete = 'off';
  input.addEventListener('click', (e) => e.stopPropagation()); // don't open the row
  input.addEventListener('input', () => a.setDraft(o.key, input.value));
  input.addEventListener('keydown', (e) => {
    e.stopPropagation(); // Esc etc. belong to the field while typing
    if (e.key === 'Enter' && !e.isComposing && o.onEnter) {
      const text = input.value.trim();
      if (text) o.onEnter(text);
    }
    if (e.key === 'Escape') input.blur();
  });
  return input;
}
