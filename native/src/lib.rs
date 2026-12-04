//! Native ports of meetUp's hook-side TypeScript (src/hook, src/shared).
//!
//! Every module mirrors one TS file and keeps its behaviour, including the
//! JavaScript quirks that shape the bytes on the wire (UTF-16 lengths, JS
//! truthiness, JSON.stringify key order). test/nativeParity.test.ts runs the
//! TS scripts and these binaries side by side and compares their output.

pub mod chain;
pub mod config;
pub mod decision;
pub mod http;
pub mod js;
pub mod mode;
pub mod ps;
pub mod stdin;
pub mod usage;
