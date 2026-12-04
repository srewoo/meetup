// Pure, idempotent merge of meetUp's hooks into a Claude Code settings object.
// Our entries are recognised by MARKER in the command, so install can be re-run
// safely and uninstall removes only what we added — never the user's hooks.

export const MARKER = '# meetup-hook';

interface HookCommand {
  type: string;
  command?: string;
  timeout?: number;
  [k: string]: unknown;
}
interface HookGroup {
  matcher?: string;
  hooks: HookCommand[];
  [k: string]: unknown;
}
type HooksSection = Record<string, HookGroup[]>;
export type Settings = Record<string, unknown> & { hooks?: HooksSection };

/** Event → handler timeout (seconds). Blocking ones exceed the hold window. */
export function hookPlan(holdSeconds: number): readonly { event: string; matcher?: string; timeout: number }[] {
  const blocking = holdSeconds + 15;
  return [
    { event: 'SessionStart', timeout: 5 },
    { event: 'UserPromptSubmit', timeout: 5 },
    { event: 'PreToolUse', matcher: '*', timeout: blocking }, // AskUserQuestion may block
    { event: 'PostToolUse', matcher: '*', timeout: 5 },
    { event: 'PostToolUseFailure', matcher: '*', timeout: 5 },
    { event: 'PermissionRequest', matcher: '*', timeout: blocking },
    { event: 'Notification', timeout: 5 },
    { event: 'SubagentStart', timeout: 5 },
    { event: 'SubagentStop', timeout: 5 },
    { event: 'Stop', timeout: blocking }, // may hold for a reply typed in the widget
    { event: 'StopFailure', timeout: 5 }, // turn ended on an API error
    { event: 'PreCompact', timeout: 5 },
    { event: 'PostCompact', timeout: 5 },
    { event: 'PermissionDenied', matcher: '*', timeout: 5 }, // auto mode blocked a tool
    { event: 'PostModelSwitch', timeout: 5 },
    { event: 'SessionEnd', timeout: 2 },
  ];
}

export interface Runner {
  /** Executable that runs the hook: system node (dev), the meetUp app binary, or the native hook binary. */
  readonly exe: string;
  /** True when exe is the Electron app binary, which must run in Node mode. */
  readonly electron: boolean;
}

/**
 * Shell command Claude Code runs. Fail-open even if meetUp was deleted or
 * moved: errors go to /dev/null and `|| true` keeps the exit code 0, so Claude
 * Code never sees a broken hook.
 */
export function buildCommand(runner: Runner, hookScript: string | null): string {
  return `${runnerPrefix(runner, hookScript)} 2>/dev/null || true ${MARKER}`;
}

/** Single-quotes a value for POSIX sh. */
export function shellQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/**
 * `[ELECTRON_RUN_AS_NODE=1 ]'<exe>'[ '<script>']`, the start of every meetUp
 * command. script is null for the native hook binaries, which need no script.
 */
export function runnerPrefix(runner: Runner, script: string | null): string {
  const env = runner.electron ? 'ELECTRON_RUN_AS_NODE=1 ' : '';
  return `${env}${shellQuote(runner.exe)}${script === null ? '' : ` ${shellQuote(script)}`}`;
}

function isOurs(h: HookCommand): boolean {
  return typeof h.command === 'string' && h.command.includes(MARKER);
}

/**
 * True only if every planned hook is present with exactly this command AND
 * timeout — a changed timeout (e.g. Stop now holds for replies) must surface
 * as "Reconnect", or Claude Code would kill the hook early.
 */
export function isInstalled(settings: Settings, command: string, holdSeconds: number): boolean {
  const hooks = settings.hooks ?? {};
  return hookPlan(holdSeconds).every(({ event, timeout }) =>
    (hooks[event] ?? []).some(
      (g) => Array.isArray(g.hooks) && g.hooks.some((h) => h.command === command && h.timeout === timeout),
    ),
  );
}

/** True if any meetUp hook is present (possibly pointing at an old path). */
export function hasAnyOurs(settings: Settings): boolean {
  return Object.values(settings.hooks ?? {}).some(
    (groups) => Array.isArray(groups) && groups.some((g) => Array.isArray(g.hooks) && g.hooks.some(isOurs)),
  );
}

function stripOurs(hooks: HooksSection): HooksSection {
  const out: HooksSection = {};
  for (const [event, groups] of Object.entries(hooks)) {
    if (!Array.isArray(groups)) continue;
    const kept = groups
      .map((g) => ({ ...g, hooks: Array.isArray(g.hooks) ? g.hooks.filter((h) => !isOurs(h)) : [] }))
      .filter((g) => g.hooks.length > 0);
    if (kept.length > 0) out[event] = kept;
  }
  return out;
}

export function installHooks(settings: Settings, command: string, holdSeconds: number): Settings {
  const hooks = stripOurs(settings.hooks ?? {});
  for (const { event, matcher, timeout } of hookPlan(holdSeconds)) {
    const group: HookGroup = { ...(matcher ? { matcher } : {}), hooks: [{ type: 'command', command, timeout }] };
    hooks[event] = [...(hooks[event] ?? []), group];
  }
  return { ...settings, hooks };
}

export function uninstallHooks(settings: Settings): Settings {
  const hooks = stripOurs(settings.hooks ?? {});
  const { hooks: _drop, ...rest } = settings;
  return Object.keys(hooks).length > 0 ? { ...rest, hooks } : rest;
}
