//! The per-tube overlays of a board, and the one question each search must ask of them: are two
//! tubes the same?
//!
//! Two tubes with equal cells are interchangeable only if their funnel and their ice are equal
//! too. A locked empty tube takes one color, and an unlocked empty tube takes all of them, so a
//! pour that swaps their contents can be progress. Each state key and each move prune asks
//! [`Overlays::tube_class`].
//!
//! The answers differ in one point: thawed ice. The player-move prunes and the node store of the A*
//! pass the thawed colors, so that ice does not count. `state_key` does not know them, so there it
//! still counts. That key is finer: it can keep two equal boards apart, but it never merges two
//! different ones.

use crate::funnels::{accepts, Funnels};
use crate::ice::{capped_colors, Ice};
use crate::state::{Hidden, State};
use crate::types::NO_COLOR;

/// The static overlays a search honors. `None` means that the mechanic is absent.
#[derive(Clone, Copy, Default)]
pub struct Overlays<'a> {
    pub funnels: Option<&'a Funnels>,
    pub ice: Option<&'a Ice>,
}

impl<'a> Overlays<'a> {
    /// The overlays the full-information solver knows: funnels, but no ice.
    pub fn funnels_only(funnels: Option<&'a Funnels>) -> Self {
        Overlays { funnels, ice: None }
    }

    /// The colors whose ice has thawed. A capped tube never pours again, so its color stays capped
    /// and the ice that waits for it is gone for good.
    pub fn thawed_colors(&self, state: &State, hidden: &Hidden) -> u16 {
        self.ice.map_or(0, |ice| capped_colors(state, hidden, ice))
    }

    /// The funnel and the ice of tube `b` as one number. It is equal for two tubes exactly when
    /// their overlays are equal, and 0 for an ordinary tube. Ice with a trigger in the color mask
    /// `thawed` does not count. Uses 20 bits.
    #[inline]
    pub fn tube_class(&self, b: usize, thawed: u16) -> u32 {
        let funnel = self.funnels.map_or(0, |f| f[b].wrapping_add(1)) as u32;
        let ice = self.ice.map_or(0, |ice| {
            let it = ice[b];
            if it.trigger == NO_COLOR || it.height == 0 || thawed & (1 << it.trigger) != 0 {
                0
            } else {
                ((it.trigger as u32 + 1) << 8) | ((it.height as u32) << 16)
            }
        });
        funnel | ice
    }

    /// Whether tubes `a` and `b` are interchangeable once their contents are equal.
    #[inline]
    pub fn same_class(&self, a: usize, b: usize, thawed: u16) -> bool {
        self.tube_class(a, thawed) == self.tube_class(b, thawed)
    }

    /// Whether an earlier empty tube is interchangeable with the empty tube `to`. A search needs
    /// only the first of them.
    #[inline]
    pub fn repeats_an_empty(&self, state: &State, to: usize, thawed: u16) -> bool {
        (0..to).any(|b| state.tubes[b].is_empty() && self.same_class(b, to, thawed))
    }

    /// Whether the funnel of tube `to` lets `color` in.
    #[inline]
    pub fn accepts(&self, to: usize, color: u8) -> bool {
        accepts(self.funnels, to, color)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ice::IceTube;

    #[test]
    fn a_class_covers_the_funnel_and_both_halves_of_the_ice() {
        let ice = |trigger, height| IceTube { trigger, height };
        let funnels = vec![NO_COLOR, 0, 1, NO_COLOR, NO_COLOR, NO_COLOR, 0];
        let grid = vec![
            IceTube::NONE,
            IceTube::NONE,
            IceTube::NONE,
            ice(0, 1),
            ice(0, 2),
            ice(1, 1),
            ice(0, 1),
        ];
        let overlays = Overlays {
            funnels: Some(&funnels),
            ice: Some(&grid),
        };
        for a in 0..funnels.len() {
            for b in 0..funnels.len() {
                assert_eq!(overlays.same_class(a, b, 0), a == b, "tubes {a} and {b}");
            }
        }
        let ordinary = Overlays::default().tube_class(0, 0);
        assert_eq!(overlays.tube_class(0, 0), ordinary);
        // With color 0 capped, the ice of tubes 3, 4 and 6 is gone. The funnel stays.
        assert_eq!(overlays.tube_class(3, 1), ordinary);
        assert_eq!(overlays.tube_class(4, 1), ordinary);
        assert_ne!(overlays.tube_class(5, 1), ordinary);
        assert!(overlays.same_class(6, 1, 1));
    }
}
