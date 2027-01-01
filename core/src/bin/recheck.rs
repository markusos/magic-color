//! Recompute the star cutoffs of the committed levels with the current core, without a bake. The
//! boards stay as they are. For each level:
//!
//!   1. Replay the committed winning line. It must still win.
//!   2. Search for the optimum with the bake's budget. An exact result gives new cutoffs, and a
//!      shorter line if there is one. Without one, the level keeps its values as an estimate.
//!
//! An optimum above the length of a winning line is impossible, so it stops the run as a core error.
//! `scripts/recheck.ts` runs this tool and commits the result.
//!
//! Usage: recheck <dir> <out.json> [from to]   (<dir> is a `verify` input folder)

use rayon::prelude::*;
use serde::Serialize;

use magic_color_core::difficulty::{two_star_max, CAMPAIGN_OPTIMUM_BUDGET, OPTIMAL_NODE_BUDGET};
use magic_color_core::search::{astar, Outcome, Overlays};

#[path = "shared/level_file.rs"]
mod level_file;
use level_file::{read_levels, read_lines, Level, Line};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Checked {
    level: usize,
    optimal: u32,
    /// `false`: the search ran out of budget, so the cutoffs are the committed estimate.
    optimal_exact: bool,
    two_star_max: u32,
    line: Line,
}

fn recheck(level: &Level, line: &Line) -> Result<Checked, String> {
    let board = level.board()?;
    board.replay(line)?;
    let overlays = Overlays {
        funnels: Some(&board.funnels),
        ice: Some(&board.ice),
    };
    let shortest = match astar(
        &board.state,
        &board.hidden,
        CAMPAIGN_OPTIMUM_BUDGET,
        overlays,
    ) {
        Outcome::Won(shortest) => shortest,
        Outcome::NoWin => return Err("the search finds no win, but the line wins".to_string()),
        Outcome::OutOfBudget => {
            return Ok(Checked {
                level: level.level,
                optimal: level.optimal,
                optimal_exact: false,
                two_star_max: level.two_star_max,
                line: line.clone(),
            })
        }
    };
    if shortest.len() > line.len() {
        return Err(format!(
            "optimum {} is above a winning line of {} pours",
            shortest.len(),
            line.len()
        ));
    }
    let optimal = shortest.len() as u32;
    Ok(Checked {
        level: level.level,
        optimal,
        optimal_exact: true,
        two_star_max: two_star_max(
            &board.state,
            &board.hidden,
            optimal,
            OPTIMAL_NODE_BUDGET,
            overlays,
        ),
        // Each shortest win is as good. Keep the committed one, so that a refactor changes no line.
        line: if shortest.len() == line.len() {
            line.clone()
        } else {
            shortest
        },
    })
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let (dir, out, range) = match args.as_slice() {
        [dir, out] => (dir, out, 1..=usize::MAX),
        [dir, out, from, to] => (
            dir,
            out,
            from.parse().expect("`from` is a level number")
                ..=to.parse().expect("`to` is a level number"),
        ),
        _ => {
            eprintln!("usage: recheck <dir> <out.json> [from to]");
            std::process::exit(2);
        }
    };
    let levels: Vec<Level> = read_levels(dir)
        .into_iter()
        .filter(|l| range.contains(&l.level))
        .collect();
    let lines = read_lines(dir);

    let results: Vec<Result<Checked, String>> = levels
        .par_iter()
        .map(|level| {
            lines
                .get(&level.level)
                .ok_or_else(|| "no winning line".to_string())
                .and_then(|line| recheck(level, line))
                .map_err(|msg| format!("FAIL L{}: {msg}", level.level))
        })
        .collect();
    let mut checked = Vec::with_capacity(results.len());
    let mut failed = false;
    for result in results {
        match result {
            Ok(c) => checked.push(c),
            Err(msg) => {
                eprintln!("{msg}");
                failed = true;
            }
        }
    }
    if failed {
        std::process::exit(1);
    }
    std::fs::write(out, serde_json::to_string(&checked).unwrap() + "\n").expect("write output");
    println!(
        "checked {} level(s), {} exact",
        checked.len(),
        checked.iter().filter(|c| c.optimal_exact).count()
    );
}
