//! Status-line relay (replaces statusline.js; same contract, see src/hook/statusline.ts).
//! The user's terminal must look exactly as before meetUp: the original
//! status-line command (argv[1]) runs with the same stdin and owns stdout,
//! while usage is relayed to the app in parallel, fire-and-forget (300 ms).

use meetup_native::chain::{decode_original, original_command};
use meetup_native::{config, http, stdin, usage};
use std::io::Write;
use std::process::{Command, Stdio};
use std::time::Duration;

const MAX_STDIN_BYTES: usize = 1_000_000;
const RELAY_TIMEOUT: Duration = Duration::from_millis(300);
const SELF_TEST: &str = concat!("meetup-statusline ok ", env!("CARGO_PKG_VERSION"));

fn relay(raw: &str) {
    let Some(body) = usage::usage_body(raw) else {
        return;
    };
    let (Some(token), Some(port)) = (config::read_token(), config::read_port()) else {
        return;
    };
    http::post(port, "/usage", &body, &token, RELAY_TIMEOUT);
}

/// Runs the user's original status line; its stdout and stderr are ours.
fn run_original(command: &str, raw: &str) {
    let shell = if cfg!(windows) { "bash" } else { "/bin/sh" }; // Claude Code uses Git Bash on Windows
    let Ok(mut child) = Command::new(shell)
        .args(["-c", command])
        .stdin(Stdio::piped())
        .stdout(Stdio::inherit())
        .stderr(Stdio::inherit())
        .spawn()
    else {
        return;
    };
    if let Some(mut input) = child.stdin.take() {
        let raw = raw.to_owned();
        // The original may exit without reading stdin; a broken pipe is fine.
        std::thread::spawn(move || {
            let _ = input.write_all(raw.as_bytes());
        });
    }
    let _ = child.wait();
}

fn main() {
    let arg = std::env::args().nth(1);
    if arg.as_deref() == Some("--self-test") {
        println!("{SELF_TEST}");
        return;
    }
    let raw = stdin::read(MAX_STDIN_BYTES, stdin::Overflow::Truncate).unwrap_or_default();
    let command = original_command(decode_original(arg.as_deref()).as_ref());
    let relayed = {
        let raw = raw.clone();
        std::thread::spawn(move || relay(&raw))
    };
    if let Some(command) = command {
        run_original(&command, &raw);
    }
    let _ = relayed.join();
    std::process::exit(0);
}
