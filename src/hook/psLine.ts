// Parsing for the tty lookup in hook.ts (kept apart: hook.ts runs on import).

const TTY = /^ttys\d{1,4}$/;

/** Parses `ps -o tty=,ppid=` output, e.g. "ttys031 65542" or "?? 65725". */
export function parsePsLine(out: string): { readonly tty: string | undefined; readonly ppid: number } {
  const [tty = '', ppid = ''] = out.trim().split(/\s+/);
  const parent = Number.parseInt(ppid, 10);
  return { tty: TTY.test(tty) ? tty : undefined, ppid: Number.isFinite(parent) ? parent : 0 };
}
