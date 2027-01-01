//! Byte-boundary types shared by both targets (PLAN.md F0).
//!
//! Everything that crosses a boundary — native bake → JSON, wasm → JS worker messages — is
//! flat bytes with `u8` color ids, so the wasm side needs no serde and the packed solver state
//! (F1) derives directly from these. Mapping to the TS side (`src/game/types.ts` + overlays):
//!
//! - `Color` (branded palette-id string) ⇔ `u8` index into [`PALETTE`]; [`NO_COLOR`] = absent.
//! - `GameState { bottles: Color[][], capacity }` ⇔ flat cell bytes (see `State::from_cells`).
//! - `HiddenGrid` (`boolean[][]`) ⇔ one `u16` mask per tube (carried as search state).
//! - `FunnelGrid` (`(Color | null)[]`, per tube) ⇔ per-bottle color bytes.
//! - `IceGrid` (`(Color | null)[][]`, per cell) ⇔ one `(trigger, height)` pair per tube.
//!
//! Palette order is load-bearing: it defines the id ⇔ string mapping on both sides and is one
//! of the shared constants the G5 gate asserts across languages.

/// Palette ids in the exact order of `PALETTE` in `src/game/generator.ts`. A color's byte id
/// is its index here; boundary code converts id ⇔ string only at the edges.
pub const PALETTE: [&str; 12] = [
    "ruby",
    "amethyst",
    "sapphire",
    "emerald",
    "amber",
    "rose",
    "teal",
    "violet",
    "lime",
    "tangerine",
    "cobalt",
    "magenta",
];

/// Sentinel byte for "no color": an empty board cell, an unfunneled tube, an unfrozen cell.
pub const NO_COLOR: u8 = 255;

/// Standard water-sort capacity (`DEFAULT_CAPACITY` in `generator.ts`).
pub const DEFAULT_CAPACITY: u8 = 4;

/// Palette id for a color byte — the id↔index mapping, one home for the whole crate (bins that
/// (de)serialize the JSON board format go through here rather than re-deriving it).
pub fn color_name(id: u8) -> &'static str {
    PALETTE[id as usize]
}

/// Color byte for a palette id, or `None` if it isn't a palette color. The JS adapter mirrors
/// this over the wasm boundary (palette ORDER is the shared contract — see the module docs).
pub fn color_index(name: &str) -> Option<u8> {
    PALETTE.iter().position(|p| *p == name).map(|i| i as u8)
}

/// A single pour, mirroring the TS `Move`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Move {
    pub from: u8,
    pub to: u8,
    /// Segments transferred.
    pub count: u8,
    /// Color poured (top color of `from`).
    pub color: u8,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn palette_has_twelve_unique_ids() {
        let mut ids: Vec<&str> = PALETTE.to_vec();
        ids.sort_unstable();
        ids.dedup();
        assert_eq!(ids.len(), 12);
    }
}
