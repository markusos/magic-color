/** "Go Back" on the real store and the real core: what the player gets, and what it costs. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from './gameStore';
import { rateAttempt } from '../game/stars';
import { board } from '../test/board';
import { solveViaHints } from '../test/core';
import { DEAD_END, DEAD_END_AT_ONCE, play, playToDeadEnd } from '../test/deadEnd';
import { playBoard, resetStore } from '../test/store';

const store = () => useGameStore.getState();

beforeEach(resetStore);

async function goBack() {
  store().goBack();
  await vi.waitFor(() => expect(store().rescuing).toBe(false));
}

/** Pour the shortest win from the board in play. */
function win() {
  const line = solveViaHints(store().current, store());
  if (!line) throw new Error('expected a board that can be won');
  play(line.map(({ from, to }) => [from, to] as const));
  expect(store().status).toBe('won');
}

const concealed = {
  hidden: [[false, false, false], [false, true, false], [false, false, false], [false, false, false], []],
};
/** The concealed cell shows after the mistake, so going back must conceal it again. */
const HIDDEN_DEAD_END = {
  tubes: [['g', 'y', 'b'], ['y', 'b', 'r'], ['g', 'g', 'r'], ['y', 'r', 'b'], []],
  pours: [
    [1, 4],
    [3, 1],
    [2, 4],
    [4, 3],
    [3, 4],
  ] as const,
};

describe('going back from a dead end', () => {
  it('lets the player win, and the win earns 1 star', async () => {
    playToDeadEnd(DEAD_END, { optimal: 50, twoStarMax: 60 });
    await goBack();
    expect(store().status).toBe('playing');
    expect(store().moves).toHaveLength(DEAD_END.lastWinnable);
    win();
    expect(store().bestStars).toBe(1);
  });

  it.each(['daily', 'endless'] as const)('limits a %s board to 1 star too', async (mode) => {
    playToDeadEnd(DEAD_END, { mode, dailyKey: '2026-07-01', optimal: 50, twoStarMax: 60 });
    await goBack();
    expect(rateAttempt({ ...store(), moves: store().moves.length }).stars).toBe(1);
  });

  it('gives the board, the cost and the concealed cells of the same undos', async () => {
    const line = [...HIDDEN_DEAD_END.pours];
    const start = () => playBoard(board(HIDDEN_DEAD_END.tubes, 3), concealed);
    const result = () => {
      const { current, hidden, history, hiddenHistory, moves, undos } = store();
      return { current, hidden, history, hiddenHistory, moves, undos };
    };
    start();
    play(line);
    expect(store().status).toBe('deadlocked');
    expect(store().hidden.flat()).not.toContain(true);
    await goBack();
    const rescued = result();
    const pours = rescued.moves.length;
    expect(pours).toBeGreaterThan(0);
    expect(pours).toBeLessThan(line.length);

    start();
    play(line);
    while (store().moves.length > pours) store().undo();
    expect(rescued).toEqual(result());
  });

  it('never gives a better score than the same undos', async () => {
    playToDeadEnd();
    await goBack();
    win();
    const rescued = store().best;

    resetStore();
    playToDeadEnd();
    while (store().moves.length > DEAD_END.lastWinnable) store().undo();
    win();
    expect(rescued).toBe(store().best);
  });

  it('does not count as a hint on the stats screen', async () => {
    playToDeadEnd();
    await goBack();
    expect(store().campaignStats().hintsUsed).toBe(0);
  });

  it('works again after the next dead end', async () => {
    playToDeadEnd();
    await goBack();
    play(DEAD_END.pours.slice(DEAD_END.lastWinnable));
    expect(store().status).toBe('deadlocked');
    expect(store().rescueResult).toBeNull(); // "You can win from here" is no longer true
    await goBack();
    expect(store().moves).toHaveLength(DEAD_END.lastWinnable);
    expect(store().undos).toBe(6);
  });

  it('works on a board that only goes in circles', async () => {
    playToDeadEnd();
    useGameStore.setState({ status: 'stuck' });
    await goBack();
    expect(store().rescueResult).toBe('found');
  });
});

describe('when the first pour was the mistake', () => {
  it('starts the board again at no cost: a win can earn 3 stars', async () => {
    playToDeadEnd(DEAD_END_AT_ONCE, { optimal: 50, twoStarMax: 60 });
    const { boardNonce } = store();
    await goBack();
    expect(store().rescueResult).toBe('restarted');
    expect(store().boardNonce).toBe(boardNonce + 1);
    expect(store()).toMatchObject({ moves: [], history: [], undos: 0, hintUsed: false, status: 'playing' });
    win();
    expect(store().bestStars).toBe(3);
  });
});

describe('when there is nothing to go back to', () => {
  it('does nothing on a board in play', () => {
    playBoard(board(DEAD_END.tubes, 3));
    play(DEAD_END.pours.slice(0, 3)); // lost already, but the player does not know
    store().goBack();
    expect(store().rescuing).toBe(false);
  });

  it('does nothing after one pour, because Restart gives the same board', () => {
    playToDeadEnd();
    useGameStore.setState({ history: store().history.slice(-1), moves: store().moves.slice(-1) });
    store().goBack();
    expect(store().rescuing).toBe(false);
  });
});
