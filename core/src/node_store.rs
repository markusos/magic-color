//! Compact storage for the boards an A* search has reached.
//!
//! A search on a 15-tube board keeps more than a million boards, and a phone has little memory, so
//! a board must be small. Here one tube is one `u64`, and a board is its tubes sorted into
//! canonical order plus one link word. The sorted words are the key and the board at the same
//! time: each word also carries the position of its tube, which the key comparison ignores. The
//! hash table holds only node ids. Nodes live in fixed blocks, so growth never copies them.
//!
//! Word layout, from the low bit: position 4, cells 40 (4 per cell), fill 4, concealment 10,
//! overlay class 6.

use crate::overlays::Overlays;
use crate::state::{Hidden, State, Tube, MAX_CAP, MAX_TUBES};

pub(crate) type NodeId = u32;

const NO_NODE: NodeId = u32::MAX;
const NODES_PER_BLOCK: usize = 256;
const FIRST_SLOTS: usize = 256;

const POSITION_BITS: u32 = 4;
const CELL_BITS: u32 = 4 * MAX_CAP as u32;
const FILL_SHIFT: u32 = POSITION_BITS + CELL_BITS;
const HIDDEN_SHIFT: u32 = FILL_SHIFT + 4;
const CLASS_SHIFT: u32 = HIDDEN_SHIFT + MAX_CAP as u32;

/// How the search reached a node: the parent, the move from it, and the pours so far.
#[derive(Clone, Copy)]
struct Link {
    parent: NodeId,
    mv: (u8, u8),
    pours: u16,
}

impl Link {
    fn pack(self) -> u64 {
        self.parent as u64
            | (self.pours as u64) << 32
            | (self.mv.0 as u64) << 48
            | (self.mv.1 as u64) << 56
    }

    fn unpack(word: u64) -> Link {
        Link {
            parent: word as u32,
            pours: (word >> 32) as u16,
            mv: ((word >> 48) as u8, (word >> 56) as u8),
        }
    }
}

pub(crate) struct NodeStore<'a> {
    capacity: u8,
    tubes: usize,
    overlays: Overlays<'a>,
    /// The distinct overlay classes of the tubes, with ice and without. A word holds an index.
    classes: Vec<u32>,
    blocks: Vec<Vec<u64>>,
    len: usize,
    /// Open-addressing table of node ids. Its length is a power of two.
    slots: Vec<NodeId>,
}

impl<'a> NodeStore<'a> {
    /// A store for boards with the shape of `state`, under `overlays`.
    pub fn new(state: &State, overlays: Overlays<'a>) -> Self {
        let tubes = state.tubes.len();
        assert!(tubes <= MAX_TUBES, "{tubes} tubes do not fit a packed node");
        let mut classes: Vec<u32> = (0..tubes)
            .flat_map(|b| [0, u16::MAX].map(|thawed| overlays.tube_class(b, thawed)))
            .collect();
        classes.sort_unstable();
        classes.dedup();
        NodeStore {
            capacity: state.capacity,
            tubes,
            overlays,
            classes,
            blocks: Vec::new(),
            len: 0,
            slots: vec![NO_NODE; FIRST_SLOTS],
        }
    }

    /// Record a board that the search reached in `pours` pours, with `step` as its parent and
    /// move. Returns its node if the board is new or if this way is shorter than all before.
    pub fn reach(
        &mut self,
        state: &State,
        hidden: &Hidden,
        pours: u16,
        step: Option<(NodeId, (u8, u8))>,
    ) -> Option<NodeId> {
        let mut buffer = [0u64; MAX_TUBES];
        let words = &mut buffer[..self.tubes];
        let thawed = self.overlays.thawed_colors(state, hidden);
        for (b, word) in words.iter_mut().enumerate() {
            let packed = state.tubes[b].packed();
            *word = b as u64
                | (packed & ((1 << CELL_BITS) - 1)) << POSITION_BITS
                | (state.tubes[b].len() as u64) << FILL_SHIFT
                | (hidden[b] as u64) << HIDDEN_SHIFT
                | self.class_index(b, thawed) << CLASS_SHIFT;
        }
        words.sort_unstable();

        let (parent, mv) = step.unwrap_or((NO_NODE, (0, 0)));
        let link = Link { parent, mv, pours }.pack();
        let slot = self.find_slot(words);
        let known = self.slots[slot];
        if known != NO_NODE {
            if self.pours(known) <= pours {
                return None;
            }
            let node = self.node_mut(known);
            let (link_word, tubes) = node.split_last_mut().expect("a node has a link word");
            tubes.copy_from_slice(words);
            *link_word = link;
            return Some(known);
        }

        let id = self.len as NodeId;
        if self.len.is_multiple_of(NODES_PER_BLOCK) {
            self.blocks
                .push(Vec::with_capacity(NODES_PER_BLOCK * self.stride()));
        }
        let block = self.blocks.last_mut().expect("a block was just made");
        block.extend_from_slice(words);
        block.push(link);
        self.len += 1;
        self.slots[slot] = id;
        if self.len * 4 > self.slots.len() * 3 {
            self.grow_slots();
        }
        Some(id)
    }

    pub fn pours(&self, id: NodeId) -> u16 {
        self.link(id).pours
    }

    /// The board of a node, with each tube at its own position.
    pub fn board(&self, id: NodeId) -> (State, Hidden) {
        let tubes = self.tubes;
        let mut state = State {
            tubes: vec![Tube::EMPTY; tubes],
            capacity: self.capacity,
        };
        let mut hidden = vec![0; tubes];
        for word in &self.node(id)[..tubes] {
            let position = (word & ((1 << POSITION_BITS) - 1)) as usize;
            let fill = (word >> FILL_SHIFT & 0xf) as usize;
            for i in 0..fill {
                let cell = word >> (POSITION_BITS + 4 * i as u32) & 0xf;
                state.tubes[position].push_n(cell as u8, 1);
            }
            hidden[position] = (word >> HIDDEN_SHIFT) as u16 & ((1 << MAX_CAP) - 1);
        }
        (state, hidden)
    }

    /// The moves from the root to a node.
    pub fn line(&self, id: NodeId) -> Vec<(u8, u8)> {
        let mut line = Vec::with_capacity(self.pours(id) as usize);
        let mut link = self.link(id);
        while link.parent != NO_NODE {
            line.push(link.mv);
            link = self.link(link.parent);
        }
        line.reverse();
        line
    }

    fn class_index(&self, tube: usize, thawed: u16) -> u64 {
        let class = self.overlays.tube_class(tube, thawed);
        let index = self.classes.iter().position(|&c| c == class);
        index.expect("`new` lists each class") as u64
    }

    fn stride(&self) -> usize {
        self.tubes + 1
    }

    fn node(&self, id: NodeId) -> &[u64] {
        let (id, stride) = (id as usize, self.stride());
        let at = id % NODES_PER_BLOCK * stride;
        &self.blocks[id / NODES_PER_BLOCK][at..at + stride]
    }

    fn node_mut(&mut self, id: NodeId) -> &mut [u64] {
        let (id, stride) = (id as usize, self.stride());
        let at = id % NODES_PER_BLOCK * stride;
        &mut self.blocks[id / NODES_PER_BLOCK][at..at + stride]
    }

    fn link(&self, id: NodeId) -> Link {
        Link::unpack(self.node(id)[self.tubes])
    }

    /// The slot that holds this board, or the free slot where it belongs.
    fn find_slot(&self, words: &[u64]) -> usize {
        let mask = self.slots.len() - 1;
        let mut slot = hash(words) as usize & mask;
        loop {
            let id = self.slots[slot];
            if id == NO_NODE || same_board(&self.node(id)[..words.len()], words) {
                return slot;
            }
            slot = (slot + 1) & mask;
        }
    }

    fn grow_slots(&mut self) {
        let mask = self.slots.len() * 2 - 1;
        // Free the old table first: the nodes hold all that the new one needs.
        self.slots = Vec::new();
        let mut slots = vec![NO_NODE; mask + 1];
        for id in 0..self.len as NodeId {
            let mut slot = hash(&self.node(id)[..self.tubes]) as usize & mask;
            while slots[slot] != NO_NODE {
                slot = (slot + 1) & mask;
            }
            slots[slot] = id;
        }
        self.slots = slots;
    }
}

fn same_board(a: &[u64], b: &[u64]) -> bool {
    a.iter()
        .zip(b)
        .all(|(x, y)| x >> POSITION_BITS == y >> POSITION_BITS)
}

/// A fast multiply-and-rotate hash over the words without their positions.
fn hash(words: &[u64]) -> u64 {
    let h = words.iter().fold(0u64, |h, w| {
        (h.rotate_left(5) ^ (w >> POSITION_BITS)).wrapping_mul(0x517c_c1b7_2722_0a95)
    });
    h ^ (h >> 32)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::NO_COLOR;

    fn board(tubes: &[&[u8]]) -> State {
        State {
            tubes: tubes.iter().map(|t| Tube::from_cells(t)).collect(),
            capacity: 10,
        }
    }

    #[test]
    fn a_node_gives_back_its_board() {
        let state = board(&[&[11; 10], &[], &[0, 11, 3], &[0, 11, 3]]);
        let hidden = vec![0b01_1111_1111, 0, 0b01, 0];
        let mut store = NodeStore::new(&state, Overlays::default());
        let id = store.reach(&state, &hidden, 0, None).expect("a new board");
        assert_eq!(store.board(id), (state, hidden));
    }

    #[test]
    fn a_known_board_counts_only_if_the_way_is_shorter() {
        let (a, b) = (board(&[&[1], &[2], &[]]), board(&[&[2], &[], &[1]]));
        let hidden = vec![0; 3];
        let mut store = NodeStore::new(&a, Overlays::default());
        let id = store.reach(&a, &hidden, 5, None);
        assert_eq!(store.reach(&b, &hidden, 5, None), None);
        assert_eq!(store.reach(&b, &hidden, 4, None), id);
        assert_eq!(store.board(0).0, b);
        assert_eq!(store.pours(0), 4);
    }

    #[test]
    fn a_locked_tube_makes_a_different_board() {
        let (a, b) = (board(&[&[1], &[]]), board(&[&[], &[1]]));
        let (hidden, funnels) = (vec![0; 2], vec![NO_COLOR, 1]);
        let mut store = NodeStore::new(&a, Overlays::funnels_only(Some(&funnels)));
        assert!(store.reach(&a, &hidden, 0, None).is_some());
        assert!(store.reach(&b, &hidden, 0, None).is_some());
    }

    #[test]
    fn boards_stay_known_when_the_store_grows() {
        let boards: Vec<State> = (0..2000u32)
            .map(|i| board(&[&[0, 1, 2].map(|d| (i / 12u32.pow(d) % 12) as u8), &[5]]))
            .collect();
        let hidden = vec![0; 2];
        // Distinct as a set of tubes, because the second tube is always the same.
        let distinct = 12 * 12 * 12;
        let mut store = NodeStore::new(&boards[0], Overlays::default());
        let new = boards
            .iter()
            .filter(|b| store.reach(b, &hidden, 0, None).is_some())
            .count();
        assert_eq!(new, distinct);
        assert!(boards
            .iter()
            .all(|b| store.reach(b, &hidden, 0, None).is_none()));
    }
}
