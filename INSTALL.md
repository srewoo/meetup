# Installing meetUp

meetUp is a small floating widget that shows your running Claude Code agents.
You can approve their permission requests and answer their questions without
switching back to VS Code. It needs an Apple Silicon Mac (M1 or later).

## Install (about a minute)

1. Double-click **meetUp-0.1.0-arm64.dmg**, then drag **meetUp** onto **Applications**.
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

## Using it

- Click an agent to see its steps. Click **Allow** or **Deny** on permission
  requests, or click an answer to a question.
- **VS Code · 60s**: if you don't answer in the widget within 60 seconds, the
  prompt goes back to VS Code as usual.
- **↗** jumps to that agent's VS Code window. **✕** clears a finished session.
- **Ctrl + Option + M** shows or hides the widget.

## What Connect changes

Connect adds meetUp entries to the `hooks` section of `~/.claude/settings.json`.
It saves a backup next to that file first and leaves your other settings and
hooks alone. It also turns on *Start at login*, which you can turn off from the
menu-bar item. If meetUp isn't running, the hooks do nothing and Claude Code
works normally.

## Uninstall

Click **◉ meetUp → Disconnect from Claude Code**, quit meetUp, then drag it from
Applications to the Trash.
