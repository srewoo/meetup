//! JavaScript semantics needed for byte-identical output with the TS scripts.

use serde_json::{Map, Number, Value};

/// `String.prototype.trim()` whitespace (WhiteSpace + LineTerminator).
fn is_js_space(c: char) -> bool {
    matches!(
        c,
        '\t' | '\n' | '\u{b}' | '\u{c}' | '\r' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'
            ..='\u{200a}'
                | '\u{2028}'
                | '\u{2029}'
                | '\u{202f}'
                | '\u{205f}'
                | '\u{3000}'
                | '\u{feff}'
    )
}

pub fn trim(s: &str) -> &str {
    s.trim_matches(is_js_space)
}

/// `s.length` (UTF-16 code units).
pub fn utf16_len(s: &str) -> usize {
    s.chars().map(char::len_utf16).sum()
}

/// `s.slice(0, max)`. A surrogate pair straddling the cut is dropped whole
/// (JS would keep half of it; that only differs for astral characters exactly at the limit).
pub fn utf16_prefix(s: &str, max: usize) -> &str {
    let mut units = 0;
    for (i, c) in s.char_indices() {
        units += c.len_utf16();
        if units > max {
            return &s[..i];
        }
    }
    s
}

/// JS truthiness of a JSON value (`undefined` = None).
pub fn truthy(v: Option<&Value>) -> bool {
    match v {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().is_some_and(|f| f != 0.0),
        Some(Value::String(s)) => !s.is_empty(),
        Some(_) => true,
    }
}

/// `typeof v === 'object' && v !== null && !Array.isArray(v)`.
pub fn obj(v: Option<&Value>) -> Option<&Map<String, Value>> {
    v.and_then(Value::as_object)
}

/// Canonical array index ("0", "1", … < 2^32 - 1): JS objects list these first, ascending.
fn array_index(key: &str) -> Option<u32> {
    if key.is_empty()
        || (key.len() > 1 && key.starts_with('0'))
        || !key.bytes().all(|b| b.is_ascii_digit())
    {
        return None;
    }
    key.parse::<u32>().ok().filter(|&n| n != u32::MAX)
}

/// A number as JSON.parse → JSON.stringify would round-trip it: every value
/// is a double, and integral ones print without a fraction.
fn normalize_number(n: &Number) -> Value {
    let Some(f) = n.as_f64() else {
        return Value::Number(n.clone());
    };
    if f.fract() != 0.0 || !f.is_finite() {
        return Value::from(f);
    }
    // JS holds every number as a double (big integers round) and prints
    // integral ones in full below 1e21. i64/u64 cover all but 1.8e19..1e21,
    // where serde's exponent form still parses to the same double.
    const I64_END: f64 = 9_223_372_036_854_775_808.0; // 2^63
    const U64_END: f64 = 18_446_744_073_709_551_616.0; // 2^64
    if (-I64_END..I64_END).contains(&f) {
        Value::from(f as i64)
    } else if (0.0..U64_END).contains(&f) {
        Value::from(f as u64)
    } else {
        Value::from(f)
    }
}

/// Reorders keys and normalises numbers the way a JS engine holds parsed JSON,
/// so `serde_json::to_string` matches `JSON.stringify` byte for byte.
pub fn normalize(v: Value) -> Value {
    match v {
        Value::Number(n) => normalize_number(&n),
        Value::Array(a) => Value::Array(a.into_iter().map(normalize).collect()),
        Value::Object(m) => {
            let mut indexed: Vec<(u32, String, Value)> = Vec::new();
            let mut named: Vec<(String, Value)> = Vec::new();
            for (k, val) in m {
                match array_index(&k) {
                    Some(i) => indexed.push((i, k, normalize(val))),
                    None => named.push((k, normalize(val))),
                }
            }
            indexed.sort_by_key(|(i, _, _)| *i);
            let mut out = Map::new();
            out.extend(indexed.into_iter().map(|(_, k, v)| (k, v)));
            out.extend(named);
            Value::Object(out)
        }
        other => other,
    }
}

/// `JSON.stringify` of a normalised value.
pub fn stringify(v: &Value) -> String {
    serde_json::to_string(v).unwrap_or_default()
}

/// Every character from U+007F up written as `\uXXXX` (UTF-16 units), like
/// decision.ts serializeOutput: survives any Windows console code page.
pub fn escape_non_ascii(json: &str) -> String {
    let mut out = String::with_capacity(json.len());
    let mut units = [0u16; 2];
    for c in json.chars() {
        if (c as u32) < 0x7f {
            out.push(c);
            continue;
        }
        for u in c.encode_utf16(&mut units) {
            out.push_str(&format!("\\u{:04x}", u));
        }
    }
    out
}

/// `Number(s)` for config values (ports): None where JS would give NaN.
pub fn number(s: &str) -> Option<f64> {
    let t = trim(s);
    if t.is_empty() {
        return Some(0.0);
    }
    for (prefix, radix) in [
        ("0x", 16),
        ("0X", 16),
        ("0o", 8),
        ("0O", 8),
        ("0b", 2),
        ("0B", 2),
    ] {
        if let Some(digits) = t.strip_prefix(prefix) {
            return u64::from_str_radix(digits, radix).ok().map(|n| n as f64);
        }
    }
    match t.trim_start_matches(['+', '-']) {
        "Infinity" => {
            return Some(if t.starts_with('-') {
                f64::NEG_INFINITY
            } else {
                f64::INFINITY
            })
        }
        rest if rest
            .chars()
            .any(|c| c.is_ascii_alphabetic() && c != 'e' && c != 'E') =>
        {
            return None
        }
        _ => {}
    }
    t.parse::<f64>().ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn orders_index_keys_first_like_js() {
        let v = normalize(serde_json::from_str(r#"{"b":1,"10":2,"2":3,"a":4,"01":5}"#).unwrap());
        assert_eq!(stringify(&v), r#"{"2":3,"10":2,"b":1,"a":4,"01":5}"#);
    }

    #[test]
    fn prints_integral_floats_as_integers() {
        assert_eq!(
            stringify(&normalize(json!([5.0, 1.5, -0.0, 7]))),
            "[5,1.5,0,7]"
        );
        // Beyond 2^53 JS rounds to the nearest double: 12345678901234567 → 12345678901234568.
        assert_eq!(
            stringify(&normalize(
                serde_json::from_str("12345678901234567").unwrap()
            )),
            "12345678901234568"
        );
    }

    #[test]
    fn escapes_from_del_upwards_in_utf16_units() {
        assert_eq!(
            escape_non_ascii("a\u{7f}é🚀"),
            "a\\u007f\\u00e9\\ud83d\\ude80"
        );
    }

    #[test]
    fn slices_and_measures_in_utf16_units() {
        assert_eq!(utf16_len("a🚀"), 3);
        assert_eq!(utf16_prefix("abc", 2), "ab");
        assert_eq!(utf16_prefix("a🚀b", 2), "a");
    }

    #[test]
    fn trims_js_whitespace_only() {
        assert_eq!(trim("\u{feff} x \u{a0}"), "x");
        assert_eq!(trim("\u{85}x"), "\u{85}x");
    }

    #[test]
    fn js_truthiness() {
        assert!(!truthy(None));
        assert!(!truthy(Some(&json!(""))));
        assert!(!truthy(Some(&json!(0))));
        assert!(truthy(Some(&json!({}))));
        assert!(truthy(Some(&json!("x"))));
    }

    #[test]
    fn number_like_js() {
        assert_eq!(number(""), Some(0.0));
        assert_eq!(number(" 47821 "), Some(47821.0));
        assert_eq!(number("0x10"), Some(16.0));
        assert_eq!(number("abc"), None);
        assert_eq!(number("1e3"), Some(1000.0));
    }
}
