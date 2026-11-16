import type { HookPayload } from '../shared/hookEvent';
import type { ContractKind } from '../shared/types';

// Detects when Claude Code ignores what meetUp sent back. The hook output
// contract (decision.behavior, updatedInput.answers, Stop block reason) is not
// versioned; an upgrade can silently stop honouring it. After every decision
// we expect a specific follow-up event within a short window:
//
//   permission  any event for the session (the tool ran or Claude moved on).
//               A Notification "permission_prompt" means VS Code showed its own
//               dialog instead → our decision was ignored.
//   answer      PostToolUse for AskUserQuestion, or any later tool event.
//   reply       any working event (a blocked Stop makes Claude continue).
//
// For answer/reply, an idle/permission Notification or the timeout means the
// session is just sitting there → ignored. For permission, the timeout is
// silent: a long-running tool is normal.

export interface ContractWindows {
  readonly permission: number;
  readonly answer: number;
  readonly reply: number;
}

export const DEFAULT_WINDOWS: ContractWindows = { permission: 15_000, answer: 20_000, reply: 45_000 };

interface Expectation {
  readonly kind: ContractKind;
  readonly timer: ReturnType<typeof setTimeout>;
}

type Verdict = 'ok' | 'ignored' | 'pending';

function judge(kind: ContractKind, p: HookPayload): Verdict {
  if (p.hook_event_name === 'Notification') {
    if (p.notification_type === 'permission_prompt') return 'ignored';
    if (p.notification_type === 'idle_prompt') return kind === 'permission' ? 'pending' : 'ignored';
    return 'pending';
  }
  return 'ok';
}

export class ContractWatch {
  private readonly expectations = new Map<string, Expectation>();

  constructor(
    private readonly onIgnored: (sessionId: string, kind: ContractKind) => void,
    private readonly windows: ContractWindows = DEFAULT_WINDOWS,
  ) {}

  /** Call right after a decision of this kind was sent to the session's hook. */
  expect(sessionId: string, kind: ContractKind): void {
    this.clear(sessionId);
    const timer = setTimeout(() => {
      this.expectations.delete(sessionId);
      if (kind !== 'permission') this.onIgnored(sessionId, kind);
    }, this.windows[kind]);
    this.expectations.set(sessionId, { kind, timer });
  }

  /** Feed every hook event here; resolves or fails the session's expectation. */
  onEvent(p: HookPayload): void {
    const e = this.expectations.get(p.session_id);
    if (!e) return;
    const verdict = judge(e.kind, p);
    if (verdict === 'pending') return;
    this.clear(p.session_id);
    if (verdict === 'ignored') this.onIgnored(p.session_id, e.kind);
  }

  clear(sessionId: string): void {
    const e = this.expectations.get(sessionId);
    if (!e) return;
    clearTimeout(e.timer);
    this.expectations.delete(sessionId);
  }

  dispose(): void {
    for (const id of [...this.expectations.keys()]) this.clear(id);
  }
}
