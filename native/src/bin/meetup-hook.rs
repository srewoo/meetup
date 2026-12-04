//! Entry point Claude Code runs for every registered hook event (replaces
//! hook.js run through Electron's Node mode; same contract, see src/hook/hook.ts):
//! - any failure → exit 0 with no output, as if meetUp were not installed;
//! - ordinary events are fire-and-forget (800 ms) and print NOTHING;
//! - permission prompts, AskUserQuestion and Stop replies block until the
//!   user decides in the widget, hands off to VS Code, or the hold expires.

use meetup_native::config::{self, EVENT_TIMEOUT, MAX_HOLD_SECONDS};
use meetup_native::decision::{
    parse_reply, permission_output, question_output, reply_output, serialize_output,
};
use meetup_native::mode::{mode_for, Mode};
use meetup_native::{http, js, ps, stdin};
use serde_json::{Map, Value};
use std::io::Write;
use std::time::Duration;

const MAX_STDIN_BYTES: usize = 5_000_000;
/// Answer printed by `--self-test`; the app checks it before pointing Claude Code here.
const SELF_TEST: &str = concat!("meetup-hook ok ", env!("CARGO_PKG_VERSION"));

/// Frequent events skip the tty lookup to keep every tool call fast.
fn is_frequent(event: Option<&Value>) -> bool {
    matches!(
        event.and_then(Value::as_str),
        Some("PreToolUse" | "PostToolUse" | "PostToolUseFailure")
    )
}

/// `if (process.env.X) info.k = X.slice(0, max)` (unset or empty → absent).
fn env_text(name: &str, max: usize) -> Option<Value> {
    let v = std::env::var(name).ok().filter(|v| !v.is_empty())?;
    Some(Value::String(js::utf16_prefix(&v, max).to_string()))
}

fn host_info(event: Option<&Value>) -> Map<String, Value> {
    let mut info = Map::new();
    for (key, var, max) in [
        ("termProgram", "TERM_PROGRAM", 100),
        ("entrypoint", "CLAUDE_CODE_ENTRYPOINT", 100),
        ("bundleId", "__CFBundleIdentifier", 200),
    ] {
        if let Some(v) = env_text(var, max) {
            info.insert(key.into(), v);
        }
    }
    if !is_frequent(event) {
        if let Some(tty) = ps::terminal_device() {
            info.insert("tty".into(), Value::String(tty));
        }
    }
    info
}

fn run() -> Option<Value> {
    let raw = stdin::read(MAX_STDIN_BYTES, stdin::Overflow::Fail)?;
    let payload: Value = serde_json::from_str(&raw).ok()?;
    if !payload.is_object() && !payload.is_array() {
        return None; // typeof payload !== 'object' || payload === null
    }
    let token = config::read_token()?;
    let host = host_info(payload.get("hook_event_name"));
    let entrypoint = host
        .get("entrypoint")
        .and_then(Value::as_str)
        .map(str::to_owned);
    let mode = mode_for(&payload, entrypoint.as_deref());
    let tool_input = payload.get("tool_input").cloned();
    let mut envelope = Map::new();
    envelope.insert("payload".into(), payload);
    envelope.insert("host".into(), Value::Object(host));
    let body = js::stringify(&js::normalize(Value::Object(envelope)));
    let port = config::read_port()?;

    if mode == Mode::Event {
        http::post(port, "/event", &body, &token, EVENT_TIMEOUT);
        return None;
    }
    let reply_raw = http::post(
        port,
        "/prompt",
        &body,
        &token,
        Duration::from_secs(MAX_HOLD_SECONDS + 5),
    )?;
    let reply = parse_reply(&reply_raw)?;
    match mode {
        Mode::Permission => permission_output(&reply),
        Mode::Reply => reply_output(&reply),
        _ => question_output(&reply, tool_input.as_ref()),
    }
}

fn main() {
    if std::env::args().nth(1).as_deref() == Some("--self-test") {
        println!("{SELF_TEST}");
        return;
    }
    if let Some(out) = run() {
        let mut stdout = std::io::stdout().lock();
        let _ = stdout.write_all(serialize_output(out).as_bytes());
        let _ = stdout.flush();
    }
    std::process::exit(0); // fail-open: never block Claude Code
}
