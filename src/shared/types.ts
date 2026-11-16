// Shared view-model types. The main process owns the state; the renderer only
// ever receives these read-only snapshots over IPC.

export type StepStatus = 'pending' | 'running' | 'done' | 'failed';

export interface Step {
  readonly id: string;
  readonly label: string;
  readonly status: StepStatus;
  readonly at: number;
}

export interface TaskItem {
  readonly id: string;
  readonly subject: string;
  readonly activeForm: string;
  readonly status: 'pending' | 'in_progress' | 'completed';
}

export interface TerminalLine {
  readonly command: string;
  readonly output: string;
}

export interface QuestionOption {
  readonly label: string;
  readonly description: string;
}

export interface Question {
  readonly question: string;
  readonly header: string;
  readonly multiSelect: boolean;
  readonly options: readonly QuestionOption[];
}

export type PendingPrompt =
  | {
      readonly kind: 'permission';
      readonly id: string;
      readonly toolName: string;
      readonly summary: string;
      readonly expiresAt: number;
    }
  | {
      readonly kind: 'question';
      readonly id: string;
      readonly questions: readonly Question[];
      readonly expiresAt: number;
    }
  | {
      /** Agent finished its turn; the user may send it a follow-up from meetUp. */
      readonly kind: 'reply';
      readonly id: string;
      readonly lastMessage: string;
      readonly expiresAt: number;
    };

export type SessionPhase = 'working' | 'waiting' | 'needs-you' | 'done' | 'ended';

/** A subagent (Task/Agent tool) running inside a session. */
export interface HelperView {
  readonly id: string;
  /** The parent's description for the task, e.g. "Read src/a.ts file". */
  readonly label: string;
  /** Subagent type, e.g. "Explore", "Plan", "general-purpose". */
  readonly agentType: string;
  readonly status: string;
  readonly phase: 'working' | 'done';
  readonly steps: readonly Step[];
  readonly colorIndex: number;
}

export interface SessionView {
  readonly id: string;
  readonly title: string;
  readonly project: string;
  readonly status: string;
  readonly statusHighlight: boolean;
  readonly phase: SessionPhase;
  readonly progressDone: number;
  readonly progressTotal: number;
  readonly progressLabel: string;
  readonly steps: readonly Step[];
  readonly terminal: TerminalLine | null;
  readonly pending: PendingPrompt | null;
  readonly helpers: readonly HelperView[];
  readonly colorIndex: number;
  readonly canJump: boolean;
  /** Raw model id currently in use, e.g. "claude-opus-5-5"; null until known. */
  readonly model: string | null;
  readonly updatedAt: number;
}

export type HooksState = 'connected' | 'outdated' | 'disconnected' | 'needs-move' | 'needs-git-bash' | 'error';

/** Which kind of decision meetUp sent that Claude Code then ignored. */
export type ContractKind = 'permission' | 'answer' | 'reply';

export interface ContractFailure {
  readonly kind: ContractKind;
  readonly at: number;
}

export interface Snapshot {
  readonly sessions: readonly SessionView[];
  readonly serverOk: boolean;
  /** Ports the server tries, for the "all busy" message, e.g. "47821–47830". */
  readonly portRange: string;
  readonly hooks: HooksState;
  /** Decisions Claude Code ignored this run (one per kind, latest). */
  readonly contract: readonly ContractFailure[];
}

/** What the user decided for a pending prompt (sent renderer → main). */
export type PromptResolution =
  | { readonly kind: 'allow' }
  /** message: optional instruction for Claude ("use pnpm instead"). */
  | { readonly kind: 'deny'; readonly message?: string }
  /** answers: question text → chosen label(s) or the user's own typed answer. */
  | { readonly kind: 'answer'; readonly answers: Readonly<Record<string, string>> }
  /** Follow-up message to an agent that just finished its turn. */
  | { readonly kind: 'reply'; readonly text: string }
  | { readonly kind: 'handoff' };

/** API exposed to the renderer via contextBridge. */
export interface MeetUpApi {
  onSnapshot(cb: (snap: Snapshot) => void): void;
  resolvePrompt(sessionId: string, promptId: string, resolution: PromptResolution): void;
  dismissSession(sessionId: string): void;
  jumpToSession(sessionId: string): void;
  setContentHeight(height: number): void;
  hideWindow(): void;
  /** force: connect even if a prerequisite check (Git Bash) failed. */
  connectHooks(force?: boolean): void;
  /** process.platform of the app, for platform-specific wording. */
  readonly platform: string;
  /** Clear the "Claude Code ignored meetUp" warning. */
  clearContractWarning(): void;
  /** Quit meetUp completely (held prompts are handed back to VS Code first). */
  quitApp(): void;
}
