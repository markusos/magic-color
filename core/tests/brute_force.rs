//! Every search against a brute-force reference, on many small random boards.
//!
//! The reference explores the WHOLE graph of player moves from a board. It asks the shipping tap
//! rules for each move, it prunes nothing, and it treats two tubes as equal only if their cells,
//! their concealment, their funnel and their ice are all equal. A reverse walk from the won boards
//! then gives the exact number of pours to a win for each board, or the proof that no win exists.
//! The pruned searches must agree with that number on each sampled board.

use std::collections::{BTreeMap, HashMap, VecDeque};

use magic_color_core::engine::is_won;
use magic_color_core::funnels::Funnels;
use magic_color_core::ice::{Ice, IceTube};
use magic_color_core::rng::Mulberry32;
use magic_color_core::search::{
    hint_move, near_optimal_cutoffs, optimal_capped_moves, Hint, Overlays,
};
use magic_color_core::session::{plan_tap, view, Status, TapOutcome};
use magic_color_core::solver::{bfs_optimal, search};
use magic_color_core::state::{Hidden, State, Tube};
use magic_color_core::stuck::{is_stuck_in_loop, VisitedBoards};
use magic_color_core::types::NO_COLOR;

/// More than any search on these boards needs, so a `None` is a proof and not a budget stop.
const NO_LIMIT: usize = 5_000_000;
/// Skip a board whose graph is larger than this, to keep the test fast.
const MAX_GRAPH: usize = 20_000;
const BOARDS_PER_SHAPE: u32 = 40;
const SAMPLES_PER_BOARD: usize = 12;
/// (colors, tubes, capacity)
const SHAPES: [(usize, usize, u8); 4] = [(2, 4, 4), (3, 4, 3), (3, 5, 3), (3, 5, 4)];

#[derive(Clone, Copy)]
struct Kinds {
    hidden: bool,
    funnels: bool,
    ice: bool,
}

struct Board {
    state: State,
    hidden: Hidden,
    funnels: Funnels,
    ice: Ice,
}

fn below(rng: &mut Mulberry32, n: usize) -> usize {
    (rng.next_f64() * n as f64) as usize
}

fn random_board(shape: (usize, usize, u8), kinds: Kinds, seed: u32) -> Board {
    let (colors, tubes, capacity) = shape;
    let mut rng = Mulberry32::new(seed);
    let mut cells: Vec<u8> = (0..colors * capacity as usize)
        .map(|i| (i % colors) as u8)
        .collect();
    for i in (1..cells.len()).rev() {
        cells.swap(i, below(&mut rng, i + 1));
    }
    let mut columns: Vec<Vec<u8>> = vec![Vec::new(); tubes];
    for c in cells {
        loop {
            let b = below(&mut rng, tubes);
            if columns[b].len() < capacity as usize {
                columns[b].push(c);
                break;
            }
        }
    }
    let color = |rng: &mut Mulberry32| below(rng, colors) as u8;
    let hidden = columns
        .iter()
        .map(|col| {
            (0..col.len().saturating_sub(1)).fold(0u16, |mask, i| {
                mask | (((kinds.hidden && rng.next_f64() < 0.3) as u16) << i)
            })
        })
        .collect();
    let funnels = (0..tubes)
        .map(|_| {
            if kinds.funnels && rng.next_f64() < 0.45 {
                color(&mut rng)
            } else {
                NO_COLOR
            }
        })
        .collect();
    let ice = columns
        .iter()
        .map(|col| {
            if kinds.ice && rng.next_f64() < 0.35 {
                // An empty tube keeps its ice, and the ice freezes what a pour puts there. Only the
                // free-pour cheat can empty such a tube, but the searches must answer there too.
                let limit = if col.is_empty() {
                    capacity as usize
                } else {
                    col.len()
                };
                IceTube {
                    trigger: color(&mut rng),
                    height: 1 + below(&mut rng, limit) as u8,
                }
            } else {
                IceTube::NONE
            }
        })
        .collect();
    Board {
        state: State {
            tubes: columns.iter().map(|c| Tube::from_cells(c)).collect(),
            capacity,
        },
        hidden,
        funnels,
        ice,
    }
}

type RefKey = Vec<(Vec<u8>, u16, u8, u8, u8)>;

fn ref_key(state: &State, hidden: &Hidden, funnels: &Funnels, ice: &Ice) -> RefKey {
    let mut key: RefKey = (0..state.tubes.len())
        .map(|b| {
            let cells = state.tubes[b].cells().to_vec();
            (cells, hidden[b], funnels[b], ice[b].trigger, ice[b].height)
        })
        .collect();
    key.sort();
    key
}

/// The complete graph of player moves, with the exact distance to a win for each board.
struct Graph {
    nodes: Vec<(State, Hidden)>,
    index: HashMap<RefKey, usize>,
    /// Pours to the nearest win, `None` if no win is reachable.
    distance: Vec<Option<u32>>,
}

fn status(b: &Board, state: &State, hidden: &Hidden, stuck: impl FnOnce() -> bool) -> Status {
    view(state, hidden, &b.funnels, &b.ice, None, stuck).status
}

fn explore(b: &Board) -> Option<Graph> {
    let key = |s: &State, h: &Hidden| ref_key(s, h, &b.funnels, &b.ice);
    let mut nodes = vec![(b.state.clone(), b.hidden.clone())];
    let mut index = HashMap::from([(key(&b.state, &b.hidden), 0)]);
    let mut parents: Vec<Vec<usize>> = vec![Vec::new()];
    let mut at = 0;
    while at < nodes.len() {
        if nodes.len() > MAX_GRAPH {
            return None;
        }
        let (state, hidden) = nodes[at].clone();
        let n = state.tubes.len();
        let sources = view(&state, &hidden, &b.funnels, &b.ice, None, || false).selectable;
        for from in (0..n).filter(|&t| sources[t]) {
            for to in (0..n).filter(|&t| t != from) {
                let tap = plan_tap(&state, &hidden, &b.funnels, &b.ice, Some(from), to);
                let TapOutcome::Pour {
                    next, next_hidden, ..
                } = tap
                else {
                    continue;
                };
                let id = *index.entry(key(&next, &next_hidden)).or_insert_with(|| {
                    nodes.push((next, next_hidden));
                    parents.push(Vec::new());
                    nodes.len() - 1
                });
                parents[id].push(at);
            }
        }
        at += 1;
    }
    let mut distance = vec![None; nodes.len()];
    let mut queue = VecDeque::new();
    for (i, (s, h)) in nodes.iter().enumerate() {
        if status(b, s, h, || false) == Status::Won {
            distance[i] = Some(0);
            queue.push_back(i);
        }
    }
    while let Some(i) = queue.pop_front() {
        for &p in &parents[i] {
            if distance[p].is_none() {
                distance[p] = distance[i].map(|d| d + 1);
                queue.push_back(p);
            }
        }
    }
    Some(Graph {
        nodes,
        index,
        distance,
    })
}

#[derive(Default, Debug)]
struct Tally {
    winnable: usize,
    dead: usize,
    /// Wrong answers per search, with the shortest example of each.
    wrong: BTreeMap<&'static str, (usize, String)>,
}

impl Tally {
    fn wrong(&mut self, search: &'static str, example: String) {
        let (count, shortest) = self.wrong.entry(search).or_default();
        *count += 1;
        if shortest.is_empty() || example.len() < shortest.len() {
            *shortest = example;
        }
    }
}

/// Compare each search on one board of the graph.
fn compare(b: &Board, kinds: Kinds, g: &Graph, visited: &VisitedBoards, at: usize, t: &mut Tally) {
    let (state, hidden) = &g.nodes[at];
    let truth = g.distance[at];
    let overlays = Overlays {
        funnels: Some(&b.funnels),
        ice: Some(&b.ice),
    };
    match truth {
        Some(_) => t.winnable += 1,
        None => t.dead += 1,
    }
    let mut check = |name: &'static str, ok: bool, got: String| {
        if !ok {
            t.wrong(name, format!(
                "gives {got}, the reference gives {truth:?}: capacity {} tubes {:?} hidden {hidden:?} funnels {:?} ice {:?}",
                state.capacity,
                state.tubes.iter().map(|t| t.cells().to_vec()).collect::<Vec<_>>(),
                b.funnels,
                b.ice.iter().map(|i| (i.trigger, i.height)).collect::<Vec<_>>(),
            ));
        }
    };

    let optimal = optimal_capped_moves(state, hidden, NO_LIMIT, overlays);
    check("search", optimal == truth, format!("{optimal:?}"));

    let hint = hint_move(state, hidden, overlays, NO_LIMIT);
    let ok = match (hint, truth) {
        (Hint::Move(from, to), Some(pours)) => {
            let (from, to) = (from as usize, to as usize);
            match plan_tap(state, hidden, &b.funnels, &b.ice, Some(from), to) {
                TapOutcome::Pour {
                    next, next_hidden, ..
                } => {
                    let after = g.index[&ref_key(&next, &next_hidden, &b.funnels, &b.ice)];
                    g.distance[after] == pours.checked_sub(1)
                }
                _ => false,
            }
        }
        (Hint::NoMove, None | Some(0)) => true,
        _ => false,
    };
    check("hint", ok, format!("{hint:?}"));

    // Nothing new is left to reach, so the verdict must be exactly "no win is possible".
    let verdict = status(b, state, hidden, || {
        is_stuck_in_loop(state, hidden, visited, overlays, NO_LIMIT)
    });
    // `view` keeps a sorted board with a "?" or ice on it in play without this check.
    if !is_won(state) && verdict != Status::Deadlocked {
        let stuck = verdict == Status::Stuck;
        let name = if stuck { "false stuck" } else { "missed stuck" };
        check(name, stuck == truth.is_none(), format!("{stuck}"));
    }

    // The solver knows colors and funnels only, so compare it where those are the whole game.
    if !kinds.hidden && !kinds.ice {
        let solved = search(state, Some(&b.funnels), NO_LIMIT);
        let found = solved.solution.is_some();
        check("solver", found == truth.is_some(), format!("{found}"));
        let shortest = bfs_optimal(state, Some(&b.funnels), NO_LIMIT).map(|d| d as u32);
        check("solver bfs", shortest == truth, format!("{shortest:?}"));
    }
}

fn run(kinds: Kinds) {
    let mut t = Tally::default();
    for (si, &shape) in SHAPES.iter().enumerate() {
        for i in 0..BOARDS_PER_SHAPE {
            let seed = (si as u32) * 10_000 + i;
            let b = random_board(shape, kinds, seed);
            let Some(g) = explore(&b) else { continue };
            let mut visited = VisitedBoards::default();
            g.nodes.iter().for_each(|(s, _)| visited.visit(s));
            let cutoffs = near_optimal_cutoffs(
                &b.state,
                &b.hidden,
                100_000,
                Overlays {
                    funnels: Some(&b.funnels),
                    ice: Some(&b.ice),
                },
            );
            if let Some(c) = cutoffs {
                if Some(c.optimal) != g.distance[0] {
                    t.wrong("star cutoffs", format!("differ for seed {seed}"));
                }
            }
            compare(&b, kinds, &g, &visited, 0, &mut t);
            let mut rng = Mulberry32::new(seed ^ 0xabcd);
            for _ in 1..SAMPLES_PER_BOARD.min(g.nodes.len()) {
                compare(
                    &b,
                    kinds,
                    &g,
                    &visited,
                    below(&mut rng, g.nodes.len()),
                    &mut t,
                );
            }
        }
    }
    println!("{} winnable, {} dead boards", t.winnable, t.dead);
    assert!(t.winnable > 400 && t.dead > 30, "too few boards: {t:?}");
    assert!(
        t.wrong.is_empty(),
        "wrong answers on {} winnable and {} dead boards: {:#?}",
        t.winnable,
        t.dead,
        t.wrong,
    );
}

/// A search that takes the empty tube with ice for an ordinary one gives a wrong answer here.
#[test]
fn active_ice_on_an_empty_tube() {
    let columns: [&[u8]; 4] = [&[0, 1, 1], &[], &[0, 1, 1], &[0, 0]];
    let mut ice = vec![IceTube::NONE; 4];
    ice[1] = IceTube {
        trigger: 1,
        height: 4,
    };
    let b = Board {
        state: State {
            tubes: columns.iter().map(|c| Tube::from_cells(c)).collect(),
            capacity: 4,
        },
        hidden: vec![0; 4],
        funnels: vec![NO_COLOR; 4],
        ice,
    };
    let kinds = Kinds {
        hidden: false,
        funnels: false,
        ice: true,
    };
    let g = explore(&b).expect("a small graph");
    assert_eq!(g.distance[0], Some(5));
    let mut visited = VisitedBoards::default();
    g.nodes.iter().for_each(|(s, _)| visited.visit(s));
    let mut t = Tally::default();
    for at in 0..g.nodes.len() {
        compare(&b, kinds, &g, &visited, at, &mut t);
    }
    assert!(t.wrong.is_empty(), "wrong answers: {:#?}", t.wrong);
}

macro_rules! brute_force {
    ($($name:ident: $hidden:literal $funnels:literal $ice:literal;)*) => {
        $(#[test]
        fn $name() {
            run(Kinds { hidden: $hidden, funnels: $funnels, ice: $ice });
        })*
    };
}

brute_force! {
    plain_boards: false false false;
    hidden_boards: true false false;
    funnel_boards: false true false;
    ice_boards: false false true;
    hidden_and_funnel_boards: true true false;
    hidden_and_ice_boards: true false true;
    funnel_and_ice_boards: false true true;
    boards_with_all_overlays: true true true;
}
