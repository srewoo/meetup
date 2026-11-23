// The permission rule that would have allowed a denied tool call, for the
// "Copy allow rule" button. Rule syntax: https://code.claude.com/docs/en/permissions
// e.g. Bash(git log *) — the `*` goes after the subcommand so the rule stays narrow.

/** Programs whose second word is a subcommand worth keeping in the rule. */
const WITH_SUBCOMMAND: ReadonlySet<string> = new Set([
  'git', 'npm', 'npx', 'pnpm', 'yarn', 'bun', 'docker', 'kubectl', 'gh', 'glab', 'cargo', 'go', 'make', 'brew',
  'pip', 'pip3', 'poetry', 'uv', 'terraform', 'aws', 'gcloud', 'az', 'helm', 'dotnet', 'mvn', 'gradle', 'node', 'python3',
]);
const SUBCOMMAND = /^[a-z][a-z0-9:_-]{0,40}$/;
/** A program word safe to put in a rule: no quotes, parens, globs or spaces. */
const PROGRAM = /^[A-Za-z0-9._/~+-]{1,100}$/;
const ENV_ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/;
const SHELL_TOOLS: ReadonlySet<string> = new Set(['Bash', 'PowerShell']);
const TOOL_NAME = /^[A-Za-z0-9_.-]{1,200}$/;

function field(input: unknown, key: string): string {
  const v = typeof input === 'object' && input !== null ? (input as Record<string, unknown>)[key] : undefined;
  return typeof v === 'string' ? v : '';
}

/** Words of the first command that does real work ("cd x && npm test" → npm test). */
function commandWords(command: string): string[] {
  for (const segment of command.split(/&&|\|\||[;|\n]/)) {
    const words = segment.trim().split(/\s+/).filter((w) => w && !ENV_ASSIGN.test(w));
    if (words.length > 0 && words[0] !== 'cd') return words;
  }
  return [];
}

function shellRule(tool: string, command: string): string {
  const [program, sub] = commandWords(command);
  if (!program || !PROGRAM.test(program)) return tool;
  const name = program.split('/').pop() ?? program;
  if (sub && WITH_SUBCOMMAND.has(name) && SUBCOMMAND.test(sub)) return `${tool}(${program} ${sub} *)`;
  return `${tool}(${program} *)`;
}

function webFetchRule(url: string): string {
  try {
    const host = new URL(url).hostname;
    return /^[a-z0-9.-]{1,253}$/i.test(host) ? `WebFetch(domain:${host})` : 'WebFetch';
  } catch {
    return 'WebFetch';
  }
}

export function allowRuleFor(tool: string, input: unknown): string {
  if (!TOOL_NAME.test(tool)) return 'unknown';
  if (SHELL_TOOLS.has(tool)) return shellRule(tool, field(input, 'command'));
  if (tool === 'WebFetch') return webFetchRule(field(input, 'url'));
  return tool;
}
