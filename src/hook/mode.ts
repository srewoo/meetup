import { BLOCKING } from '../shared/brokerReply';
import type { HostInfo } from '../shared/hookEvent';

// Decides how hook.js handles an event: fire-and-forget, or hold for the user.

export type Mode = 'event' | 'permission' | 'question' | 'reply';

/** Scripted / SDK runs (`claude -p` reports "sdk-cli") must never be held. */
export function isInteractive(host: HostInfo): boolean {
  return !(host.entrypoint ?? '').startsWith('sdk');
}

export function modeFor(payload: Record<string, unknown>, host: HostInfo): Mode {
  const event = payload.hook_event_name;
  const tool = payload.tool_name;
  if (event === 'PreToolUse' && tool === BLOCKING.question) return 'question';
  // AskUserQuestion is already handled in PreToolUse; don't hold it twice.
  if (event === BLOCKING.permission && tool !== BLOCKING.question) return 'permission';
  if (event === BLOCKING.reply && !payload.agent_id && isInteractive(host)) return 'reply';
  return 'event';
}
