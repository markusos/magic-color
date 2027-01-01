//! The bake writes the replay of the generator's solution for a board that is too hard for the exact
//! search. That line is the only proof that the board can be won, so it must win under the rules that
//! the player taps through.

use magic_color_core::generator::generate_candidates;
use magic_color_core::hidden::capped_solve_line;
use magic_color_core::mechanics::build_overlays;
use magic_color_core::progression::{campaign_density, MECHANIC_SETS, SHAPES};
use magic_color_core::session::{plan_tap, view, Status, TapOutcome};

#[test]
fn the_replay_of_a_solution_wins_in_each_chapter_and_shape() {
    for (chapter, mechanics) in MECHANIC_SETS.iter().enumerate() {
        for (si, shape) in SHAPES.iter().enumerate() {
            let seed = (chapter * 100 + si) as u32;
            let (colors, bottles, capacity) = (shape.colors, shape.bottles, shape.capacity);
            for level in
                generate_candidates(colors, bottles, capacity, seed, 5, 200).expect("valid shape")
            {
                let density = campaign_density(chapter);
                let set = build_overlays(mechanics, &level.state, &level.solution, seed, density);
                let mut state = level.state.clone();
                let mut hidden = set.hidden.clone();
                for (from, to) in capped_solve_line(&state, &level.solution, &set.hidden) {
                    let tap = plan_tap(
                        &state,
                        &hidden,
                        &set.funnels,
                        &set.ice,
                        Some(from as usize),
                        to as usize,
                    );
                    let TapOutcome::Pour {
                        next, next_hidden, ..
                    } = tap
                    else {
                        panic!("chapter {chapter} shape {si}: {from}->{to} is no pour: {tap:?}");
                    };
                    state = next;
                    hidden = next_hidden;
                }
                let end = view(&state, &hidden, &set.funnels, &set.ice, None, || false);
                assert_eq!(end.status, Status::Won, "chapter {chapter} shape {si}");
            }
        }
    }
}
