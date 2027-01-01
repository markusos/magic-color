/** The guided first board: two colors, three tubes and three pours. No pour can lose it. */
import type { LoadedLevel } from './levelLoader';
import { emptyOverlays } from './mechanics';
import { type GameState, toColors } from './types';

// Only the layout matters: each deal gets new colors, as on the other boards.
const state: GameState = {
  capacity: 4,
  bottles: [
    toColors(['sapphire', 'sapphire', 'ruby', 'ruby']),
    toColors(['ruby', 'ruby', 'sapphire', 'sapphire']),
    [],
  ],
};

const POURS = 3;

export const GUIDE_LEVEL: LoadedLevel = {
  state,
  ...emptyOverlays(state),
  colors: 2,
  bottles: state.bottles.length,
  capacity: state.capacity,
  solution: [],
  minMoves: POURS,
  par: POURS,
  optimal: POURS,
  twoStarMax: POURS + 1,
  seed: 0,
  level: 0, // not a campaign level
  chapter: 0,
  phase: 'easy',
  mechanics: [],
};
