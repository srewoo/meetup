import type { ContextView } from './contextWindow';
import type { HistoryDay } from './history';
import type { SessionStats } from './sessionStats';
import type { Theme } from './theme';
import type { UsageView } from './usage';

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
      /** The allow rule Claude Code suggests for "always allow"; null when it offers none. */
      readonly always: { readonly rule: string; readonly saved: boolean } | null;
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

/** Non-default permission modes; the normal "ask me" mode has no badge. */
export type PermissionMode = 'plan' | 'acceptEdits' | 'auto' | 'dontAsk' | 'bypassPermissions';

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
  /** Finished with an error (its Agent call failed). */
  readonly failed: boolean;
  readonly steps: readonly Step[];
  readonly colorIndex: number;
}

/** Tool calls the permission system refused, by the rule that would allow them. */
export interface DenialView {
  /** e.g. "Bash(npm run *)", "WebFetch(domain:example.com)", "Write". */
  readonly rule: string;
  readonly count: number;
  readonly lastAt: number;
}

export interface SessionView {
  readonly id: string;
  readonly title: string;
  /** Repository name (a worktree's parent repo, not the worktree folder). */
  readonly project: string;
  /** Same as project; agents sharing it are grouped. */
  readonly repo: string;
  /** Worktree name, e.g. "ENGX-1897"; null for the main checkout. */
  readonly worktree: string | null;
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
  /** How full the context window is; null until known. */
  readonly context: ContextView | null;
  /** Tool calls that failed since the user's last prompt (helpers included). */
  readonly failures: number;
  /** null in the normal mode where Claude asks before acting. */
  readonly permissionMode: PermissionMode | null;
  /** Cost, lines, cache, PR… from the status line; null until one reports. */
  readonly stats: SessionStats | null;
  /** Epoch ms the agent started waiting on the user (needs-you / done / idle); null while working. */
  readonly waitingSince: number | null;
  /** Calls refused by don't-ask or auto mode this session. */
  readonly blocked: number;
  /** Most frequent refused calls, as allow rules (top 5). */
  readonly denials: readonly DenialView[];
  /** Notify once when this agent stops working. */
  readonly pinned: boolean;
  /** While working: epoch ms of the last hook or transcript write; null otherwise. */
  readonly quietSince: number | null;
  /** Its transcript keeps changing but no hooks arrive (hooks not loaded in it). */
  readonly hooksSilent: boolean;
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
  /** Plan usage limits; null until a status line reports them. */
  readonly usage: UsageView | null;
  /** Saved appearance (the header button cycles it). */
  readonly theme: Theme;
  /** USD reported by status lines today (local day); null when nothing yet. */
  readonly costToday: number | null;
  /** How the panel is painted; see main/material.ts. */
  readonly surface: Surface;
}

/**
 * classic: transparent window, CSS-drawn rounded panel (default).
 * glass: native OS material window, translucent header/footer, solid content.
 * native-solid: native window while the OS asks to reduce transparency.
 */
export type Surface = 'classic' | 'glass' | 'native-solid';

/** What the user decided for a pending prompt (sent renderer → main). */
export type PromptResolution =
  /** always: also add the suggested allow rule, so this kind of call stops asking. */
  | { readonly kind: 'allow'; readonly always?: boolean }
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
  /** Open the session's pull request in the browser (main looks up the URL). */
  openPr(sessionId: string): void;
  setContentHeight(height: number): void;
  hideWindow(): void;
  /** force: connect even if a prerequisite check (Git Bash) failed. */
  connectHooks(force?: boolean): void;
  /** process.platform of the app, for platform-specific wording. */
  readonly platform: string;
  /** Clear the "Claude Code ignored meetUp" warning. */
  clearContractWarning(): void;
  /** Save and apply the widget's appearance. */
  setTheme(theme: Theme): void;
  /** Notify once (system notification + chime) when this agent finishes. */
  setPinned(sessionId: string, pinned: boolean): void;
  /** Copy one of the session's suggested allow rules to the clipboard. */
  copyAllowRule(sessionId: string, rule: string): void;
  /** Per-day spend and finished turns, newest first (History screen). */
  getHistory(): Promise<readonly HistoryDay[]>;
  /** Quit meetUp completely (held prompts are handed back to VS Code first). */
  quitApp(): void;
}
