import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { modelChip } from '../src/renderer/views/modelChip';
import { toStats } from '../src/shared/sessionStats';

// The suite runs in Node (no DOM). A minimal element stub covers exactly the
// surface dom.ts's h() touches, so the real modelChip + h() code runs.

class FakeElement {
  className = '';
  title = '';
  textContent: string | null = null;
  readonly attrs = new Map<string, string>();
  readonly children: (FakeElement | { text: string })[] = [];
  constructor(readonly tagName: string) {}
  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }
  addEventListener(): void {
    /* clicks are not exercised here */
  }
  append(child: FakeElement | { text: string }): void {
    this.children.push(child);
  }
}

beforeEach(() => {
  vi.stubGlobal('document', {
    createElement: (tag: string) => new FakeElement(tag),
    createTextNode: (text: string) => ({ text }),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('modelChip', () => {
  it('renders nothing until the model is known', () => {
    expect(modelChip(null)).toBeNull();
    expect(modelChip('')).toBeNull();
  });

  it('shows the short name, tinted by family, with the raw id in the tooltip', () => {
    const chip = modelChip('claude-opus-5-5') as unknown as FakeElement;
    expect(chip.tagName).toBe('span');
    expect(chip.className).toBe('model-chip opus');
    expect(chip.title).toBe('Model: claude-opus-5-5');
    expect(chip.attrs.get('aria-label')).toBe('Model Opus 5.5');
    expect(chip.children[1]).toEqual({ text: 'Opus 5.5' });
    expect((chip.children[0] as FakeElement).className).toBe('model-dot');
  });

  it('distinguishes families so Sonnet and Haiku get their own colour', () => {
    expect((modelChip('claude-sonnet-5-5') as unknown as FakeElement).className).toBe('model-chip sonnet');
    expect((modelChip('claude-haiku-5-5') as unknown as FakeElement).className).toBe('model-chip haiku');
  });

  it('marks fast mode with ⚡ and puts effort in the tooltip', () => {
    const chip = modelChip('claude-opus-5-5', toStats({ effort: 'high', fast_mode: true })) as unknown as FakeElement;
    expect(chip.children[1]).toEqual({ text: 'Opus 5.5 ⚡' });
    expect(chip.title).toBe('Model: claude-opus-5-5 · high effort, fast mode');
    expect(chip.attrs.get('aria-label')).toBe('Model Opus 5.5, high effort, fast mode');
  });
});
