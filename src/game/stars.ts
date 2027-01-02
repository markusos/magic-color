/**
 * Star rating for a solve, driven by the level's offline-computed solution structure. The bake (via
 * `nearOptimalCutoffs`) knows the optimal player-pour count of most boards and the adjusted
 * ceiling of the near-optimal band (`twoStarMax`) — the second distinct achievable solution length above
 * optimal. On those boards the rating is exact, not a tolerance fudge:
 *
 *   3 stars — a perfect solve: at most `optimal` pours
 *   2 stars — within the adjusted near-optimal band (≈1–2 steps off optimal, snapped to what the
 *             board actually offers)
 *   1 star  — any solve beyond that (just finishing)
 *
 * On a board that the exact search can't crack, `optimal` is only an estimate: the length of a known win
 * (`optimalExact: false` in the provenance). It can be far above the true optimum. Level 32 has 47 against
 * a true 32, and level 188 has 57 against 37. So 3 stars are easier to get there. On these boards
 * `twoStarMax` is `optimal + 2`.
 */

/** A solve earns at most 3 and at least 1 star. */
export type Stars = 1 | 2 | 3;

/**
 * Stars earned for solving in `moves`, given the level's `optimal` (3★ cutoff) and `twoStarMax`
 * (2★ ceiling). A solve at or under optimal is perfect (3★) — clamping handles the in-progress
 * projection, which starts at 0 moves and so reads as 3★ until the player exceeds optimal.
 */
export function starsFor(moves: number, optimal: number, twoStarMax: number): Stars {
  if (moves <= optimal) return 3;
  if (moves <= twoStarMax) return 2;
  return 1;
}

/** What the rating of an attempt depends on. */
export interface Attempt {
  /** Pours on the board now. */
  moves: number;
  undos: number;
  hintUsed: boolean;
  optimal: number;
  twoStarMax: number;
}

/**
 * The score and the rating of an attempt, finished or not. An undo counts toward the score, and help
 * (a hint or a "Go Back") caps the rating at 1 star. The live stars, the win panel and the saved record all use this.
 */
export function rateAttempt({ moves, undos, hintUsed, optimal, twoStarMax }: Attempt): {
  score: number;
  stars: Stars;
} {
  const score = moves + undos;
  return { score, stars: hintUsed ? 1 : starsFor(score, optimal, twoStarMax) };
}
