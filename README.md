# meetUp

A floating widget for macOS and Windows that shows every running Claude Code agent: what each one
is doing step by step, and lets you **Allow / Deny permissions** and **answer its
questions** without switching back to VS Code.

```
● meetUp 3                         🔊 ˄ ✕
┌──────────────────────────────────────────┐
│ [🤖] Polish · Watch videos            ↗ │
│      Rendering animations             ✕ │
│      5/7 Animations ▰▰▰▰▰▰▰▱▱            │
├──────────────────────────────────────────┤
│ [🤖] Api · Fix login bug              ↗ │
│      Needs permission · Bash          ✕ │
│      ┌ Allow Bash?  npm run migrate ┐    │
│      └ [Allow] [Deny]  VS Code · 54s ┘   │
└──────────────────────────────────────────┘
```

## Quick start

```bash
npm install
npm run hooks:install   # backs up ~/.claude/settings.json, then adds meetUp hooks
npm start               # launches the widget (top-right corner)
```

Restart any running Claude Code sessions (or open `/hooks` in them) so they load
the new hooks. Remove everything with `npm run hooks:uninstall`.

| Action | How |
|---|---|
| See an agent's steps | Click its row (Esc / ‹ to go back) |
| Approve a permission | **Allow** / **Deny** on the row |
| Stop being asked for the same thing | **Always allow** under the buttons: it shows the exact rule Claude Code suggests (e.g. `Bash(npm run *)`) and saves it to the project's `.claude/settings.local.json` |
| Answer a question | Click an option (multi-select → **Submit**) |
| Let VS Code handle it instead | **Answer in VS Code · Ns** |
| Jump to the agent's window | ↗ (Terminal / iTerm: the exact tab) |
| Get told when a long run finishes | 🔔 on a working agent: one notification + chime (even when muted) |
| Fix an agent that keeps getting refused | Open it → **Blocked by permissions** → **Copy** the allow rule |
| Open / close a repo's group, or the idle ones | Click the group header, or **Earlier** |
| Cross off a finished session | ✕ |
| Find an agent in a long list | Type in **Filter agents** (press `/`); it appears from 6 agents up. Agents waiting on you are never filtered out |
| See what agents cost and finished, per day and repo | ⋯ → **History** (last 30 days) |
| Show / hide the widget | `Ctrl+Option+M` (Windows: `Ctrl+Alt+M`), or the **◉ meetUp** menu-bar item / tray icon |
| Switch light / dark | ☀/☾ button next to mute (cycles Match system → Light → Dark) |
| Change wait time, theme, width | ◉ menu → **Wait in widget…**, **Appearance**, **Width** |
| Put the widget back in the corner | ◉ menu → **Move widget back to the corner** |

The widget opens wherever you last dragged it. If that monitor is unplugged,
it goes back to the primary screen's top-right corner.

## How it works

```
Claude Code ──hook──▶ meetup-hook (Rust)──HTTP 127.0.0.1:<port>──▶ Electron main
 (VS Code / CLI)       (stdin JSON)          (token-authenticated)   ├─ SessionStore (per-agent state)
                                                                     ├─ PromptBroker (held prompts)
       ◀── allow/deny/answers JSON on stdout ◀── long-poll reply ◀───┘        │ IPC snapshots
                                                                         Widget window (renderer)
```

### Native hook binaries

Claude Code runs the hook on **every** tool call, so it lives in `native/` as
two small Rust binaries (`meetup-hook`, `meetup-statusline`, ~400 KB each)
that port `src/hook/*.ts` exactly. On an M-series Mac a hook event costs
~13 ms and ~1.6 MB instead of ~93 ms and ~62 MB for `hook.js` in Electron's
Node mode. `test/nativeParity.test.ts` runs both on the same inputs and
requires byte-identical stdout and requests.

The TS scripts stay as the fallback. **Connect** writes the native binaries into
`~/.claude/settings.json` only if they ship for this platform *and* pass
`--self-test` from the app; otherwise (no cargo at build time, a Windows build
made on a Mac, a blocked binary) it writes the `hook.js` command as before.
`MEETUP_NATIVE_HOOKS=0` forces the JS scripts. After an update that switches
launchers, the widget shows **Reconnect** once; until you click it, the old
hook.js command keeps working.

- **Events** (`SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`,
  `PostToolUseFailure`, `Notification`, `Stop`, `StopFailure`, `PreCompact`, `PostCompact`,
  `PermissionDenied`, `PostModelSwitch`, `SessionEnd`): fire-and-forget, 800 ms max, and they
  print nothing (Claude Code feeds `PreCompact` / `PostModelSwitch` stdout back into the session).
  They build the title, status line, step list, task progress (`TaskCreate`/`TaskUpdate`, or
  legacy `TodoWrite`) and the last terminal command, and they also surface:
  - a turn that died on an API error (`Stopped · rate limit hit`, `billing problem`, …) as *needs you*;
  - compaction (`Compacting context…`, then the context ring resets);
  - auto-mode denials as a red `Blocked:` step;
  - MCP input requests, `agent_needs_input`, quota auto-resume and sign-in problems;
  - why a session started (`Resumed`, `Forked`, …) or ended (`Logged out`, `/clear`, …).
- **Permission-mode badge** (from `permission_mode` on every hook): `Plan`, `No asks`, `Auto-edit`,
  `Auto` (amber) or `Bypass` (red), so you can see which agents act without asking. None in the normal mode.
- **Status-line data** never reaches hooks. Connect wraps your `statusLine`: `dist/hook/statusline.js`
  runs your original command with the same input (your terminal looks the same) and sends meetUp
  only what it shows (paths, cwd and the transcript are never sent):
  - **Usage limits** for the footer rings (amber ≥ 75%, red ≥ 90%): 5-hour, weekly and, on
    API / Enterprise plans, the spend cap. The footer stays hidden on plans that report none.
    Limits are per account, but each session only knows the numbers from its own last API
    response and keeps re-sending them while idle. So the ring follows the newest reading from
    a session that provably just heard from the API (its API time or cost grew, or the numbers
    changed), up **or down**. A ring nobody has confirmed for 15 minutes is dimmed and shown as
    `~40%`; its tooltip says how old it is. Claude Code's status line carries the 5-hour and
    all-models weekly limits only, so a per-model weekly limit can't be shown.
  - **Per agent:** cost, lines added/removed, a **prompt-cache countdown** on idle agents
    (`cache 4m`: reply before it reaches *cold* and the next message costs much less), a
    `PR #N` chip that opens the pull request, the `/rename` name as the title, and ⚡ for fast mode.
    The detail screen adds time, effort, thinking, worktree and agent name.
  These need a session that runs a status line; sessions without one simply don't show them.
  Disconnect restores the original exactly.
- **On each agent row:** a context ring (amber ≥ 70%, red ≥ 90%) and a red `✕ N` badge for tool
  calls that failed since your last message (subagents included). Context comes from the status
  line when the session has one (exact), otherwise from the transcript's last token counts with the
  model's window size learned from any status line (else 200k / 1M for `[1m]`), marked `~` in the tooltip.
  Subagents show only on an agent's detail screen; a failed one is red there and in "· N failed".
- **List order:** whoever needs you first, then finished agents by how long they've waited (a
  `12m` timer, amber after 5 min, red after 30), then idle, working and ended. Agents in the same
  repo (Claude Code worktrees under `.claude/worktrees/` included) share a collapsible group that
  sits where its most urgent agent would; a closed group still shows anyone waiting on you.
  Agents idle for over an hour move to a collapsed **Earlier** section.
- **Blocked calls** (`⊘ N`): don't-ask mode refuses a call silently (it fires `PreToolUse` and then
  nothing), so a don't-ask call with no result when its turn or subagent stops counts as refused;
  auto-mode refusals come from `PermissionDenied`. The detail screen lists them as allow rules,
  e.g. `Bash(npm run *)`, with a Copy button.
- **Permissions** (`PermissionRequest`) and **questions** (`PreToolUse` on
  `AskUserQuestion`) are *held*: hook.js long-polls `/prompt` until you decide.
  The reply becomes the documented hook output (`decision.behavior`, or
  `updatedInput.answers`).
- **Always allow** sends one of Claude Code's own `permission_suggestions` back as
  `decision.updatedPermissions`. meetUp never writes a rule of its own: it prefers the suggestion
  saved to `.claude/settings.local.json`, falls back to a session-only one, never uses a shared
  or user-wide one, and shows no button when Claude Code suggests nothing.

### The one trade-off, and how meetUp keeps it small

While a prompt is held in the widget, **VS Code does not show its own dialog yet**:
Claude Code waits for the hook first. meetUp only holds a prompt when someone
can actually answer it there:

- **Widget hidden** (`Ctrl+Option+M` / ✕ → Just hide): prompts go straight to VS Code.
- **You're away** (no keyboard or mouse input for 90 s): prompts go straight to
  VS Code, whose dialog never times out.
- **Otherwise** the prompt waits **20 s** by default (choose 10/20/30/60 s from the
  ◉ menu, no reconnect needed). A countdown and a **VS Code** button let you
  hand it over sooner.
- Collapsing the widget never hides a prompt that's waiting on you.

### Port

The app listens on the first free port from **47821** to **47830** and writes it
to `~/.meetup/port`. hook.js reads that file on every event, so another program
on 47821 no longer stops meetUp. It only accepts ports inside that range, and
the file is removed on quit.

### Fail-open guarantee

If meetUp isn't running, the token is missing, or anything errors, hook.js exits 0
with no output, and Claude Code behaves exactly as if meetUp weren't installed.
Quitting meetUp hands every held prompt back to VS Code.

## Security

- The server binds **127.0.0.1 only**, checks the `Host` header (blocks DNS
  rebinding), and requires a per-install 256-bit token (`~/.meetup/token`, mode
  0600). Comparisons are constant-time.
- Every request body is capped at 1 MB and validated with zod; IPC arguments
  from the renderer are validated too.
- The renderer is sandboxed (`contextIsolation`, `sandbox`, no Node), has a
  strict CSP, and writes all agent-provided text via `textContent`, never `innerHTML`.
- Jump-to-window uses `execFile('/usr/bin/open', …)` with a validated bundle id
  (Windows: `explorer.exe vscode://file/<folder>`): no shell.
- Logs go to `~/.meetup/logs/meetup.log` (0600, rotated at 1 MB, 3 old files
  kept). Every line passes through a scrubber that drops fields able to carry
  prompts, tool inputs, answers, replies, titles, commands or the token, and
  replaces the home directory with `~`, so no username or personal data is written.

## When Claude Code ignores meetUp

The hook output format is not versioned. After every Allow/Deny, answer, or
reply, meetUp watches for the event that should follow. If VS Code shows its own
dialog anyway, or the agent goes idle instead of continuing, the session is
flagged and a banner says to answer in VS Code until meetUp is updated.

## CPU and memory

The widget is meant to sit open all day, so it does as little as it can:

- Robots animate at 8 fps (2 fps when every agent is idle), and each frame restyles only the
  animated elements, not the whole widget.
- While hidden, nothing is redrawn and no timers tick; snapshots slow to one a second and only
  drive sounds and notifications.
- A snapshot is built once per push (at most 4 a second) and feeds the notifications too. The
  first change after a quiet spell is sent at once, so an agent that starts needing you shows
  without the 250 ms wait.
- Transcripts are watched by the OS instead of polled; a catch-up reads the file's tail once
  for turn state, model and context together.
- History is fetched only when its screen opens, and every in-memory list is bounded.

## Development

```bash
npm test          # vitest: unit + end-to-end hook → server → decision
npm run typecheck # tsc strict
npm run lint      # eslint, strict type-checked rules
npm run dev       # build + launch (also builds native/ when cargo is installed)
cargo test --manifest-path native/Cargo.toml   # Rust unit tests
```

With a Rust toolchain installed, `npm run build` compiles the native hooks; the
parity and native end-to-end tests run when `native/target/release` exists.

Config (env vars): `MEETUP_PORT` (first port tried, 47821), `MEETUP_HOLD_SECONDS`
(default wait, 20), `MEETUP_REPLY_SECONDS` (15), `MEETUP_HOME` (`~/.meetup`).
Hook timeouts are set from a fixed 120 s ceiling, so changing the wait from the
menu never needs a reconnect.

The reply box on finished agents (**Keep finished agents open for a reply**) is
**off by default**. While it's on, a finished agent shows as still running in
VS Code for up to 15 s.

Preferences live in `~/.meetup/prefs.json`: wait time, reply box, theme
(system / light / dark), width (compact / comfortable / wide), window position, and start at login.

### Start at login

On by default (◉ menu → **Start at login**). On macOS meetUp installs a LaunchAgent,
`~/Library/LaunchAgents/com.meetup.agentwidget.plist`, rather than a login item: launchd starts
it at login and restarts it if it crashes, while **Quit** keeps it quit. It is re-checked on
every launch, and only an app in `/Applications` registers itself.

On Windows it is a `meetUp` value under `HKCU\…\CurrentVersion\Run` that starts
`meetUp.exe --supervise`. That hands off to a small supervisor (`src/supervisor`, the app binary in
Node mode, like the hooks) which starts the widget and restarts it after a crash; **Quit** ends
both. After 5 crashes in 10 minutes it stops trying and logs why to `~/.meetup/logs`. Uninstalling
removes the value; upgrading keeps it.

## Keeping data fresh

Hooks are fire-and-forget, so one can be lost, arrive late, or never load in a session. The
transcripts (`~/.claude/projects/**.jsonl`) are what Claude Code actually did, so meetUp follows
them too. It reads entry types, timestamps, cwd, model, token counts and tool names; tool inputs
are used only for the step label, exactly as with hooks, and message text and tool output are
never kept.

- **Within about a second** of a transcript write (one recursive file watcher, batched to one
  check per session per second) the agent catches up:
  - stuck on "working" although its turn ended (a lost `Stop`) → done;
  - shown as done although the model is replying again (the hook that started the turn was lost,
    or hooks aren't loaded) → working;
  - model and context fill are re-read (at most every 10 s per session).
- **A session meetUp has no hooks from** shows up as soon as its transcript changes, with its
  recent steps, task list and failure count rebuilt from the transcript. The same rebuild runs on
  launch for sessions active in the last hour, so a restart no longer shows agents with no steps.
- **Every 5 minutes**, as a safety net if the OS drops watch events, live sessions are caught up
  again and the transcripts folder is re-scanned.
- **`quiet 12m`** on a working agent: no hook and no transcript write for 10+ minutes (a hung
  command or stalled call).
- **`no hooks`** on an agent: its transcript keeps changing but no hooks arrive. Restart that
  session (or run `/hooks` in it).
- **Hooks removed from `~/.claude/settings.json`** (another tool or an update rewrote it): the
  Reconnect card comes back at once and a notification says so.

**Notify when an agent needs me** (◉ menu, on by default) sends one system notification when
an agent starts asking for a permission or answer while the widget is hidden or you're away.
The footer also shows **today's spend** across agents, added up from their status lines. A
session that began before today starts from a baseline, so only what it spends from then on
counts; spend made while meetUp was closed by such a session is not seen, so treat the total as
a floor. It's kept in `~/.meetup/cost.json` together with the last 30 days of per-repository
spend and finished turns (the **History** screen),
and the last usage rings in `~/.meetup/usage.json`, so the footer is back right after a restart or update
instead of waiting for a session to redraw its status line.

## Known limits

- The task list mirrors `TaskCreate` ids as 1, 2, 3… per session (Claude Code's
  numbering). If a session was already running before the hooks were installed,
  its early tasks are unknown.
- "Jump" focuses the right VS Code window by folder; it can't pick a specific
  editor tab inside that window. The Claude desktop app has no documented link to one
  session, so ↗ brings the app to the front. On Windows it works for VS Code-family
  editors only. There's no way to target a Windows Terminal tab, so ↗ is hidden there.
- Every tool call runs the hook: ~13 ms with the native binary, ~40–90 ms when meetUp has to fall
  back to `hook.js`.
- Sessions on another machine (SSH remotes, dev containers, cloud) can't reach meetUp: hooks post
  to `127.0.0.1` where Claude Code runs. Opening the server to the network is deliberately not offered.
- Task lists rebuilt from a transcript use `TodoWrite` only; `TaskCreate`/`TaskUpdate` lists come
  back with the session's next hook.

## Packaging for coworkers

```bash
npm run dist:mac  # → release/meetUp-<version>-arm64.dmg     (macOS)
npm run dist:win  # → release/meetUp-Setup-<version>.exe     (Windows x64)
```

### Windows

- The NSIS installer installs per user into `%LOCALAPPDATA%\Programs\meetUp`
  (no admin prompt) and adds a Start-menu shortcut. meetUp lives in the
  notification area: left-click toggles the widget, right-click opens the menu.
- **Needs Git for Windows.** Claude Code runs hook commands in Git Bash on
  Windows, and meetUp's hook command is Bash syntax. If Git Bash isn't found,
  the widget says so and offers **Connect anyway** (for unusual install paths
  or `CLAUDE_CODE_GIT_BASH_PATH`).
- Unsigned: SmartScreen shows "Windows protected your PC" → **More info → Run anyway**.
- Native hooks ship only when the installer is built on Windows with cargo
  (`dist/bin/win32-x64`). Built on a Mac, the Windows app uses `hook.js`.
- Built on a Mac, `meetUp.exe` keeps Electron's default icon because editing it
  needs Wine. Building on Windows with `win.signAndEditExecutable: true` fixes that.
- Uninstall: **Disconnect** first, then remove meetUp from *Settings → Apps*. The uninstaller
  also removes the start-at-login entry.
  If you forget, the leftover hooks fail open and do nothing.

### macOS

- The build is **unsigned** (ad-hoc signed by `build/afterPack.cjs`), so first
  launch needs **System Settings → Privacy & Security → Open Anyway**. See
  [INSTALL.md](INSTALL.md), the note to send along with the DMG.
- Coworkers don't need Node: the hook is the bundled native binary
  (`/Applications/meetUp.app/Contents/Resources/bin/meetup-hook`), or, as a
  fallback, the app's own binary in Node mode running `hook.js`.
- On first launch the app offers to move itself to /Applications. Hooks are
  only ever written to point there, never to a temporary download path.
- **Connect** in the widget (or the ◉ menu) installs the hooks and turns on
  Start at login. **Disconnect** removes only meetUp's hooks.
- To ship to Intel Macs too, add `x64` under `mac.target.arch` in
  `electron-builder.yml`. That downloads a second Electron build.
- For a warning-free install later, sign and notarize with a company Apple
  Developer ID: set `mac.identity`, enable `hardenedRuntime` and notarization,
  and remove the afterPack ad-hoc step.
