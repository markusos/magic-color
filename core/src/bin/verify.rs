//! Post-F6 release gate — the native replacement for `scripts/verify-bake.ts`. With the
//! gameplay rules living only in the core, "replay under JS rules" is meaningless (there is no
//! second implementation), so G3/G4 become a core SELF-CHECK of the emitted artifacts: an
//! independent pass (separate from the bake that wrote them) that catches a serialization bug,
//! a corrupted board, or a golden line that doesn't actually win.
//!
//!   G3 — golden winning-line replay: each level's committed line, replayed through the
//!        core's own `plan_tap` (capped pours + reveals + funnel/ice rules), must win in
//!        EXACTLY `optimal` pours with nothing left concealed or frozen.
//!   G4 — committed-level statics: board shape sane, no pre-completed (degenerate) tube, a
//!        `requiresPresence` mechanic actually present, `par ≥ 1`, and `twoStarMax > optimal`.
//!
//! Usage: verify <bake-out-dir>   (reads levels.json + golden-lines.json)
//! Exits non-zero naming the first offending level.

use std::collections::HashSet;

use magic_color_core::engine::is_complete;
use magic_color_core::solver::key_without_overlays;
use magic_color_core::types::NO_COLOR;

#[path = "shared/level_file.rs"]
mod level_file;
use level_file::{read_levels, read_lines, Board, Level};

fn fail(level: usize, msg: &str) -> ! {
    eprintln!("FAIL L{level}: {msg}");
    std::process::exit(1);
}

fn decode(l: &Level) -> Board {
    l.board().unwrap_or_else(|msg| fail(l.level, &msg))
}

fn main() {
    let dir = std::env::args().nth(1).unwrap_or_else(|| {
        eprintln!("usage: verify <bake-out-dir>");
        std::process::exit(2);
    });
    let levels = read_levels(&dir);
    let lines = read_lines(&dir);

    for l in &levels {
        let board = decode(l);
        let Board {
            state,
            funnels,
            ice,
            ..
        } = &board;

        // --- G4: static checks ---
        if state.tubes.iter().all(|t| is_complete(t, state.capacity)) {
            fail(l.level, "board already won");
        }
        if state
            .tubes
            .iter()
            .any(|t| !t.is_empty() && is_complete(t, state.capacity))
        {
            fail(l.level, "degenerate: a tube is pre-completed at start");
        }
        if l.par < 1 {
            fail(l.level, "par < 1");
        }
        if l.two_star_max <= l.optimal {
            fail(
                l.level,
                &format!("twoStarMax {} <= optimal {}", l.two_star_max, l.optimal),
            );
        }
        if l.mechanics.iter().any(|m| m == "funnel") && funnels.iter().all(|&f| f == NO_COLOR) {
            fail(l.level, "funnel chapter level shows no funnel");
        }
        if l.mechanics.iter().any(|m| m == "ice") && ice.iter().all(|t| t.trigger == NO_COLOR) {
            fail(l.level, "ice chapter level shows no ice");
        }

        // --- G3: golden-line replay through the core's own tap rules ---
        let Some(line) = lines.get(&l.level) else {
            fail(
                l.level,
                "no golden line, so nothing proves that the board can be won",
            );
        };
        if let Err(msg) = board.replay(line) {
            fail(l.level, &msg);
        }
        if line.len() as u32 != l.optimal {
            fail(
                l.level,
                &format!(
                    "golden line wins in {}, optimal says {}",
                    line.len(),
                    l.optimal
                ),
            );
        }
    }

    // Distinct-board sanity across the whole committed set (mirrors the bake's per-pool dedupe).
    let mut seen: HashSet<Vec<u128>> = HashSet::new();
    for l in &levels {
        if !seen.insert(key_without_overlays(&decode(l).state)) {
            fail(l.level, "duplicate board in the committed set");
        }
    }

    println!(
        "PASS: {} levels, statics green, each golden line wins in exactly `optimal` pours",
        levels.len()
    );
}
