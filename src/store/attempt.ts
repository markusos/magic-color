/** Pure steps of one attempt: state in, state out. Nothing here commits, records or stores. */
import type { HiddenGrid } from '../game/hidden';
import type { GameState, Move } from '../game/types';
import type { GameStore } from './gameStore';

/** A pour that the core has decided: the board after it, and the cells that are still hidden. */
export interface Pour {
  next: GameState;
  move: Move;
  revealedHidden: HiddenGrid;
}

/** The fields that a pour reads. The two histories and `moves` always have the same length. */
export type PlayedBoard = Pick<GameStore, 'current' | 'hidden' | 'history' | 'hiddenHistory' | 'moves'>;

/** The attempt after `pour`. It keeps the board before the pour for undo, and ends a selection or hint. */
export function afterPour(
  { current, hidden, history, hiddenHistory, moves }: PlayedBoard,
  { next, move, revealedHidden }: Pour,
): PlayedBoard & Pick<GameStore, 'selected' | 'hint'> {
  return {
    current: next,
    hidden: revealedHidden,
    history: [...history, current],
    hiddenHistory: [...hiddenHistory, hidden],
    moves: [...moves, move],
    selected: null,
    hint: null,
  };
}
