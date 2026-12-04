//! Reads stdin the way the TS scripts do (chunked, with a size cap).

use std::io::Read;

const CHUNK: usize = 64 * 1024;

pub enum Overflow {
    /// hook.ts: too much input is an error (fail-open, print nothing).
    Fail,
    /// statusline.ts: stop reading and use what arrived (the overflowing chunk is dropped).
    Truncate,
}

pub fn read(max: usize, overflow: Overflow) -> Option<String> {
    let mut stdin = std::io::stdin().lock();
    let mut data = Vec::new();
    let mut buf = vec![0u8; CHUNK];
    loop {
        let n = match stdin.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => n,
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => return None,
        };
        if data.len() + n > max {
            match overflow {
                Overflow::Fail => return None,
                Overflow::Truncate => break,
            }
        }
        data.extend_from_slice(&buf[..n]);
    }
    // Buffer#toString('utf8'): invalid sequences become U+FFFD.
    Some(String::from_utf8_lossy(&data).into_owned())
}
