import { afterPour, type PlayedBoard } from './attempt';
import { planTap } from './session';
import { emptyOverlays } from '../game/mechanics';
import { board } from '../test/board';

describe('afterPour', () => {
  it('replays pours on plain state, and keeps each board before a pour for undo', () => {
    const start = board([['r', 'r'], ['g', 'g', 'r'], ['g'], ['g', 'r']], 4);
    const overlays = {
      ...emptyOverlays(start),
      hidden: [[false, false], [false, true, false], [false], [true, false]],
    };
    const before = { current: start, hidden: overlays.hidden, history: [], hiddenHistory: [], moves: [] };

    let state: PlayedBoard = before;
    for (const [from, to] of [
      [1, 0],
      [3, 0],
    ] as const) {
      const plan = planTap(state.current, { ...overlays, hidden: state.hidden }, from, to);
      if (plan.kind !== 'pour') throw new Error('expected a pour');
      state = afterPour(state, plan);
    }

    expect(state.current).toEqual(board([['r', 'r', 'r', 'r'], ['g', 'g'], ['g'], ['g']], 4));
    expect(state.hidden).toEqual([[false, false, false, false], [false, false], [false], [false]]);
    expect(state.moves).toMatchObject([
      { from: 1, to: 0, count: 1 },
      { from: 3, to: 0, count: 1 },
    ]);
    expect(state.history[0]).toBe(start);
    expect(state.history[1]).toEqual(board([['r', 'r', 'r'], ['g', 'g'], ['g'], ['g', 'r']], 4));
    expect(state.hiddenHistory[0]).toBe(overlays.hidden);
    expect(state.hiddenHistory).toHaveLength(2);
    expect(before.history).toEqual([]); // the input does not change
  });
});
