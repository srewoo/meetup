//! Mirrors src/hook/usageBody.ts and src/hook/statsBody.ts: only what meetUp
//! shows leaves the machine's status line (never paths, cwd or transcript).
//! `undefined` fields are simply never inserted, as JSON.stringify drops them.

use crate::js;
use serde_json::{Map, Value};

type Obj = Map<String, Value>;

fn put(m: &mut Obj, key: &str, v: Option<Value>) {
    if let Some(v) = v {
        m.insert(key.into(), v);
    }
}

fn get<'a>(o: Option<&'a Obj>, key: &str) -> Option<&'a Value> {
    o.and_then(|o| o.get(key))
}

fn num(v: Option<&Value>) -> Option<Value> {
    let f = v?.as_f64()?;
    (f.is_finite() && f >= 0.0).then(|| v.cloned()).flatten()
}

fn int(v: Option<&Value>) -> Option<Value> {
    let f = v?.as_f64()?;
    (f.is_finite() && f.fract() == 0.0 && f >= 0.0)
        .then(|| v.cloned())
        .flatten()
}

fn int_truthy(v: Option<&Value>) -> Option<Value> {
    int(v).filter(|n| n.as_f64() != Some(0.0))
}

fn bool_of(v: Option<&Value>) -> Option<Value> {
    v.filter(|v| v.is_boolean()).cloned()
}

fn text(v: Option<&Value>, max: usize) -> Option<Value> {
    let s = v?.as_str().filter(|s| !s.is_empty())?;
    Some(Value::String(js::utf16_prefix(s, max).to_string()))
}

fn matches_word(s: &str, max: usize, ok: impl Fn(u8) -> bool) -> bool {
    (1..=max).contains(&s.len()) && s.bytes().all(ok)
}

/// /^[A-Za-z0-9_-]{1,32}$/
fn word(v: Option<&Value>) -> Option<Value> {
    let s = v?.as_str()?;
    matches_word(s, 32, |b| {
        b.is_ascii_alphanumeric() || b == b'_' || b == b'-'
    })
    .then(|| Value::String(s.into()))
}

fn pr_of(v: Option<&Value>) -> Option<Value> {
    let pr = js::obj(v);
    let number = int_truthy(get(pr, "number"))?;
    let url = get(pr, "url")?
        .as_str()
        .filter(|u| u.starts_with("https://") && js::utf16_len(u) <= 500)?;
    let mut out = Obj::new();
    out.insert("number".into(), number);
    out.insert("url".into(), Value::String(url.into()));
    put(&mut out, "review_state", word(get(pr, "review_state")));
    Some(Value::Object(out))
}

/// statsOf; None when every field is undefined.
pub fn stats_of(json: &Obj) -> Option<Value> {
    let cost = js::obj(json.get("cost"));
    let cache = js::obj(json.get("prompt_cache"));
    let mut s = Obj::new();
    put(&mut s, "name", text(json.get("session_name"), 200));
    put(&mut s, "cost_usd", num(get(cost, "total_cost_usd")));
    put(&mut s, "duration_ms", num(get(cost, "total_duration_ms")));
    put(
        &mut s,
        "api_duration_ms",
        num(get(cost, "total_api_duration_ms")),
    );
    put(&mut s, "lines_added", int(get(cost, "total_lines_added")));
    put(
        &mut s,
        "lines_removed",
        int(get(cost, "total_lines_removed")),
    );
    put(
        &mut s,
        "effort",
        word(get(js::obj(json.get("effort")), "level")),
    );
    put(&mut s, "fast_mode", bool_of(json.get("fast_mode")));
    put(
        &mut s,
        "thinking",
        bool_of(get(js::obj(json.get("thinking")), "enabled")),
    );
    put(&mut s, "cache_warm", bool_of(get(cache, "warm")));
    put(
        &mut s,
        "cache_expires_at",
        int_truthy(get(cache, "expires_at")),
    );
    put(&mut s, "pr", pr_of(json.get("pr")));
    put(
        &mut s,
        "worktree",
        text(get(js::obj(json.get("workspace")), "git_worktree"), 200),
    );
    put(
        &mut s,
        "agent",
        text(get(js::obj(json.get("agent")), "name"), 200),
    );
    (!s.is_empty()).then_some(Value::Object(s))
}

/// rate_limits.spend_limit, or None.
pub fn spend_of(v: Option<&Value>) -> Option<Value> {
    let s = js::obj(v);
    let used = num(get(s, "used_percentage"))?;
    let resets = int_truthy(get(s, "resets_at"))?;
    let mut out = Obj::new();
    out.insert("used_percentage".into(), used);
    out.insert("resets_at".into(), resets);
    put(&mut out, "used_usd", num(get(s, "used_usd")));
    put(&mut out, "limit_usd", num(get(s, "limit_usd")));
    let period = get(s, "period")
        .and_then(Value::as_str)
        .filter(|p| matches_word(p, 20, |b| b.is_ascii_lowercase() || b == b'_'));
    put(&mut out, "period", period.map(|p| Value::String(p.into())));
    Some(Value::Object(out))
}

fn window_of(v: Option<&Value>) -> Option<Value> {
    let w = js::obj(v)?;
    let mut out = Obj::new();
    put(
        &mut out,
        "used_percentage",
        w.get("used_percentage").cloned(),
    );
    put(&mut out, "resets_at", w.get("resets_at").cloned());
    Some(Value::Object(out))
}

fn context_of(json: &Obj) -> Option<Value> {
    let cw = js::obj(json.get("context_window"))?;
    let used = cw.get("used_percentage").filter(|v| v.is_number())?;
    let size = cw.get("context_window_size").filter(|v| v.is_number())?;
    let mut out = Obj::new();
    out.insert("used_percentage".into(), used.clone());
    out.insert("window_size".into(), size.clone());
    let model = get(js::obj(json.get("model")), "id").filter(|m| m.is_string());
    put(&mut out, "model", model.cloned());
    Some(Value::Object(out))
}

/// The relay body, or None when there is nothing worth sending.
pub fn usage_body(raw: &str) -> Option<String> {
    let parsed: Value = serde_json::from_str(raw).ok()?;
    let json = parsed.as_object()?;
    let limits = js::obj(json.get("rate_limits"));
    let mut rate = Obj::new();
    put(&mut rate, "five_hour", window_of(get(limits, "five_hour")));
    put(&mut rate, "seven_day", window_of(get(limits, "seven_day")));
    put(
        &mut rate,
        "spend_limit",
        spend_of(get(limits, "spend_limit")),
    );
    let session_id = json.get("session_id").filter(|v| v.is_string());
    // Per-session data is useless without the session it belongs to.
    let context = session_id.and_then(|_| context_of(json));
    let stats = session_id.and_then(|_| stats_of(json));
    if rate.is_empty() && context.is_none() && stats.is_none() {
        return None;
    }
    let mut body = Obj::new();
    put(&mut body, "session_id", session_id.cloned());
    put(
        &mut body,
        "rate_limits",
        (!rate.is_empty()).then_some(Value::Object(rate)),
    );
    put(&mut body, "context", context);
    put(&mut body, "stats", stats);
    Some(js::stringify(&js::normalize(Value::Object(body))))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_only_what_the_widget_shows() {
        let raw = r#"{"session_id":"s","cwd":"/secret","transcript_path":"/x","context_window":{"used_percentage":37,"context_window_size":1000000},"model":{"id":"m"},"rate_limits":{"five_hour":{"used_percentage":86,"resets_at":5}}}"#;
        assert_eq!(
            usage_body(raw).unwrap(),
            r#"{"session_id":"s","rate_limits":{"five_hour":{"used_percentage":86,"resets_at":5}},"context":{"used_percentage":37,"window_size":1000000,"model":"m"}}"#
        );
    }

    #[test]
    fn drops_per_session_data_without_a_session() {
        assert!(
            usage_body(r#"{"context_window":{"used_percentage":1,"context_window_size":2}}"#)
                .is_none()
        );
    }

    #[test]
    fn validates_stats_fields() {
        let raw = r#"{"session_id":"s","cost":{"total_cost_usd":-1,"total_lines_added":5.0},"pr":{"number":3,"url":"http://x"},"effort":{"level":"x y"}}"#;
        assert_eq!(
            usage_body(raw).unwrap(),
            r#"{"session_id":"s","stats":{"lines_added":5}}"#
        );
    }
}
