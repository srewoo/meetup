// Named imports (not `z`) so esbuild can tree-shake the rest of zod out of hook.js.
import { array, enum as zEnum, maxLength, optional, record, strictObject, string, unknown, type infer as Infer } from 'zod/mini';

// What the server returns to hook.js for a blocking prompt. Kept apart from
// hookEvent.ts and written with zod/mini on purpose: hook.js runs on every
// Claude Code tool call, and bundling the full zod plus every hook schema
// made it ~6× larger and ~10 ms slower to start.

export const brokerReplySchema = strictObject({
  resolution: zEnum(['allow', 'deny', 'answer', 'reply', 'handoff']),
  answers: optional(record(string(), string())),
  /** deny: optional instruction for Claude. reply: the user's message. */
  message: optional(string().check(maxLength(8000))),
  /** allow: permission updates to apply as well ("always allow"); built and validated by the app. */
  permissions: optional(array(record(string(), unknown())).check(maxLength(20))),
});

export type BrokerReply = Infer<typeof brokerReplySchema>;

/** Hook events / tools that meetUp holds until the user decides. */
export const BLOCKING = {
  permission: 'PermissionRequest',
  question: 'AskUserQuestion',
  reply: 'Stop',
} as const;
