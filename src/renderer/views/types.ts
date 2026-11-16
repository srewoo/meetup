import type { PromptResolution } from '../../shared/types';

/** Callbacks views use to talk to the controller (app.ts). */
export interface Actions {
  readonly open: (sessionId: string) => void;
  readonly back: () => void;
  readonly resolve: (sessionId: string, promptId: string, resolution: PromptResolution) => void;
  readonly dismiss: (sessionId: string) => void;
  readonly jump: (sessionId: string) => void;
  readonly toggleCollapsed: () => void;
  readonly toggleMuted: () => void;
  readonly hide: () => void;
  /** force: connect even though a prerequisite check failed. */
  readonly connect: (force?: boolean) => void;
  readonly clearContractWarning: () => void;
  /** ✕ in the header: ask first; confirm → quit meetUp completely. */
  readonly askQuit: () => void;
  readonly cancelQuit: () => void;
  readonly quit: () => void;
  readonly selection: (promptId: string, question: string) => ReadonlySet<string>;
  readonly toggleSelection: (promptId: string, question: string, label: string, multi: boolean) => void;
  /** Text the user is typing, kept across re-renders. Key = promptId|field. */
  readonly draft: (key: string) => string;
  readonly setDraft: (key: string, value: string) => void;
}

export interface HeaderState {
  readonly collapsed: boolean;
  readonly muted: boolean;
  readonly confirmQuit: boolean;
}
