//! magic-color core — the Rust port of the pure level-generation/evaluation core (Track F).
//!
//! One crate, two targets: `cargo build --release` produces the native `bake` CLI (offline
//! level bake), `wasm-pack build` produces the in-browser worker module. All shared logic is
//! target-agnostic; platform slivers (threads, IO, JS bindings) live behind `cfg`.
//!
//! This crate is the only implementation of the game rules. The app reaches it through the wasm,
//! and the JS core it was ported from is gone. The `exe/test` gate pins it with golden vectors and
//! compares its searches with a brute-force reference.

pub mod difficulty;
pub mod engine;
pub mod funnels;
pub mod generator;
pub mod hidden;
pub mod ice;
pub mod jsnum;
pub mod live;
pub mod mechanics;
mod node_store;
pub mod overlays;
pub mod progression;
pub mod rng;
pub mod search;
pub mod session;
pub mod solver;
pub mod state;
pub mod stuck;
pub mod types;

#[cfg(target_arch = "wasm32")]
mod wasm;

/// Crate version, exposed on both targets so provenance / diagnostics can name the core build.
pub const CORE_VERSION: &str = env!("CARGO_PKG_VERSION");
