# Installing meetUp

meetUp is a small floating widget that shows your running Claude Code agents.
You can approve their permission requests and answer their questions without
switching back to VS Code. It runs on Apple Silicon Macs (M1 or later, macOS 12
Monterey or newer) and on 64-bit Windows 10/11.

## Install on a Mac (about a minute)

1. Double-click **meetUp-0.3.0-arm64.dmg**, then drag **meetUp** onto **Applications**.
2. Open **meetUp** from Applications. macOS blocks it the first time because it
   isn't from the App Store. To allow it:
   - **macOS 15 Sequoia or newer:** open **System Settings → Privacy & Security**,
     scroll down to *"meetUp was blocked…"*, click **Open Anyway**, and confirm.
   - **macOS 14 or older:** right-click meetUp in Applications → **Open** → **Open**.

   You only need to do this once.
3. A **◉ meetUp** item appears in your menu bar, and the widget appears in the
   top-right corner. Click **Connect** in the widget.
4. Restart any Claude Code sessions you already have open. New ones show up
   automatically.

## Install on Windows (about a minute)

1. Make sure **Git for Windows** is installed (git-scm.com). Claude Code needs it
   on Windows anyway, and meetUp's hooks run in its Git Bash.
2. Double-click **meetUp-Setup-0.3.0.exe**. Windows shows *"Windows protected your
   PC"* because the installer isn't signed: click **More info → Run anyway**.
   It installs just for you, so it doesn't ask for admin rights.
3. meetUp starts, its icon appears in the notification area (click **^** next to
   the clock if it's hidden), and the widget appears in the top-right corner.
   Click **Connect** in the widget.
4. Restart any Claude Code sessions you already have open.

## Using it

- Click an agent to see its steps. Click **Allow** or **Deny** on permission
  requests, or click an answer to a question.
- **VS Code · 20s**: if you don't answer in the widget within 20 seconds, the
  prompt goes back to VS Code as usual. Change the wait from the menu-bar item /
  tray icon. If the widget is hidden, or you've been away from the keyboard for
  a while, prompts go straight to VS Code.
- Drag the widget wherever you like. It reopens there next time.
- **↗** jumps to that agent's VS Code window. **✕** clears a finished session.
- **Ctrl + Option + M** (Windows: **Ctrl + Alt + M**) shows or hides the widget.
- **Appearance** (light / dark / match system) and **Width** are in the
  menu-bar item / tray icon menu.

## What Connect changes

Connect adds meetUp entries to the `hooks` section of `~/.claude/settings.json`
(on Windows, `%USERPROFILE%\.claude\settings.json`).
It saves a backup next to that file first and leaves your other settings and
hooks alone. It also turns on *Start at login*, which you can turn off from the
menu-bar item or tray icon. If meetUp isn't running, the hooks do nothing and Claude Code
works normally.

## Uninstall

Click **◉ meetUp → Disconnect from Claude Code**, untick **Start at login**, quit
meetUp, then drag it from Applications to the Trash. (If you forget to untick it,
delete `~/Library/LaunchAgents/com.meetup.agentwidget.plist`.)

On Windows: right-click the tray icon → **Disconnect from Claude Code**, quit
meetUp, then uninstall it from **Settings → Apps → Installed apps**.
