// Turns a raw Claude model id into what the widget shows.
//   claude-opus-5-5            → Opus 5.5
//   claude-sonnet-4-5-20250929 → Sonnet 4.5
//   claude-fable-5-1[1m]       → Fable 5.1 · 1M
//   us.anthropic.claude-haiku-4-5-v1:0 → Haiku 4.5
// Unknown ids fall back to a clipped raw id with the neutral family.

export type ModelFamily = 'fable' | 'opus' | 'sonnet' | 'haiku' | 'other';

export interface ModelLabel {
  readonly family: ModelFamily;
  /** Short chip text, e.g. "Opus 5.5". */
  readonly short: string;
  /** Raw id, for the tooltip. */
  readonly id: string;
}

const FAMILIES: readonly ModelFamily[] = ['fable', 'opus', 'sonnet', 'haiku'];

export function modelLabel(id: string): ModelLabel {
  const raw = id.trim();
  const longContext = /\[1m\]/i.test(raw);
  const base = raw.replace(/\[[^\]]*\]/g, '').toLowerCase();
  const m = /claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?=-|$|@|:)/.exec(base);
  const family = m && FAMILIES.includes(m[1] as ModelFamily) ? (m[1] as ModelFamily) : null;
  if (!m || !family) {
    return { family: 'other', short: raw.length > 18 ? `${raw.slice(0, 17)}…` : raw, id: raw };
  }
  const name = family.charAt(0).toUpperCase() + family.slice(1);
  const version = m[3] ? `${m[2]}.${m[3]}` : m[2];
  return { family, short: `${name} ${version}${longContext ? ' · 1M' : ''}`, id: raw };
}
