//! Mirrors src/hook/mode.ts: fire-and-forget, or hold for the user.

use crate::js;
use serde_json::Value;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    Event,
    Permission,
    Question,
    Reply,
}

/// Scripted / SDK runs (`claude -p` reports "sdk-cli") must never be held.
pub fn is_interactive(entrypoint: Option<&str>) -> bool {
    !entrypoint.unwrap_or("").starts_with("sdk")
}

pub fn mode_for(payload: &Value, entrypoint: Option<&str>) -> Mode {
    let event = payload.get("hook_event_name").and_then(Value::as_str);
    let tool = payload.get("tool_name").and_then(Value::as_str);
    match event {
        Some("PreToolUse") if tool == Some("AskUserQuestion") => Mode::Question,
        // AskUserQuestion is already handled in PreToolUse; don't hold it twice.
        Some("PermissionRequest") if tool != Some("AskUserQuestion") => Mode::Permission,
        Some("Stop") if !js::truthy(payload.get("agent_id")) && is_interactive(entrypoint) => {
            Mode::Reply
        }
        _ => Mode::Event,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn picks_modes_like_mode_ts() {
        assert_eq!(
            mode_for(
                &json!({"hook_event_name":"PreToolUse","tool_name":"AskUserQuestion"}),
                None
            ),
            Mode::Question
        );
        assert_eq!(
            mode_for(
                &json!({"hook_event_name":"PermissionRequest","tool_name":"AskUserQuestion"}),
                None
            ),
            Mode::Event
        );
        assert_eq!(
            mode_for(
                &json!({"hook_event_name":"PermissionRequest","tool_name":"Bash"}),
                None
            ),
            Mode::Permission
        );
        assert_eq!(
            mode_for(&json!({"hook_event_name":"Stop"}), None),
            Mode::Reply
        );
        assert_eq!(
            mode_for(&json!({"hook_event_name":"Stop","agent_id":"a1"}), None),
            Mode::Event
        );
        assert_eq!(
            mode_for(&json!({"hook_event_name":"Stop","agent_id":""}), None),
            Mode::Reply
        );
        assert_eq!(
            mode_for(&json!({"hook_event_name":"Stop"}), Some("sdk-cli")),
            Mode::Event
        );
        assert_eq!(mode_for(&json!([1]), None), Mode::Event);
    }
}
