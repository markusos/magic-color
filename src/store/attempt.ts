/** Pure steps of one attempt: state in, state out. Nothing here commits, records or stores. */
import type { HiddenGrid } from '../game/hidden';
import type { LoadedLevel } from '../game/levelLoader';
import type { OverlaySet } from '../game/mechanics';
import { DEFAULT_CAPACITY } from '../game/palette';
import { mechanicsForLevel, phaseForLevel } from '../game/progression';
import { recolorBoard } from '../game/recolor';
import { shuffleBottles } from '../game/shuffle';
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

/** The fields that change when the player returns to an earlier board of the attempt. */
export type Rewound = PlayedBoard & Pick<GameStore, 'undos' | 'selected' | 'hint'>;

/**
 * The attempt back at the board after `pours` pours. Each pour that it takes back counts as one undo, so
 * the score stays the same and the rating cannot get better.
 */
export function rewindTo(
  { current, hidden, history, hiddenHistory, moves, undos }: PlayedBoard & Pick<GameStore, 'undos'>,
  pours: number,
): Rewound {
  return {
    current: history[pours] ?? current,
    hidden: hiddenHistory[pours] ?? hidden,
    history: history.slice(0, pours),
    hiddenHistory: hiddenHistory.slice(0, pours),
    moves: moves.slice(0, pours),
    undos: undos + (moves.length - pours),
    selected: null,
    hint: null,
  };
}

/**
 * The per-attempt fields, cleared.
 *
 * {@link boardFields} uses this list for each new board, and the store uses it when a load begins. A
 * missed field keeps its value from the previous attempt: a leftover reject-shake token once made a
 * tube twitch on a brand-new board.
 *
 * A function, not a constant: the empty arrays must not be shared between two live states. Typed as
 * an exact `Pick` rather than `Partial`, so it can also build the store's initial state — and so
 * adding a per-attempt field to {@link GameStore} is a compile error until it is reset here too.
 */
type ClearedAttempt = Pick<
  GameStore,
  | 'history'
  | 'hiddenHistory'
  | 'moves'
  | 'undos'
  | 'newBest'
  | 'selected'
  | 'rejectedTube'
  | 'rejectedNonce'
  | 'hint'
  | 'hintUsed'
  | 'hintLoading'
  | 'hintUnavailable'
  | 'hintUnavailableReason'
  | 'rescuing'
  | 'rescueResult'
  | 'autoSolving'
  | 'autoSolveNotice'
  | 'loadFailed'
>;

export const clearedAttempt = (): ClearedAttempt => ({
  history: [],
  hiddenHistory: [],
  moves: [],
  undos: 0,
  newBest: false,
  selected: null,
  rejectedTube: null,
  rejectedNonce: 0,
  hint: null,
  hintUsed: false,
  hintLoading: false,
  hintUnavailable: false,
  hintUnavailableReason: null,
  rescuing: false,
  rescueResult: null,
  autoSolving: false,
  autoSolveNotice: null,
  loadFailed: false,
});

/** What a level is, in the colors and the tube order of the generator. Restart deals it again. */
export type LevelFields = Pick<
  GameStore,
  | 'initial'
  | 'initialHidden'
  | 'initialFunnels'
  | 'initialIce'
  | 'initialFirstMove'
  | 'phase'
  | 'mechanics'
  | 'optimal'
  | 'twoStarMax'
  | 'liveProvenance'
>;

export const levelFields = (level: LoadedLevel): LevelFields => ({
  initial: level.state,
  initialHidden: level.hidden,
  initialFunnels: level.funnels,
  initialIce: level.ice,
  initialFirstMove: level.firstMove ?? null,
  phase: level.phase,
  mechanics: level.mechanics,
  optimal: level.optimal,
  twoStarMax: level.twoStarMax,
  liveProvenance: level.liveProvenance ?? null,
});

/** An empty board for a start level that must still be generated. Only its header is visible. */
export const pendingLevelFields = (level: number): LevelFields => ({
  initial: { bottles: [], capacity: DEFAULT_CAPACITY },
  initialHidden: [],
  initialFunnels: [],
  initialIce: [],
  initialFirstMove: null,
  phase: phaseForLevel(level),
  mechanics: mechanicsForLevel(level),
  optimal: 0,
  twoStarMax: 2,
  liveProvenance: null,
});

/** The board on the table at the start of an attempt. */
export type BoardFields = ClearedAttempt & OverlaySet & Pick<GameStore, 'current' | 'opening'>;

/**
 * Deal a level as a new attempt. Each deal has new colors. A restart also moves the tubes, so that a
 * solved level cannot be replayed from muscle memory, and the opening pour moves with them.
 */
export function boardFields(level: LevelFields, { shuffle = false } = {}): BoardFields {
  let state = level.initial;
  let overlays: OverlaySet = {
    hidden: level.initialHidden,
    funnels: level.initialFunnels,
    ice: level.initialIce,
  };
  let firstMove = level.initialFirstMove;
  if (shuffle) {
    const { perm, ...shuffled } = shuffleBottles(state, overlays);
    ({ state, overlays } = shuffled);
    firstMove &&= { from: perm.indexOf(firstMove.from), to: perm.indexOf(firstMove.to) };
  }
  const { board, overlays: display } = recolorBoard(state, overlays);
  return {
    ...clearedAttempt(),
    ...display,
    current: board,
    opening: firstMove && { board, move: firstMove },
  };
}
