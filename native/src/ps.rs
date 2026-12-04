//! Mirrors terminalDevice() in src/hook/hook.ts and src/hook/psLine.ts.

/// Parses `ps -o tty=,ppid=` output, e.g. "ttys031 65542" or "?? 65725".
pub fn parse_ps_line(out: &str) -> (Option<String>, i64) {
    let mut parts = crate::js::trim(out).split_whitespace();
    let tty = parts.next().unwrap_or("");
    let ppid = parse_int(parts.next().unwrap_or(""));
    let is_tty = tty
        .strip_prefix("ttys")
        .is_some_and(|d| (1..=4).contains(&d.len()) && d.bytes().all(|b| b.is_ascii_digit()));
    (is_tty.then(|| tty.to_string()), ppid)
}

/// `Number.parseInt(s, 10)`, with NaN as 0 (psLine.ts falls back to 0).
fn parse_int(s: &str) -> i64 {
    let (sign, rest) = match s.as_bytes().first() {
        Some(b'-') => (-1, &s[1..]),
        Some(b'+') => (1, &s[1..]),
        _ => (1, s),
    };
    let digits: String = rest.chars().take_while(char::is_ascii_digit).collect();
    digits.parse::<i64>().map(|n| sign * n).unwrap_or(0)
}

/// Terminal of the Claude session (e.g. "ttys005"), so "Jump" can select the
/// exact Terminal / iTerm tab. Hooks run without a controlling terminal, so
/// walk up to the first ancestor that has one (normally `claude` itself).
#[cfg(unix)]
pub fn terminal_device() -> Option<String> {
    const TTY_HOPS: usize = 4;
    let mut pid = i64::from(std::os::unix::process::parent_id());
    for _ in 0..TTY_HOPS {
        if pid <= 1 {
            break;
        }
        let (tty, ppid) = parse_ps_line(&ps(pid)?);
        if tty.is_some() {
            return tty;
        }
        pid = ppid;
    }
    None
}

#[cfg(not(unix))]
pub fn terminal_device() -> Option<String> {
    None // no ttys; tab jump is macOS-only
}

/// `execFileSync('/bin/ps', …, { timeout: 300 })`: None on error, non-zero exit or timeout.
#[cfg(unix)]
fn ps(pid: i64) -> Option<String> {
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};
    let mut child = Command::new("/bin/ps")
        .args(["-o", "tty=,ppid=", "-p", &pid.to_string()])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let deadline = Instant::now() + Duration::from_millis(300);
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => break,
            Ok(Some(_)) | Err(_) => return None,
            Ok(None) if Instant::now() >= deadline => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(2)),
        }
    }
    let mut out = String::new();
    std::io::Read::read_to_string(&mut child.stdout.take()?, &mut out).ok()?;
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_like_ps_line_ts() {
        assert_eq!(
            parse_ps_line("ttys031 65542\n"),
            (Some("ttys031".into()), 65542)
        );
        assert_eq!(parse_ps_line("?? 65725"), (None, 65725));
        assert_eq!(parse_ps_line(""), (None, 0));
        assert_eq!(parse_ps_line("ttys12345 1"), (None, 1));
    }
}
