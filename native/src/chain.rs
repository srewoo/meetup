//! Mirrors src/shared/statusLineChain.ts (decode side): the user's original
//! status line travels inside meetUp's command as one base64 argument.

use crate::js;
use serde_json::{Map, Value};

pub const NO_ORIGINAL: &str = "none";

/// Lenient like Node's Buffer.from(s, 'base64'): stops at '=', drops partial bits.
fn base64_decode(s: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(s.len() * 3 / 4);
    let (mut acc, mut bits) = (0u32, 0u32);
    for b in s.bytes() {
        let v = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => break,
        };
        acc = (acc << 6) | u32::from(v);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
            acc &= (1 << bits) - 1;
        }
    }
    out
}

/// The original statusLine object, or None (none, or unreadable).
pub fn decode_original(arg: Option<&str>) -> Option<Map<String, Value>> {
    let arg = arg.filter(|a| !a.is_empty() && *a != NO_ORIGINAL)?;
    if !arg
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'='))
    {
        return None;
    }
    let bytes = base64_decode(arg);
    match serde_json::from_str::<Value>(&String::from_utf8_lossy(&bytes)).ok()? {
        Value::Object(m) => Some(m),
        _ => None,
    }
}

/// Shell command the original status line ran, if it was a command one.
pub fn original_command(original: Option<&Map<String, Value>>) -> Option<String> {
    let o = original?;
    if o.get("type").and_then(Value::as_str) != Some("command") {
        return None;
    }
    let command = o.get("command")?.as_str()?;
    (!js::trim(command).is_empty()).then(|| command.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_what_encode_original_writes() {
        // Buffer.from(JSON.stringify({type:'command',command:'echo hi'})).toString('base64')
        let arg = "eyJ0eXBlIjoiY29tbWFuZCIsImNvbW1hbmQiOiJlY2hvIGhpIn0=";
        assert_eq!(
            original_command(decode_original(Some(arg)).as_ref()).as_deref(),
            Some("echo hi")
        );
    }

    #[test]
    fn none_and_garbage_decode_to_nothing() {
        assert!(decode_original(Some("none")).is_none());
        assert!(decode_original(None).is_none());
        assert!(decode_original(Some("not base64!")).is_none());
        assert!(decode_original(Some("WzFd")).is_none()); // "[1]": not an object
    }

    #[test]
    fn blank_commands_are_ignored() {
        let m = serde_json::from_str(r#"{"type":"command","command":"  "}"#).unwrap();
        assert!(original_command(Some(&m)).is_none());
    }
}
