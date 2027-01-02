//! The per-attempt gameplay rules — the F6 port of `src/store/session.ts`'s rule half. One
//! `view` per board state answers everything the UI renders and gates on (status, blocked/
//! frozen cells, selectable/capped tubes, legal pour targets), and one `plan_tap` decides a
//! tap's outcome (select / deselect / ignore / pour, with the post-pour board, revealed
//! concealment, and the cue facts). After this lands, JS keeps ZERO rule semantics: the store
//! applies outcomes and the components render the snapshot.

use crate::engine::{is_won, pour};
use crate::hidden::{is_capped, pourable_run, reveal_exposed};
use crate::ice::{capped_colors, frozen_masks_under};
use crate::overlays::Overlays;
use crate::state::{Hidden, State};
use crate::types::Move;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Status {
    Playing,
    Won,
    Deadlocked,
    /// Only reported when the caller's stuck check says so — `view` takes it as an input
    /// (the registry lives in `wasm.rs`; native tests inject a closure result).
    Stuck,
}

/// Everything the UI needs about one board state. Masks are per-tube bitmasks over CURRENT
/// cells; flags are per-tube booleans.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct View {
    pub status: Status,
    /// Cells that stop the visible run and prevent capping (concealed "?"s + still-frozen).
    pub blocked: Vec<u16>,
    /// Still-frozen cells only (the ice tint rendering).
    pub frozen: Vec<u16>,
    /// Legal pour SOURCE (non-empty, not capped, visible run > 0).
    pub selectable: Vec<bool>,
    /// Finished-tube visual: full single color, fully revealed, nothing frozen inside.
    pub capped: Vec<bool>,
    /// Legal pour DESTINATION from `selected` (all-false when nothing is selected).
    pub pour_targets: Vec<bool>,
}

/// What stops a pour on a board. The cells are per-tube bitmasks.
struct Blocks {
    /// The capped colors as a color mask. They thaw the ice that waits for them.
    capped: u16,
    frozen: Vec<u16>,
    /// Frozen or concealed.
    blocked: Vec<u16>,
}

impl Blocks {
    fn of(state: &State, hidden: &Hidden, overlays: Overlays) -> Self {
        let capped = capped_colors(state, hidden, overlays.ice);
        let frozen = match overlays.ice {
            None => vec![0; state.tubes.len()],
            Some(ice) => frozen_masks_under(state, ice, capped),
        };
        let blocked = hidden.iter().zip(&frozen).map(|(h, f)| h | f).collect();
        Blocks {
            capped,
            frozen,
            blocked,
        }
    }

    /// The segments that the player may pour from tube `b`, 0 if it is no source.
    fn pourable(&self, state: &State, b: usize) -> usize {
        pourable_run(&state.tubes[b], state.capacity, self.blocked[b])
    }

    fn frozen_cells(&self) -> u32 {
        self.frozen.iter().map(|m| m.count_ones()).sum()
    }
}

/// The full board snapshot. `stuck` is the caller-provided loop-check verdict (consulted only
/// when the board would otherwise be `Playing` — same short-circuit order as `deriveStatus`).
pub fn view(
    state: &State,
    hidden: &Hidden,
    overlays: Overlays,
    selected: Option<usize>,
    stuck: impl FnOnce() -> bool,
) -> View {
    let n = state.tubes.len();
    let blocks = Blocks::of(state, hidden, overlays);
    let selectable: Vec<bool> = (0..n).map(|b| blocks.pourable(state, b) > 0).collect();
    let can_move = || {
        (0..n).any(|from| selectable[from] && (0..n).any(|to| overlays.may_pour(state, from, to)))
    };

    let status = if overlays.is_solved(state, hidden) {
        Status::Won
    } else if !can_move() {
        Status::Deadlocked
    } else if is_won(state) {
        Status::Playing // sorted but mechanic-blocked, and a thawing/revealing move remains
    } else if stuck() {
        Status::Stuck
    } else {
        Status::Playing
    };

    let capped = state
        .tubes
        .iter()
        .zip(&blocks.blocked)
        .map(|(t, &blocked)| is_capped(t, state.capacity, blocked))
        .collect();
    let pour_targets = match selected {
        Some(from) if from < n && selectable[from] => (0..n)
            .map(|to| overlays.may_pour(state, from, to))
            .collect(),
        _ => vec![false; n],
    };

    View {
        status,
        blocked: blocks.blocked,
        frozen: blocks.frozen,
        selectable,
        capped,
        pour_targets,
    }
}

/// A tap's decided outcome — mirrors `TapPlan` plus the cue facts a pour produces.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum TapOutcome {
    Ignore,
    Select {
        index: usize,
    },
    Deselect,
    Pour {
        next: State,
        next_hidden: Hidden,
        mv: Move,
        /// A frozen cell thawed (cue: 'thaw' — outranks 'cap').
        thawed: bool,
        /// A color newly capped (cue: 'cap').
        newly_capped: bool,
    },
}

/// Decide what tapping `i` does — `planTap`, ported decision-for-decision, plus the
/// frozen/capped deltas `cueForTap` classifies on (computed here so JS needs no rule reads).
pub fn plan_tap(
    state: &State,
    hidden: &Hidden,
    overlays: Overlays,
    selected: Option<usize>,
    i: usize,
) -> TapOutcome {
    let blocks = Blocks::of(state, hidden, overlays);
    let is_selectable = |b: usize| blocks.pourable(state, b) > 0;

    let Some(from) = selected else {
        return if is_selectable(i) {
            TapOutcome::Select { index: i }
        } else {
            TapOutcome::Ignore
        };
    };
    if from == i {
        return TapOutcome::Deselect;
    }

    // The selection can be stale: only a tube that is a source now can pour.
    let run = blocks.pourable(state, from);
    if run > 0 && overlays.may_pour(state, from, i) {
        let (next, mv) = pour(state, from, i, run);
        let next_hidden = reveal_exposed(&next, hidden);
        // Cue facts against the post-pour, post-reveal board (same inputs as `cueForTap`).
        let after = Blocks::of(&next, &next_hidden, overlays);
        return TapOutcome::Pour {
            next,
            next_hidden,
            mv,
            thawed: after.frozen_cells() < blocks.frozen_cells(),
            newly_capped: after.capped.count_ones() > blocks.capped.count_ones(),
        };
    }

    if is_selectable(i) {
        TapOutcome::Select { index: i }
    } else {
        TapOutcome::Deselect
    }
}

/// The free-pour debug cheat: move the top run onto any tube with room, ignoring color and
/// mechanic rules entirely (engine geometry only), then reveal any surfaced concealment —
/// exactly the store's old `forcePour` + `revealExposed` pair. `None` when nothing can move.
pub fn force_pour(
    state: &State,
    hidden: &Hidden,
    from: usize,
    to: usize,
) -> Option<(State, Hidden, Move)> {
    if from == to {
        return None;
    }
    let src = &state.tubes[from];
    let dst = &state.tubes[to];
    if src.is_empty() {
        return None;
    }
    let room = state.capacity as usize - dst.len();
    if room == 0 {
        return None;
    }
    let count = crate::engine::top_run_length(src).min(room);
    let color = src.top().unwrap();
    let mut next = state.clone();
    next.tubes[from].pop_n(count);
    next.tubes[to].push_n(color, count);
    let mv = Move {
        from: from as u8,
        to: to as u8,
        count: count as u8,
        color,
    };
    let revealed = reveal_exposed(&next, hidden);
    Some((next, revealed, mv))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ice::IceTube;
    use crate::mechanics::empty_overlays;
    use crate::state::Tube;

    fn state(tubes: Vec<&[u8]>, capacity: u8) -> State {
        State {
            tubes: tubes.into_iter().map(Tube::from_cells).collect(),
            capacity,
        }
    }

    #[test]
    fn view_statuses_mirror_derive_status() {
        // Won: fully sorted, nothing blocking.
        let s = state(vec![&[1, 1, 1, 1], &[]], 4);
        let clear = empty_overlays(&s);
        assert_eq!(
            view(&s, &clear.hidden, clear.overlays(), None, || false).status,
            Status::Won
        );

        // Sorted but concealed ⇒ still playing.
        let h2 = vec![0b0010u16, 0];
        assert_eq!(
            view(&s, &h2, clear.overlays(), None, || false).status,
            Status::Playing
        );

        // No legal move ⇒ deadlocked.
        let s3 = state(vec![&[1, 2, 1, 2], &[2, 1, 2, 1]], 4);
        let clear3 = empty_overlays(&s3);
        assert_eq!(
            view(&s3, &clear3.hidden, clear3.overlays(), None, || false).status,
            Status::Deadlocked
        );

        // Playing board flips to stuck only via the injected check.
        let s4 = state(vec![&[1, 2], &[2, 1], &[]], 4);
        let clear4 = empty_overlays(&s4);
        assert_eq!(
            view(&s4, &clear4.hidden, clear4.overlays(), None, || true).status,
            Status::Stuck
        );
        assert_eq!(
            view(&s4, &clear4.hidden, clear4.overlays(), None, || false).status,
            Status::Playing
        );
    }

    #[test]
    fn view_masks_and_targets() {
        let s = state(vec![&[1, 1], &[2], &[]], 4);
        let clear = empty_overlays(&s);
        let v = view(&s, &clear.hidden, clear.overlays(), Some(0), || false);
        assert_eq!(v.selectable, vec![true, true, false]);
        // From tube 0 (top color 1): tube 1 clashes, tube 2 is empty — only 2 accepts.
        assert_eq!(v.pour_targets, vec![false, false, true]);
    }

    #[test]
    fn plan_tap_pours_capped_to_visible_run_and_reveals() {
        let s = state(vec![&[2, 1, 1], &[], &[]], 4);
        let hidden = vec![0b0001u16, 0, 0]; // floor of tube 0 concealed
        let clear = empty_overlays(&s);
        match plan_tap(&s, &hidden, clear.overlays(), Some(0), 1) {
            TapOutcome::Pour {
                next,
                next_hidden,
                mv,
                ..
            } => {
                assert_eq!(mv.count, 2); // the visible run of 1s, not the whole tube
                assert_eq!(next.tubes[0].cells(), &[2]);
                assert_eq!(next_hidden[0], 0); // surfacing revealed the floor cell
            }
            other => panic!("expected pour, got {other:?}"),
        }
    }

    #[test]
    fn plan_tap_select_deselect_semantics() {
        let s = state(vec![&[1], &[2], &[]], 4);
        let clear = empty_overlays(&s);
        assert_eq!(
            plan_tap(&s, &clear.hidden, clear.overlays(), None, 2),
            TapOutcome::Ignore
        ); // empty tube
        assert_eq!(
            plan_tap(&s, &clear.hidden, clear.overlays(), None, 0),
            TapOutcome::Select { index: 0 }
        );
        assert_eq!(
            plan_tap(&s, &clear.hidden, clear.overlays(), Some(0), 0),
            TapOutcome::Deselect
        );
        // Illegal pour onto a selectable tube switches the selection.
        assert_eq!(
            plan_tap(&s, &clear.hidden, clear.overlays(), Some(0), 1),
            TapOutcome::Select { index: 1 }
        );
    }

    #[test]
    fn force_pour_ignores_color_rules_but_reveals() {
        // Mismatched colors, and the destination has room for only ONE of the two-run — the
        // cheat still pours (engine geometry only), and the newly surfaced concealed cell
        // reveals.
        let s = state(vec![&[1, 1], &[2, 2, 2]], 4);
        let hidden = vec![0b0001u16, 0]; // floor of tube 0 concealed
        let (next, revealed, mv) = force_pour(&s, &hidden, 0, 1).expect("moves");
        assert_eq!(mv.count, 1);
        assert_eq!(next.tubes[1].cells(), &[2, 2, 2, 1]);
        assert_eq!(next.tubes[0].cells(), &[1]);
        assert_eq!(revealed[0], 0); // the concealed floor is now the top — revealed
        assert!(force_pour(&s, &hidden, 0, 0).is_none());
    }

    #[test]
    fn a_selected_tube_that_is_no_source_never_pours() {
        // Tube 0 is frozen up to its top, tube 1 is finished. Neither can be a source, but a
        // stale selection can still name them.
        let s = state(vec![&[1, 1], &[0, 0, 0, 0], &[2], &[]], 4);
        let mut set = empty_overlays(&s);
        set.ice[0] = IceTube {
            trigger: 2,
            height: 2,
        };
        for from in [0, 1] {
            let tap = |i| plan_tap(&s, &set.hidden, set.overlays(), Some(from), i);
            assert_eq!(tap(3), TapOutcome::Deselect);
            assert_eq!(tap(2), TapOutcome::Select { index: 2 });
        }
    }
    #[test]
    fn a_pour_reports_a_capped_color_with_and_without_overlays() {
        let s = state(vec![&[1, 1, 1], &[1], &[0]], 4);
        let set = empty_overlays(&s);
        for overlays in [set.overlays(), Overlays::default()] {
            let tap = plan_tap(&s, &set.hidden, overlays, Some(1), 0);
            let TapOutcome::Pour {
                thawed,
                newly_capped,
                ..
            } = tap
            else {
                panic!("expected pour, got {tap:?}");
            };
            assert!(newly_capped && !thawed);
        }
    }
}
