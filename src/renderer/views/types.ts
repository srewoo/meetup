import type { PromptResolution } from '../../shared/types';

/** Callbacks views use to talk to the controller (app.ts). */
export interface Actions {
  readonly open: (sessionId: string) => void;
  readonly back: () => void;
  /** Show per-day spend and finished turns. */
  readonly openHistory: () => void;
  /** Empty the list's filter box. */
  readonly clearFilter: () => void;
  readonly resolve: (sessionId: string, promptId: string, resolution: PromptResolution) => void;
  readonly dismiss: (sessionId: string) => void;
  readonly jump: (sessionId: string) => void;
  readonly openPr: (sessionId: string) => void;
  readonly toggleCollapsed: () => void;
  readonly toggleMuted: () => void;
  readonly cycleTheme: () => void;
  readonly hide: () => void;
  /** force: connect even though a prerequisite check failed. */
  readonly connect: (force?: boolean) => void;
  readonly clearContractWarning: () => void;
  /** Open/close the header's "More" menu (mute, theme, quit). */
  readonly toggleMenu: () => void;
  /** "Quit meetUp…" in the More menu: ask first; confirm → quit meetUp completely. */
  readonly askQuit: () => void;
  readonly cancelQuit: () => void;
  readonly quit: () => void;
  /** Open/close a repo group in the list. */
  readonly toggleGroup: (key: string) => void;
  readonly toggleEarlier: () => void;
  readonly togglePin: (sessionId: string, pinned: boolean) => void;
  readonly copyRule: (sessionId: string, rule: string) => void;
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
  readonly menuOpen: boolean;
  /** Repo groups the user closed (keys from listLayout.groupKey). */
  readonly closedGroups: ReadonlySet<string>;
  readonly showEarlier: boolean;
  /** Text in the list's filter box ('' = show everyone). */
  readonly filter: string;
}
