/** A small board and a line of pours that gets stuck on it, for the "Go Back" specs. */
import { useGameStore, type GameStore } from '../store/gameStore';
import { board } from './board';
import { playBoard } from './store';

type Pours = readonly (readonly [from: number, to: number])[];

interface DeadEnd {
  tubes: string[][];
  pours: Pours;
  /** The last position that can still be won, counted in pours. */
  lastWinnable: number;
}

/** The third pour is the mistake. Two more pours then lead to a board with no legal pour. */
export const DEAD_END: DeadEnd = {
  tubes: [['b', 'r', 'g'], ['y', 'g', 'r'], ['y', 'r', 'b'], ['b', 'y', 'g'], []],
  pours: [
    [1, 4],
    [0, 1],
    [0, 4],
    [2, 0],
    [2, 4],
  ],
  lastWinnable: 2,
};

/** The same line from its third board, so the FIRST pour is the mistake. */
export const DEAD_END_AT_ONCE: DeadEnd = {
  tubes: [['b', 'r'], ['y', 'g', 'g'], ['y', 'r', 'b'], ['b', 'y', 'g'], ['r']],
  pours: DEAD_END.pours.slice(2),
  lastWinnable: 0,
};

export function play(pours: Pours): void {
  for (const [from, to] of pours) {
    useGameStore.getState().tapBottle(from);
    useGameStore.getState().tapBottle(to);
  }
}

/** Put the board in play and pour until there is no legal pour. */
export function playToDeadEnd(deadEnd: DeadEnd = DEAD_END, overrides: Partial<GameStore> = {}): void {
  playBoard(board(deadEnd.tubes, 3), overrides);
  play(deadEnd.pours);
  const { status, moves } = useGameStore.getState();
  if (status !== 'deadlocked' || moves.length !== deadEnd.pours.length) {
    throw new Error(`expected a dead end, got ${status} after ${moves.length} pours`);
  }
}
