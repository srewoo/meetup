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
| Answer a question | Click an option (multi-select → **Submit**) |
| Let VS Code handle it instead | **Answer in VS Code · Ns** |
| Jump to the agent's window | ↗ |
| Cross off a finished session | ✕ |
| Show / hide the widget | `Ctrl+Option+M` (Windows: `Ctrl+Alt+M`), or the **◉ meetUp** menu-bar item / tray icon |
| Change wait time, theme, width | ◉ menu → **Wait in widget…**, **Appearance**, **Width** |
| Put the widget back in the corner | ◉ menu → **Move widget back to the corner** |

The widget opens wherever you last dragged it. If that monitor is unplugged,
it goes back to the primary screen's top-right corner.

## How it works

```
Claude Code ──hook──▶ dist/hook/hook.js ──HTTP 127.0.0.1:<port>──▶ Electron main
 (VS Code / CLI)       (stdin JSON)          (token-authenticated)   ├─ SessionStore (per-agent state)
                                                                     ├─ PromptBroker (held prompts)
       ◀── allow/deny/answers JSON on stdout ◀── long-poll reply ◀───┘        │ IPC snapshots
                                                                         Widget window (renderer)
```

- **Events** (`SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`,
  `PostToolUseFailure`, `Notification`, `Stop`, `SessionEnd`): fire-and-forget,
  800 ms max. They build the title, status line, step list, task progress
  (`TaskCreate`/`TaskUpdate`, or legacy `TodoWrite`) and the last terminal command.
- **Permissions** (`PermissionRequest`) and **questions** (`PreToolUse` on
  `AskUserQuestion`) are *held*: hook.js long-polls `/prompt` until you decide.
  The reply becomes the documented hook output (`decision.behavior`, or
  `updatedInput.answers`).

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

## Development

```bash
npm test          # vitest: unit + end-to-end hook → server → decision
npm run typecheck # tsc strict
npm run lint      # eslint, strict type-checked rules
npm run dev       # build + launch
```

Config (env vars): `MEETUP_PORT` (first port tried, 47821), `MEETUP_HOLD_SECONDS`
(default wait, 20), `MEETUP_REPLY_SECONDS` (15), `MEETUP_HOME` (`~/.meetup`).
Hook timeouts are set from a fixed 120 s ceiling, so changing the wait from the
menu never needs a reconnect.

The reply box on finished agents (**Keep finished agents open for a reply**) is
**off by default**. While it's on, a finished agent shows as still running in
VS Code for up to 15 s.

Preferences live in `~/.meetup/prefs.json`: wait time, reply box, theme
(system / light / dark), width (compact / comfortable / wide), and window position.

## Known limits

- The task list mirrors `TaskCreate` ids as 1, 2, 3… per session (Claude Code's
  numbering). If a session was already running before the hooks were installed,
  its early tasks are unknown.
- "Jump" focuses the right VS Code window by folder; it can't pick a specific
  editor tab inside that window. On Windows it works for VS Code-family
  editors only. There's no way to target a Windows Terminal tab, so ↗ is hidden there.
- Every tool call runs a short Node process for the hook (~40–80 ms).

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
- Built on a Mac, `meetUp.exe` keeps Electron's default icon because editing it
  needs Wine. Building on Windows with `win.signAndEditExecutable: true` fixes that.
- Uninstall: **Disconnect** first, then remove meetUp from *Settings → Apps*.
  If you forget, the leftover hooks fail open and do nothing.

### macOS

- The build is **unsigned** (ad-hoc signed by `build/afterPack.cjs`), so first
  launch needs **System Settings → Privacy & Security → Open Anyway**. See
  [INSTALL.md](INSTALL.md), the note to send along with the DMG.
- Coworkers don't need Node: the hook runs with the app's own binary
  (`ELECTRON_RUN_AS_NODE=1 /Applications/meetUp.app/Contents/MacOS/meetUp …/hook.js`).
- On first launch the app offers to move itself to /Applications. Hooks are
  only ever written to point there, never to a temporary download path.
- **Connect** in the widget (or the ◉ menu) installs the hooks and turns on
  Start at login. **Disconnect** removes only meetUp's hooks.
- To ship to Intel Macs too, add `x64` under `mac.target.arch` in
  `electron-builder.yml`. That downloads a second Electron build.
- For a warning-free install later, sign and notarize with a company Apple
  Developer ID: set `mac.identity`, enable `hardenedRuntime` and notarization,
  and remove the afterPack ad-hoc step.
