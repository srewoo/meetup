import { z } from 'zod';

// "Always allow" for a held permission. Claude Code sends its own suggested
// rule with the request (permission_suggestions, the same one its dialog
// offers as "don't ask again"); meetUp only ever echoes one of those back as
// updatedPermissions. It never invents a rule: when Claude Code suggests
// nothing, the widget offers no "always" button for that call.
// Docs: https://code.claude.com/docs/en/hooks#permission-update-entries

const ruleSchema = z.object({
  toolName: z.string().regex(/^[A-Za-z0-9_.-]{1,200}$/),
  ruleContent: z.string().min(1).max(2000).optional(),
});

/** Only "add an allow rule" entries; unknown fields are dropped, so exactly this shape is echoed back. */
const addAllowRules = z.object({
  type: z.literal('addRules'),
  rules: z.array(ruleSchema).min(1).max(20),
  behavior: z.literal('allow'),
  destination: z.enum(['session', 'localSettings', 'projectSettings', 'userSettings']),
});

export type PermissionUpdate = z.infer<typeof addAllowRules>;

export interface AlwaysAllow {
  /** What goes back to Claude Code as updatedPermissions. */
  readonly updates: readonly PermissionUpdate[];
  /** The rule(s) as the user would write them, e.g. "Bash(npm run *)". */
  readonly rule: string;
  /** True when the rule is saved to the project's .claude/settings.local.json; false = this session only. */
  readonly saved: boolean;
}

const MAX_LABEL = 160;

function ruleText(u: PermissionUpdate): string {
  return u.rules.map((r) => (r.ruleContent ? `${r.toolName}(${r.ruleContent})` : r.toolName)).join(', ');
}

/**
 * The suggestion to offer: one saved for this project on this machine if
 * Claude Code offers that, else one for this session. Shared or user-wide
 * settings are never written from a one-click button.
 */
export function alwaysAllowFrom(suggestions: unknown): AlwaysAllow | null {
  if (!Array.isArray(suggestions)) return null;
  const valid = suggestions.slice(0, 20).flatMap((s) => {
    const parsed = addAllowRules.safeParse(s);
    return parsed.success ? [parsed.data] : [];
  });
  for (const destination of ['localSettings', 'session'] as const) {
    const updates = valid.filter((u) => u.destination === destination);
    if (updates.length === 0) continue;
    const text = updates.map(ruleText).join(', ');
    return { updates, rule: text.length > MAX_LABEL ? `${text.slice(0, MAX_LABEL - 1)}…` : text, saved: destination === 'localSettings' };
  }
  return null;
}
