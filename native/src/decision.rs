//! Mirrors src/hook/decision.ts and the brokerReply schema (src/shared/brokerReply.ts).
//! None means "print nothing": Claude Code falls back to its normal prompt (fail-open).

use crate::js;
use serde_json::{json, Map, Value};

const DEFAULT_DENY: &str = "The user denied this from the meetUp widget.";
const MAX_MESSAGE: usize = 8000;
const MAX_PERMISSIONS: usize = 20;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Resolution {
    Allow,
    Deny,
    Answer,
    Reply,
    Handoff,
}

#[derive(Debug)]
pub struct Reply {
    pub resolution: Resolution,
    pub answers: Option<Map<String, Value>>,
    pub message: Option<String>,
    /// allow: permission updates to apply as well ("always allow").
    pub permissions: Option<Vec<Value>>,
}

/// zod strictObject({ resolution: enum, answers?: record<string,string>, message?: string ≤ 8000,
/// permissions?: array<object> ≤ 20 }).
pub fn parse_reply(raw: &str) -> Option<Reply> {
    let value: Value = serde_json::from_str(raw).ok()?;
    let map = value.as_object()?;
    if map.keys().any(|k| {
        !matches!(
            k.as_str(),
            "resolution" | "answers" | "message" | "permissions"
        )
    }) {
        return None;
    }
    let resolution = match map.get("resolution")?.as_str()? {
        "allow" => Resolution::Allow,
        "deny" => Resolution::Deny,
        "answer" => Resolution::Answer,
        "reply" => Resolution::Reply,
        "handoff" => Resolution::Handoff,
        _ => return None,
    };
    let answers = match map.get("answers") {
        None => None,
        Some(Value::Object(a)) if a.values().all(Value::is_string) => Some(a.clone()),
        Some(_) => return None,
    };
    let message = match map.get("message") {
        None => None,
        Some(Value::String(m)) if js::utf16_len(m) <= MAX_MESSAGE => Some(m.clone()),
        Some(_) => return None,
    };
    let permissions = match map.get("permissions") {
        None => None,
        Some(Value::Array(p)) if p.len() <= MAX_PERMISSIONS && p.iter().all(Value::is_object) => {
            Some(p.clone())
        }
        Some(_) => return None,
    };
    Some(Reply {
        resolution,
        answers,
        message,
        permissions,
    })
}

fn trimmed_message(reply: &Reply) -> &str {
    reply.message.as_deref().map(js::trim).unwrap_or("")
}

pub fn permission_output(reply: &Reply) -> Option<Value> {
    match reply.resolution {
        Resolution::Allow => {
            // { behavior: 'allow', ...always }: updatedPermissions only when there are any.
            let mut decision = Map::new();
            decision.insert("behavior".into(), json!("allow"));
            if let Some(p) = reply.permissions.as_ref().filter(|p| !p.is_empty()) {
                decision.insert("updatedPermissions".into(), Value::Array(p.clone()));
            }
            Some(json!({
                "hookSpecificOutput": { "hookEventName": "PermissionRequest", "decision": decision }
            }))
        }
        Resolution::Deny => {
            let note = trimmed_message(reply);
            let message = if note.is_empty() {
                DEFAULT_DENY.to_string()
            } else {
                format!("The user denied this from meetUp and said: {note}")
            };
            Some(json!({
                "hookSpecificOutput": { "hookEventName": "PermissionRequest", "decision": { "behavior": "deny", "message": message } }
            }))
        }
        _ => None,
    }
}

pub fn question_output(reply: &Reply, tool_input: Option<&Value>) -> Option<Value> {
    match (reply.resolution, &reply.answers, js::obj(tool_input)) {
        (Resolution::Answer, Some(answers), Some(input)) => {
            // { ...toolInput, answers }: an existing "answers" key keeps its position.
            let mut updated = input.clone();
            updated.insert("answers".into(), Value::Object(answers.clone()));
            Some(json!({
                "hookSpecificOutput": { "hookEventName": "PreToolUse", "permissionDecision": "allow", "updatedInput": updated }
            }))
        }
        (Resolution::Deny, _, _) => Some(json!({
            "hookSpecificOutput": {
                "hookEventName": "PreToolUse",
                "permissionDecision": "deny",
                "permissionDecisionReason": "The user dismissed this question from the meetUp widget."
            }
        })),
        _ => None,
    }
}

/// Stop hook: blocking with a reason makes Claude continue with it as the next instruction.
pub fn reply_output(reply: &Reply) -> Option<Value> {
    if reply.resolution != Resolution::Reply {
        return None;
    }
    let text = trimmed_message(reply);
    (!text.is_empty()).then(|| json!({ "decision": "block", "reason": format!("The user replied from the meetUp widget:\n\n{text}") }))
}

/// serializeOutput: JSON with every non-ASCII character as a \uXXXX escape.
pub fn serialize_output(out: Value) -> String {
    js::escape_non_ascii(&js::stringify(&js::normalize(out)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reply(raw: &str) -> Reply {
        parse_reply(raw).expect("valid reply")
    }

    #[test]
    fn rejects_unknown_keys_bad_types_and_long_messages() {
        assert!(parse_reply(r#"{"resolution":"allow","x":1}"#).is_none());
        assert!(parse_reply(r#"{"resolution":"maybe"}"#).is_none());
        assert!(parse_reply(r#"{"resolution":"answer","answers":{"q":1}}"#).is_none());
        assert!(parse_reply(r#"{"resolution":"deny","message":null}"#).is_none());
        let long = format!(
            r#"{{"resolution":"deny","message":"{}"}}"#,
            "x".repeat(8001)
        );
        assert!(parse_reply(&long).is_none());
    }

    #[test]
    fn always_allow_echoes_the_permission_updates() {
        let raw = r#"{"resolution":"allow","permissions":[{"type":"addRules","rules":[{"toolName":"Bash","ruleContent":"npm run *"}],"behavior":"allow","destination":"localSettings"}]}"#;
        let out = permission_output(&reply(raw)).unwrap();
        let decision = &out["hookSpecificOutput"]["decision"];
        assert_eq!(decision["behavior"], "allow");
        assert_eq!(
            decision["updatedPermissions"][0]["rules"][0]["ruleContent"],
            "npm run *"
        );
        let plain =
            permission_output(&reply(r#"{"resolution":"allow","permissions":[]}"#)).unwrap();
        assert!(plain["hookSpecificOutput"]["decision"]
            .get("updatedPermissions")
            .is_none());
        assert!(parse_reply(r#"{"resolution":"allow","permissions":[1]}"#).is_none());
        assert!(parse_reply(r#"{"resolution":"allow","permissions":{}}"#).is_none());
    }

    #[test]
    fn deny_uses_the_trimmed_note_or_the_default() {
        let out =
            permission_output(&reply(r#"{"resolution":"deny","message":"  use pnpm "}"#)).unwrap();
        assert_eq!(
            out["hookSpecificOutput"]["decision"]["message"],
            "The user denied this from meetUp and said: use pnpm"
        );
        let out = permission_output(&reply(r#"{"resolution":"deny","message":"   "}"#)).unwrap();
        assert_eq!(
            out["hookSpecificOutput"]["decision"]["message"],
            DEFAULT_DENY
        );
    }

    #[test]
    fn answers_merge_into_object_tool_input_only() {
        let r = reply(r#"{"resolution":"answer","answers":{"Q":"A"}}"#);
        assert!(question_output(&r, Some(&json!([1]))).is_none());
        let out =
            question_output(&r, Some(&json!({"questions": [], "answers": {"old": "x"}}))).unwrap();
        assert_eq!(
            out["hookSpecificOutput"]["updatedInput"]["answers"],
            json!({"Q": "A"})
        );
    }

    #[test]
    fn blank_reply_prints_nothing() {
        assert!(reply_output(&reply(r#"{"resolution":"reply","message":" "}"#)).is_none());
    }

    #[test]
    fn serializes_like_decision_ts() {
        let out = reply_output(&reply(r#"{"resolution":"reply","message":"ship it ✓"}"#)).unwrap();
        assert_eq!(
            serialize_output(out),
            r#"{"decision":"block","reason":"The user replied from the meetUp widget:\n\nship it \u2713"}"#
        );
    }
}
