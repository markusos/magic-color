//! Internal packed game state — the performance core of the port. JS keys search states as
//! sorted strings (`stateKey`); here a tube is one `u64` (4-bit color nibbles + length), a
//! concealment column is one `u16` bitmask, and the canonical key is a sorted `Vec<u128>` of
//! per-tube `(packed, hidden, overlay class)` words. Two boards have equal keys exactly when one
//! is a reorder of the other that keeps each tube's cells, concealment, funnel and ice together.
//!
//! Bounds come from `progression.ts`: capacity ≤ 10, bottles ≤ 15, colors ≤ 12 — so cells fit
//! 4-bit nibbles (ids 0–11) and a tube fits `[u8; 10]` inline with no heap.

use crate::overlays::Overlays;
use crate::types::NO_COLOR;

/// Max tube height (progression caps capacity at 10).
pub const MAX_CAP: usize = 10;

/// Max tubes on a board a search can pack (progression uses up to 15).
pub const MAX_TUBES: usize = 16;

/// One tube: inline cells (bottom-first) + fill height. `Copy`, no allocation.
#[derive(Clone, Copy, Debug)]
pub struct Tube {
    cells: [u8; MAX_CAP],
    len: u8,
}

/// Equality over the VISIBLE cells only — `pop_n` leaves stale bytes above `len`, which must
/// not count (two tubes with equal contents are equal regardless of pour history).
impl PartialEq for Tube {
    fn eq(&self, other: &Self) -> bool {
        self.len == other.len && self.cells() == other.cells()
    }
}
impl Eq for Tube {}

impl Tube {
    pub const EMPTY: Tube = Tube {
        cells: [0; MAX_CAP],
        len: 0,
    };

    pub fn from_cells(cells: &[u8]) -> Tube {
        debug_assert!(cells.len() <= MAX_CAP);
        let mut t = Tube::EMPTY;
        t.cells[..cells.len()].copy_from_slice(cells);
        t.len = cells.len() as u8;
        t
    }

    #[inline]
    pub fn len(&self) -> usize {
        self.len as usize
    }

    #[inline]
    pub fn is_empty(&self) -> bool {
        self.len == 0
    }

    /// Cell at `i` (bottom-first). Caller guarantees `i < len()`.
    #[inline]
    pub fn cell(&self, i: usize) -> u8 {
        self.cells[i]
    }

    #[inline]
    pub fn cells(&self) -> &[u8] {
        &self.cells[..self.len as usize]
    }

    #[inline]
    pub fn top(&self) -> Option<u8> {
        if self.len == 0 {
            None
        } else {
            Some(self.cells[self.len as usize - 1])
        }
    }

    #[inline]
    pub fn pop_n(&mut self, n: usize) {
        debug_assert!(n <= self.len());
        self.len -= n as u8;
    }

    #[inline]
    pub fn push_n(&mut self, color: u8, n: usize) {
        debug_assert!(self.len() + n <= MAX_CAP);
        for _ in 0..n {
            self.cells[self.len as usize] = color;
            self.len += 1;
        }
    }

    /// Whole tube one uniform color and non-empty.
    pub fn is_uniform(&self) -> bool {
        self.len > 0 && self.cells().iter().all(|&c| c == self.cells[0])
    }

    /// Injective packing: cells as 4-bit nibbles (color ids are < 12 < 15) + length in the top
    /// nibble region. Two tubes pack equal iff their visible contents are equal.
    pub fn packed(&self) -> u64 {
        let mut acc = (self.len as u64) << 60;
        for (i, &c) in self.cells().iter().enumerate() {
            debug_assert!(c < 15, "color id {c} does not fit a nibble");
            acc |= (c as u64) << (4 * i);
        }
        acc
    }
}

/// The full board. Mirrors the TS `GameState`.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct State {
    pub tubes: Vec<Tube>,
    pub capacity: u8,
}

/// Per-tube concealment bitmask (bit `i` = cell `i` starts concealed). Concealed cells never
/// move while concealed (they must surface to be poured), so bit positions stay valid as the
/// tube evolves — same argument as the JS grid keeping its initial dimensions.
pub type Hidden = Vec<u16>;

/// Order-independent canonical key for a (board, concealment) state under its overlays. Sorted
/// per-tube `(packed cells, hidden mask, overlay class)` words. The class is 0 for an ordinary
/// tube, so a board without overlays has the same key with or without an all-clear overlay set.
/// Thawed ice still counts here (see the module docs of `overlays`).
pub type Key = Vec<u128>;

pub fn state_key(state: &State, hidden: Option<&Hidden>, overlays: Overlays) -> Key {
    let mut key = tube_words(state, hidden, overlays);
    key.sort_unstable();
    key
}

/// The words of [`state_key`] in tube order, before the sort.
pub fn tube_words(state: &State, hidden: Option<&Hidden>, overlays: Overlays) -> Vec<u128> {
    state
        .tubes
        .iter()
        .enumerate()
        .map(|(b, t)| {
            let h = hidden.map_or(0u16, |hh| hh[b]);
            (t.packed() as u128) | ((h as u128) << 64) | class_bits(b, overlays)
        })
        .collect()
}

/// The canonical key of a board that was recorded as [`tube_words`] without overlays.
pub fn canonical_key(mut words: Vec<u128>, overlays: Overlays) -> Key {
    for (b, word) in words.iter_mut().enumerate() {
        *word |= class_bits(b, overlays);
    }
    words.sort_unstable();
    words
}

#[inline]
fn class_bits(tube: usize, overlays: Overlays) -> u128 {
    (overlays.tube_class(tube, 0) as u128) << 80
}

/// All-visible concealment for a board (chapter-0 / reset shape).
pub fn empty_hidden(state: &State) -> Hidden {
    vec![0; state.tubes.len()]
}

impl State {
    /// From the flat boundary layout: `bottles × capacity` cells, tube after tube, bottom-first,
    /// with `NO_COLOR` above each fill line.
    pub fn from_cells(cells: &[u8], bottles: usize, capacity: u8) -> State {
        let cap = capacity as usize;
        let tubes = (0..bottles)
            .map(|b| {
                let col = &cells[b * cap..(b + 1) * cap];
                let fill = col.iter().take_while(|&&c| c != NO_COLOR).count();
                Tube::from_cells(&col[..fill])
            })
            .collect();
        State { tubes, capacity }
    }

    /// The flat layout that [`State::from_cells`] reads.
    pub fn to_cells(&self) -> Vec<u8> {
        let cap = self.capacity as usize;
        let mut cells = vec![NO_COLOR; self.tubes.len() * cap];
        for (b, t) in self.tubes.iter().enumerate() {
            cells[b * cap..b * cap + t.len()].copy_from_slice(t.cells());
        }
        cells
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn key_is_order_independent_and_injective() {
        let a = State {
            tubes: vec![
                Tube::from_cells(&[1, 2]),
                Tube::from_cells(&[3]),
                Tube::EMPTY,
            ],
            capacity: 4,
        };
        let b = State {
            tubes: vec![
                Tube::EMPTY,
                Tube::from_cells(&[3]),
                Tube::from_cells(&[1, 2]),
            ],
            capacity: 4,
        };
        assert_eq!(
            state_key(&a, None, Overlays::default()),
            state_key(&b, None, Overlays::default())
        );

        let c = State {
            tubes: vec![
                Tube::from_cells(&[2, 1]),
                Tube::from_cells(&[3]),
                Tube::EMPTY,
            ],
            capacity: 4,
        };
        assert_ne!(
            state_key(&a, None, Overlays::default()),
            state_key(&c, None, Overlays::default())
        );

        // Same board, different concealment ⇒ different key.
        let h0 = vec![0u16, 0, 0];
        let h1 = vec![1u16, 0, 0];
        assert_ne!(
            state_key(&a, Some(&h0), Overlays::default()),
            state_key(&a, Some(&h1), Overlays::default())
        );
        // No concealment and an all-clear grid collapse to the same key.
        assert_eq!(
            state_key(&a, None, Overlays::default()),
            state_key(&a, Some(&h0), Overlays::default())
        );
    }

    #[test]
    fn a_locked_tube_and_an_unlocked_tube_are_not_interchangeable() {
        let filled_first = State {
            tubes: vec![Tube::from_cells(&[1, 1]), Tube::EMPTY],
            capacity: 4,
        };
        let filled_second = State {
            tubes: vec![Tube::EMPTY, Tube::from_cells(&[1, 1])],
            capacity: 4,
        };
        let key = |s: &State, funnels: &Vec<u8>| {
            state_key(s, None, Overlays::funnels_only(Some(funnels)))
        };
        let locked_second = vec![NO_COLOR, 1];
        assert_ne!(
            key(&filled_first, &locked_second),
            key(&filled_second, &locked_second)
        );
        let both_locked = vec![1, 1];
        assert_eq!(
            key(&filled_first, &both_locked),
            key(&filled_second, &both_locked)
        );
    }

    #[test]
    fn flat_cells_are_tube_after_tube_and_bottom_first() {
        let s = State {
            tubes: vec![
                Tube::from_cells(&[0, 1, 1]),
                Tube::EMPTY,
                Tube::from_cells(&[2]),
            ],
            capacity: 4,
        };
        const N: u8 = NO_COLOR;
        let cells = s.to_cells();
        assert_eq!(cells, [0, 1, 1, N, N, N, N, N, 2, N, N, N]);
        assert_eq!(State::from_cells(&cells, 3, 4), s);
    }
}
