//! Mirrors src/shared/config.ts and src/shared/portFile.ts (the parts the hook reads).

use crate::js;
use std::path::PathBuf;
use std::time::Duration;

pub const HOST: [u8; 4] = [127, 0, 0, 1];
pub const AUTH_HEADER: &str = "x-meetup-token";
pub const PORT_ATTEMPTS: f64 = 10.0;
const DEFAULT_PORT: f64 = 47821.0;
/// Fire-and-forget event POSTs never delay Claude Code by more than this.
pub const EVENT_TIMEOUT: Duration = Duration::from_millis(800);
pub const MAX_HOLD_SECONDS: u64 = 120;

/// `process.env.MEETUP_HOME ?? join(homedir(), '.meetup')` (an empty value counts, as with `??`).
pub fn config_dir() -> Option<PathBuf> {
    match std::env::var_os("MEETUP_HOME") {
        Some(dir) => Some(PathBuf::from(dir)),
        #[allow(deprecated)] // correct on Windows since Rust 1.85 (USERPROFILE), like os.homedir()
        None => std::env::home_dir().map(|h| h.join(".meetup")),
    }
}

/// `readFileSync(TOKEN_FILE, 'utf8').trim()`.
pub fn read_token() -> Option<String> {
    let raw = std::fs::read(config_dir()?.join("token")).ok()?;
    Some(js::trim(&String::from_utf8_lossy(&raw)).to_string())
}

/// `Number(process.env.MEETUP_PORT ?? 47821)`; None where JS has NaN.
fn first_port() -> Option<f64> {
    match std::env::var("MEETUP_PORT") {
        Ok(v) => js::number(&v),
        Err(std::env::VarError::NotPresent) => Some(DEFAULT_PORT),
        Err(std::env::VarError::NotUnicode(_)) => None,
    }
}

/// portFile.ts readPort: the bound port if it lies in meetUp's range, else the first.
/// None when no connectable port results (Node would fail the request the same way).
pub fn read_port() -> Option<u16> {
    let first = first_port()?;
    let recorded = config_dir()
        .and_then(|d| std::fs::read(d.join("port")).ok())
        .and_then(|raw| js::number(&String::from_utf8_lossy(&raw)));
    let port = match recorded {
        Some(n) if n.fract() == 0.0 && n >= first && n < first + PORT_ATTEMPTS => n,
        _ => first,
    };
    (port.fract() == 0.0 && (1.0..=65535.0).contains(&port)).then_some(port as u16)
}
