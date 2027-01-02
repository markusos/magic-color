# Frozen golden vectors

Regression pins for the Rust core (`core/tests/*` replays them and requires exact agreement):

- `rng.json` — raw mulberry32 u32 draws (stored as u32, not floats — serde's default float
  parse is off-by-1-ulp).
- `solver.json` — generated boards + solutions, mechanic overlays, capped-search results and
  useful-move sets.
- `difficulty.json` — difficulty metrics, composite scores, slot assignments.

These were emitted from the JS implementation at the Rust-port cutover (Track F) and are
**frozen**: the JS twin and its emitter (`scripts/emit-vectors.ts`) were retired once the port
proved parity, so the vectors can no longer be regenerated from a second implementation. They
pin the core against *unintentional* drift. On an intentional rule change, update the affected
vectors from the Rust side (add a small emitter in `core/` or hand-edit the affected entries)
in the same commit as the rule change — and say so in the commit message.

## Intentional changes since the freeze

**Funnels make tubes different.** The retired solver treated each tube as interchangeable. It
dropped every pour of a solid tube into an empty tube, and it kept only the first empty tube that
accepts the color. With funnels that is wrong: a pour from an ordinary tube into a locked empty
tube frees the ordinary tube. The core now keeps such a pour when the overlays of the two tubes
differ. Only these entries changed, and the Rust core supplied the new values:

- `solver.json`, `trace[].usefulMoves`: 46 steps in the seeds 101, 404, 707, 808, 909 and 1010
  have more moves. Each new move is one of two kinds: a solid tube pours into an empty tube with a
  different funnel, or a mixed tube pours into an empty tube whose funnel differs from the first
  empty tube in the list. No old move left a list, and the order is the same.
- `difficulty.json`, `deadEndDensityBits`: seed 808 went from 3/24 to 0/24, and seed 909 from 6/24
  to 1/24. The old solver called boards dead that have a win. The random playouts also draw from
  the longer move lists, so they visit other boards.
- `solver.json`, `hint`: seed 404 went from `[0, 1]` to `[1, 4]`. Both moves start a shortest win
  (15 pours). The search also treats thawed ice as no ice, so it reaches equal candidates in
  another order.
- `difficulty.json`, `compositeScoreBits` and `slotPicks`: the scores of the cases with the
  indexes 7 and 8 follow from their dead-end densities, and three slots take another case.

Boards, solutions, overlays, optima and star cutoffs did not change.
