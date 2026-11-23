import { z } from 'zod';

// Validates what hook.js forwards to the app. The outer envelope is ours and is
// strict. The inner Claude Code payload uses passthrough() on purpose: Claude
// Code adds fields between versions, and rejecting unknown fields there would
// silently break the widget on every upgrade. We only read the fields below.

const id = z.string().min(1).max(200);
const shortText = z.string().max(20_000);

export const hookPayloadSchema = z
  .object({
    session_id: id,
    hook_event_name: z.string().min(1).max(64),
    cwd: z.string().max(4096).optional(),
    transcript_path: z.string().max(4096).optional(),
    session_title: z.string().max(500).optional(),
    prompt: shortText.optional(),
    tool_name: z.string().max(200).optional(),
    tool_input: z.unknown().optional(),
    tool_response: z.unknown().optional(),
    tool_use_id: z.string().max(200).optional(),
    message: shortText.optional(),
    notification_type: z.string().max(64).optional(),
    // SessionEnd: why it ended. PermissionDenied: the classifier's reason (can be a sentence).
    reason: z.string().max(2000).optional(),
    source: z.string().max(64).optional(),
    // Present on every event fired from inside a subagent, and on
    // SubagentStart / SubagentStop (verified against Claude Code 2.1.323).
    agent_id: z.string().max(200).optional(),
    agent_type: z.string().max(200).optional(),
    // Stop: what the agent last said, and whether a Stop hook already made it continue.
    last_assistant_message: z.string().max(200_000).optional(),
    stop_hook_active: z.boolean().optional(),
    // SessionStart carries the model on recent Claude Code versions. Shape is
    // not guaranteed (string or object), so it is never allowed to fail
    // validation; Session normalises it.
    model: z.unknown().optional(),
    // Common to every event: default | plan | acceptEdits | auto | dontAsk | bypassPermissions.
    permission_mode: z.string().max(64).optional(),
    // StopFailure: a short code (rate_limit, billing_error, …). PostToolUseFailure:
    // the full error text Claude saw ("Exit code 1\n…"), so it must not be capped
    // like a code — a tight cap made the server reject most real failures.
    error: shortText.optional(),
    error_details: z.string().max(2000).optional(),
    // PreCompact / PostCompact: "manual" or "auto".
    trigger: z.string().max(32).optional(),
    // PostModelSwitch: model id switched to (normalised like `model`).
    to_model: z.unknown().optional(),
  })
  .passthrough();

export type HookPayload = z.infer<typeof hookPayloadSchema>;

export const hostSchema = z
  .object({
    termProgram: z.string().max(100).optional(),
    entrypoint: z.string().max(100).optional(),
    bundleId: z.string().max(200).optional(),
    /** Session's terminal device, e.g. "ttys005" (absent for GUI hosts). */
    tty: z.string().regex(/^ttys\d{1,4}$/).optional(),
  })
  .strict();

export type HostInfo = z.infer<typeof hostSchema>;

export const envelopeSchema = z
  .object({
    payload: hookPayloadSchema,
    host: hostSchema,
  })
  .strict();

export type Envelope = z.infer<typeof envelopeSchema>;

const questionOptionSchema = z.object({
  label: z.string().max(500),
  description: z.string().max(2000).default(''),
});

export const askQuestionInputSchema = z.object({
  questions: z
    .array(
      z.object({
        question: z.string().max(2000),
        header: z.string().max(100).default(''),
        multiSelect: z.boolean().default(false),
        options: z.array(questionOptionSchema).max(10),
      }),
    )
    .min(1)
    .max(10),
});

export type AskQuestionInput = z.infer<typeof askQuestionInputSchema>;

/** Response body the server returns to hook.js for blocking prompts. */
export const brokerReplySchema = z
  .object({
    resolution: z.enum(['allow', 'deny', 'answer', 'reply', 'handoff']),
    answers: z.record(z.string()).optional(),
    /** deny: optional instruction for Claude. reply: the user's message. */
    message: z.string().max(8000).optional(),
  })
  .strict();

export type BrokerReply = z.infer<typeof brokerReplySchema>;

export const BLOCKING = {
  permission: 'PermissionRequest',
  question: 'AskUserQuestion',
  reply: 'Stop',
} as const;
