// Turns a raw tool call into short human text for the widget, e.g.
// Read {file_path:"/a/b/transcript.md"} → "Reading transcript.md".

export interface ToolDescription {
  /** Present-tense status line shown under the agent's title. */
  readonly status: string;
  /** Past/neutral label used in the step checklist. */
  readonly step: string;
  /** Longer detail shown on permission prompts (e.g. the full command). */
  readonly detail: string;
}

const MAX = 60;

function clip(text: string, max = MAX): string {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  return oneLine.length > max ? `${oneLine.slice(0, max - 1)}…` : oneLine;
}

function base(path: string): string {
  const parts = path.split('/').filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

function str(input: Record<string, unknown>, key: string): string {
  const v = input[key];
  return typeof v === 'string' ? v : '';
}

type Describer = (input: Record<string, unknown>) => ToolDescription;

const fileVerb =
  (verb: string, stepVerb: string): Describer =>
  (i) => {
    const file = base(str(i, 'file_path') || str(i, 'notebook_path') || str(i, 'path'));
    return { status: clip(`${verb} ${file}`), step: clip(`${stepVerb} ${file}`), detail: str(i, 'file_path') };
  };

const DESCRIBERS: Readonly<Record<string, Describer>> = {
  Read: fileVerb('Reading', 'Read'),
  Write: fileVerb('Writing', 'Write'),
  Edit: fileVerb('Editing', 'Edit'),
  MultiEdit: fileVerb('Editing', 'Edit'),
  NotebookEdit: fileVerb('Editing', 'Edit'),
  Bash: (i) => {
    const cmd = str(i, 'command');
    const label = str(i, 'description') || cmd;
    return { status: clip(`Running: ${label}`), step: clip(label), detail: cmd };
  },
  Grep: (i) => ({ status: clip(`Searching for "${str(i, 'pattern')}"`), step: clip(`Search "${str(i, 'pattern')}"`), detail: str(i, 'pattern') }),
  Glob: (i) => ({ status: clip(`Finding ${str(i, 'pattern')}`), step: clip(`Find ${str(i, 'pattern')}`), detail: str(i, 'pattern') }),
  WebFetch: (i) => ({ status: clip(`Fetching ${hostOf(str(i, 'url'))}`), step: clip(`Fetch ${hostOf(str(i, 'url'))}`), detail: str(i, 'url') }),
  WebSearch: (i) => ({ status: clip(`Searching the web`), step: clip(`Web search "${str(i, 'query')}"`), detail: str(i, 'query') }),
  Task: (i) => ({ status: clip(`Delegating: ${str(i, 'description')}`), step: clip(`Agent: ${str(i, 'description')}`), detail: str(i, 'prompt') }),
  Agent: (i) => ({ status: clip(`Delegating: ${str(i, 'description')}`), step: clip(`Agent: ${str(i, 'description')}`), detail: str(i, 'prompt') }),
  AskUserQuestion: () => ({ status: 'Has a question for you', step: 'Ask you a question', detail: '' }),
};

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function describeTool(toolName: string, rawInput: unknown): ToolDescription {
  const input = typeof rawInput === 'object' && rawInput !== null ? (rawInput as Record<string, unknown>) : {};
  const describer = DESCRIBERS[toolName];
  if (describer) return describer(input);
  const pretty = toolName.startsWith('mcp__') ? toolName.split('__').slice(1).join(' · ') : toolName;
  return { status: clip(`Using ${pretty}`), step: clip(pretty), detail: '' };
}

/** Tools that only manage the task list; they are not shown as steps. */
export const TASK_TOOLS: ReadonlySet<string> = new Set(['TodoWrite', 'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet']);

export { clip };
