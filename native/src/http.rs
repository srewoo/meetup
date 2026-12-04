//! Mirrors src/hook/post.ts: token-authenticated POST to the app on 127.0.0.1.
//! Like Node's `timeout` option, the timeout is an idle timeout on the socket
//! (connect, each write, each read), not a total deadline, so a long-held
//! /prompt survives as long as the server holds it under the limit.

use crate::config::{AUTH_HEADER, HOST};
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::time::Duration;

/// Node rejects header values outside tab / 0x20–0x7E / 0x80–0xFF.
fn header_value_ok(v: &str) -> bool {
    v.chars().all(|c| c == '\t' || (' '..='~').contains(&c))
}

/// Response body on HTTP 200; None on any failure, timeout or other status.
pub fn post(port: u16, path: &str, body: &str, token: &str, timeout: Duration) -> Option<String> {
    if !header_value_ok(token) {
        return None;
    }
    let addr = SocketAddr::from((HOST, port));
    let mut stream = TcpStream::connect_timeout(&addr, timeout).ok()?;
    stream.set_read_timeout(Some(timeout)).ok()?;
    stream.set_write_timeout(Some(timeout)).ok()?;
    let _ = stream.set_nodelay(true);
    // Host must be exactly "127.0.0.1:<port>": the server checks it (DNS-rebinding guard).
    let head = format!(
        "POST {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\ncontent-type: application/json\r\ncontent-length: {}\r\n{AUTH_HEADER}: {token}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    stream.write_all(head.as_bytes()).ok()?;
    stream.write_all(body.as_bytes()).ok()?;
    read_response(&mut stream)
}

struct Head {
    status: u16,
    body_start: usize,
    length: Option<usize>,
    chunked: bool,
}

fn parse_head(buf: &[u8]) -> Option<Head> {
    let end = buf.windows(4).position(|w| w == b"\r\n\r\n")?;
    let text = std::str::from_utf8(&buf[..end]).ok()?;
    let mut lines = text.split("\r\n");
    let status = lines.next()?.split(' ').nth(1)?.parse().ok()?;
    let mut head = Head {
        status,
        body_start: end + 4,
        length: None,
        chunked: false,
    };
    for line in lines {
        let Some((name, value)) = line.split_once(':') else {
            continue;
        };
        let value = value.trim();
        if name.eq_ignore_ascii_case("content-length") {
            head.length = value.parse().ok();
        } else if name.eq_ignore_ascii_case("transfer-encoding") {
            head.chunked = value.to_ascii_lowercase().contains("chunked");
        }
    }
    Some(head)
}

/// Decodes a complete chunked body; None until the terminating chunk has arrived.
fn dechunk(mut data: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    loop {
        let line_end = data.windows(2).position(|w| w == b"\r\n")?;
        let size_text = std::str::from_utf8(&data[..line_end]).ok()?;
        let size = usize::from_str_radix(size_text.split(';').next()?.trim(), 16).ok()?;
        data = &data[line_end + 2..];
        if size == 0 {
            return Some(out);
        }
        if data.len() < size + 2 {
            return None;
        }
        out.extend_from_slice(&data[..size]);
        data = &data[size + 2..];
    }
}

/// The body once complete per the headers.
fn complete_body(buf: &[u8], head: &Head) -> Option<Vec<u8>> {
    let body = &buf[head.body_start..];
    if head.chunked {
        return dechunk(body);
    }
    head.length
        .filter(|&n| body.len() >= n)
        .map(|n| body[..n].to_vec())
}

fn read_response(stream: &mut TcpStream) -> Option<String> {
    let mut buf = Vec::new();
    let mut chunk = [0u8; 16 * 1024];
    let mut head: Option<Head> = None;
    loop {
        if head.is_none() {
            head = parse_head(&buf);
        }
        if let Some(h) = &head {
            if let Some(body) = complete_body(&buf, h) {
                return finish(h.status, &body);
            }
        }
        match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => buf.extend_from_slice(&chunk[..n]),
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => return None, // includes the idle timeout
        }
    }
    // Connection closed: without a length, the body is whatever arrived.
    let h = head.or_else(|| parse_head(&buf))?;
    if h.chunked || h.length.is_some() {
        return None; // truncated
    }
    finish(h.status, &buf[h.body_start..])
}

fn finish(status: u16, body: &[u8]) -> Option<String> {
    (status == 200).then(|| String::from_utf8_lossy(body).into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_chunked_bodies() {
        assert_eq!(
            dechunk(b"3\r\nabc\r\n2\r\nde\r\n0\r\n\r\n").unwrap(),
            b"abcde"
        );
        assert!(dechunk(b"3\r\nab").is_none());
    }

    #[test]
    fn parses_status_and_length() {
        let h = parse_head(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok").unwrap();
        assert_eq!((h.status, h.length, h.chunked), (200, Some(2), false));
    }

    #[test]
    fn rejects_tokens_that_would_inject_headers() {
        assert!(!header_value_ok("abc\r\nx: y"));
        assert!(header_value_ok(&"c".repeat(64)));
    }
}
