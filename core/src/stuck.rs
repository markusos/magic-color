//! The "No way forward" check: is the player in a loop with no win left?
//!
//! The check explores the player's own moves (capped pours, reveals, funnels, ice) from the
//! current board. It answers `true` only when no win is reachable and each reachable board was
//! already visited in this attempt. So a `true` is always a proof that the board is lost.

use std::collections::HashSet;

use crate::overlays::Overlays;
use crate::search::{capped_successors, is_solved};
use crate::state::{canonical_key, state_key, tube_words, Hidden, Key, State};

/// The boards the player reached in this attempt.
///
/// It keeps each board by tube position. The overlays decide which tubes are interchangeable, and
/// the code that records a board does not supply them, so the check makes the canonical keys.
#[derive(Default)]
pub struct VisitedBoards {
    boards: HashSet<Vec<u128>>,
}

impl VisitedBoards {
    /// A new attempt that starts at `state`.
    pub fn starting_at(state: &State) -> Self {
        let mut visited = VisitedBoards::default();
        visited.visit(state);
        visited
    }

    pub fn visit(&mut self, state: &State) {
        self.boards
            .insert(tube_words(state, None, Overlays::default()));
    }

    pub fn len(&self) -> usize {
        self.boards.len()
    }

    pub fn is_empty(&self) -> bool {
        self.boards.is_empty()
    }

    /// The canonical keys of the visited boards with `tubes` tubes. Another tube count comes from
    /// another level, and the overlays do not fit it.
    fn keys(&self, tubes: usize, overlays: Overlays) -> HashSet<Key> {
        self.boards
            .iter()
            .filter(|words| words.len() == tubes)
            .map(|words| canonical_key(words.clone(), overlays))
            .collect()
    }
}

/// Whether no win is reachable and the player has already seen each reachable board. An
/// inconclusive search (more than `max_nodes` boards) answers `false`, so the check can miss a
/// lost board but never reports a winnable one.
pub fn is_stuck_in_loop(
    state: &State,
    hidden: &Hidden,
    visited: &VisitedBoards,
    overlays: Overlays,
    max_nodes: usize,
) -> bool {
    if max_nodes == 0 {
        return false;
    }
    let visited = visited.keys(state.tubes.len(), overlays);
    let mut seen: HashSet<Key> = HashSet::from([state_key(state, Some(hidden), overlays)]);
    let mut stack: Vec<(State, Hidden)> = vec![(state.clone(), hidden.clone())];
    let mut nodes = 0usize;

    while let Some((state, hidden)) = stack.pop() {
        nodes += 1;
        if nodes > max_nodes {
            return false; // inconclusive — don't nag
        }
        for next in capped_successors(&state, &hidden, overlays) {
            if is_solved(&next.state, &next.hidden, overlays) {
                return false;
            }
            if !visited.contains(&state_key(&next.state, None, overlays)) {
                return false; // somewhere new to go
            }
            if seen.insert(state_key(&next.state, Some(&next.hidden), overlays)) {
                stack.push((next.state, next.hidden));
            }
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::search::{hint_move, Hint};
    use crate::state::Tube;
    use crate::types::NO_COLOR;

    /// The board that showed players a false "No way forward": only the pour of the solid tube 3
    /// into the locked tube 1 leads to the win.
    #[test]
    fn a_pour_into_a_locked_empty_tube_is_a_way_forward() {
        let state = State {
            tubes: [&[0, 1, 1, 1][..], &[], &[2, 1], &[0, 0, 0], &[2, 2, 2]]
                .map(Tube::from_cells)
                .to_vec(),
            capacity: 4,
        };
        let hidden = vec![0; 5];
        let funnels = vec![NO_COLOR, 0, NO_COLOR, NO_COLOR, 2];
        let overlays = Overlays::funnels_only(Some(&funnels));
        let hint = hint_move(&state, &hidden, overlays, 10_000);
        assert!(matches!(hint, Hint::Move(..)));

        let mut visited = VisitedBoards::starting_at(&state);
        // Visit all that is reachable without that pour.
        let mut stack = vec![state.clone()];
        while let Some(s) = stack.pop() {
            for next in capped_successors(&s, &hidden, overlays) {
                let before = visited.len();
                if next.mv != (3, 1) {
                    visited.visit(&next.state);
                }
                if visited.len() > before {
                    stack.push(next.state);
                }
            }
        }
        assert!(!is_stuck_in_loop(
            &state, &hidden, &visited, overlays, 20_000
        ));
    }

    #[test]
    fn boards_with_another_tube_count_do_not_match() {
        let small = State {
            tubes: vec![Tube::from_cells(&[1, 1]), Tube::from_cells(&[0])],
            capacity: 4,
        };
        let mut large = small.clone();
        large.tubes.push(Tube::EMPTY);
        let funnels = vec![NO_COLOR; 2];
        let visited = VisitedBoards::starting_at(&large);
        let overlays = Overlays::funnels_only(Some(&funnels));
        // No pour is legal, so the answer comes from an empty closure and not from `visited`.
        assert!(is_stuck_in_loop(
            &small,
            &vec![0; 2],
            &visited,
            overlays,
            10
        ));
    }
}
