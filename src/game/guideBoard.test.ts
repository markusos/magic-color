import { emptyOverlays } from './mechanics';
import { GUIDE_LEVEL } from './guideBoard';
import { isWonState, reachableClosure, solveViaHints } from '../test/core';

const positions = reachableClosure(GUIDE_LEVEL.state, JSON.stringify);

it('no pour can lose the guided board', () => {
  expect(positions).toHaveLength(8);
  expect(positions.filter((state) => isWonState(state))).toHaveLength(3);
  for (const state of positions) expect(solveViaHints(state)).not.toBeNull();
});

it('takes three pours, and holds no mechanic', () => {
  const { state, hidden, funnels, ice, optimal } = GUIDE_LEVEL;
  expect(solveViaHints(state)).toHaveLength(3);
  expect(optimal).toBe(3);
  expect({ hidden, funnels, ice }).toEqual(emptyOverlays(state));
});
