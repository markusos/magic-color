//! The level files that the native tools read: `levels.json` and `golden-lines.json`, with the
//! decoder from palette ids to core types and the replay of a winning line. Shared by `verify` and
//! `recheck`. This folder has no `main.rs`, so cargo builds no binary from it.

use std::collections::HashMap;

use serde::Deserialize;

use magic_color_core::hidden::any_hidden;
use magic_color_core::ice::{any_frozen, IceTube};
use magic_color_core::mechanics::OverlaySet;
use magic_color_core::session::{plan_tap, view, Status, TapOutcome};
use magic_color_core::state::{State, Tube};
use magic_color_core::types::{color_index, NO_COLOR};

/// A winning line: one `(from, to)` pair of tube indices for each pour.
pub type Line = Vec<(u8, u8)>;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)] // `recheck` needs no `par` and no `mechanics`
pub struct Level {
    pub level: usize,
    bottles: Vec<Vec<String>>,
    capacity: u8,
    hidden: Vec<Vec<bool>>,
    funnels: Vec<Option<String>>,
    ice: Vec<Vec<Option<String>>>,
    pub optimal: u32,
    pub two_star_max: u32,
    pub par: u32,
    pub mechanics: Vec<String>,
}

#[derive(Deserialize)]
struct Golden {
    level: usize,
    line: Option<Line>,
}

/// A level's board in core types.
pub struct Board {
    pub state: State,
    pub set: OverlaySet,
}

pub fn read_levels(dir: &str) -> Vec<Level> {
    serde_json::from_str(&read(dir, "levels.json")).expect("parse levels.json")
}

/// The winning line of each level. A level without one is absent.
pub fn read_lines(dir: &str) -> HashMap<usize, Line> {
    serde_json::from_str::<Vec<Golden>>(&read(dir, "golden-lines.json"))
        .expect("parse golden-lines.json")
        .into_iter()
        .filter_map(|g| Some((g.level, g.line?)))
        .collect()
}

fn read(dir: &str, name: &str) -> String {
    std::fs::read_to_string(format!("{dir}/{name}"))
        .unwrap_or_else(|e| panic!("read {dir}/{name}: {e}"))
}

fn color(name: &str) -> Result<u8, String> {
    color_index(name).ok_or_else(|| format!("unknown palette id {name}"))
}

impl Level {
    pub fn board(&self) -> Result<Board, String> {
        let tubes = self
            .bottles
            .iter()
            .map(|cells| {
                if cells.len() > self.capacity as usize {
                    return Err("overfull tube".to_string());
                }
                let colors: Result<Vec<u8>, String> = cells.iter().map(|c| color(c)).collect();
                Ok(Tube::from_cells(&colors?))
            })
            .collect::<Result<_, String>>()?;
        let hidden = self
            .hidden
            .iter()
            .map(|cells| {
                cells
                    .iter()
                    .enumerate()
                    .fold(0u16, |mask, (i, &h)| mask | (u16::from(h) << i))
            })
            .collect();
        let funnels = self
            .funnels
            .iter()
            .map(|f| f.as_deref().map_or(Ok(NO_COLOR), color))
            .collect::<Result<_, String>>()?;
        let ice = self
            .ice
            .iter()
            .map(|cells| ice_tube(cells))
            .collect::<Result<_, String>>()?;
        Ok(Board {
            state: State {
                tubes,
                capacity: self.capacity,
            },
            set: OverlaySet {
                hidden,
                funnels,
                ice,
            },
        })
    }
}

/// Ice is one block of a single tint at the bottom of a tube. Anything else is a corrupt file.
fn ice_tube(cells: &[Option<String>]) -> Result<IceTube, String> {
    let height = cells.iter().rposition(|c| c.is_some()).map_or(0, |i| i + 1);
    let Some(Some(trigger)) = cells[..height].first() else {
        return if height == 0 {
            Ok(IceTube::NONE)
        } else {
            Err("ice block does not start at the bottom".to_string())
        };
    };
    if cells[..height].iter().any(|c| c.as_ref() != Some(trigger)) {
        return Err("ice block not a contiguous single-tint bottom run".to_string());
    }
    Ok(IceTube {
        trigger: color(trigger)?,
        height: height as u8,
    })
}

impl Board {
    /// Play `line` through the core's own tap rules. An error says why it is not a win.
    pub fn replay(&self, line: &[(u8, u8)]) -> Result<(), String> {
        let mut state = self.state.clone();
        let mut hidden = self.set.hidden.clone();
        for (step, &(from, to)) in line.iter().enumerate() {
            match plan_tap(
                &state,
                &hidden,
                &self.set.funnels,
                &self.set.ice,
                Some(from as usize),
                to as usize,
            ) {
                TapOutcome::Pour {
                    next, next_hidden, ..
                } => {
                    state = next;
                    hidden = next_hidden;
                }
                other => {
                    return Err(format!(
                        "golden move {step} ({from}->{to}) not a legal pour: {other:?}"
                    ))
                }
            }
        }
        // Ask the same `view` that the runtime renders from. A won board needs no stuck check.
        let status = view(
            &state,
            &hidden,
            &self.set.funnels,
            &self.set.ice,
            None,
            || false,
        )
        .status;
        if status != Status::Won {
            return Err("golden line does not reach a win".to_string());
        }
        if any_hidden(&hidden) {
            return Err("golden line leaves concealed cells".to_string());
        }
        if any_frozen(&state, &hidden, &self.set.ice) {
            return Err("golden line leaves frozen cells".to_string());
        }
        Ok(())
    }
}
