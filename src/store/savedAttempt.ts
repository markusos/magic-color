/**
 * The unfinished attempts, as the browser keeps them: the board comes back after a reload. Each slot has
 * its own storage key, so a pour on the daily board cannot replace a campaign attempt.
 *
 * A slot holds the opening board and the pours. A restore plays the pours through the core, which
 * rebuilds each board and refuses a pour that the rules do not allow. A slot that fails a check is
 * deleted, and the caller then loads a fresh board. Nothing here throws, commits or records.
 *
 * Several tabs can play the same board. Each tab keeps the text of each slot as it last read or wrote it
 * (see {@link SeenSlots}). Another text for the same board is an attempt that another tab saved later, and
 * the tab must take it over before it writes or deletes. The text decides and not `savedAt`, because two
 * attempts can have the same time, and a clock can go back.
 */
import { coreWasmReady, type HintMove } from '../game/coreWasm';
import { isDateKey } from '../game/daily';
import { BAKED_LEVEL_COUNT, getLevel } from '../game/levelLoader';
import { GENERATOR_VERSION } from '../game/levels.meta';
import type { OverlaySet } from '../game/mechanics';
import { PALETTE } from '../game/palette';
import { MECHANICS } from '../game/progression';
import type { Color, Difficulty, GameState, Mechanic } from '../game/types';
import { storageKey } from '../storage';
import {
  afterPour,
  type BoardFields,
  clearedAttempt,
  type LevelFields,
  levelFields,
  type PlayedBoard,
} from './attempt';
import type { GameStore } from './gameStore';
import { planTap, viewOf } from './session';

const VERSION = 1;

/**
 * The campaign level at the frontier, one older campaign level, the daily board that the player started on
 * its own day, and the one of a past day.
 */
const SLOTS = ['campaign', 'replay', 'daily', 'archive'] as const;
export type Slot = (typeof SLOTS)[number];

const slotKey = (slot: Slot) => storageKey(`attempt:${slot}`);

/** Whether `key` is the storage key of a slot. */
export const isSlotKey = (key: string): boolean => SLOTS.some((slot) => slotKey(slot) === key);

/** The stored text of each slot that one tab has put in play or written. Each store has its own. */
export type SeenSlots = Map<Slot, string>;

export interface SavedAttempt {
  v: typeof VERSION;
  /** The run that the attempt belongs to (see `Progress.epoch`). "Start Over" begins a new one. */
  epoch: number;
  /** When it was saved, in ms. The app starts with the newest attempt. */
  savedAt: number;
  mode: 'campaign' | 'daily';
  /** The campaign position. On a daily board, the level that the player saw before it. */
  level: number;
  /** The day of a daily board, else null. */
  dailyKey: string | null;
  /** `dailyLate` of a daily board. A slot from before this field has none, and its board is on time. */
  late?: boolean;
  /** The opening board in the colors and the tube order on the screen, and its overlays. */
  board: GameState;
  overlays: OverlaySet;
  /** The first pour of the committed winning line in this tube order, or null for a live board. */
  openingMove: HintMove | null;
  pours: [from: number, to: number][];
  undos: number;
  hintUsed: boolean;
  optimal: number;
  twoStarMax: number;
  phase: Difficulty;
  mechanics: readonly Mechanic[];
  /** The bake that the board comes from. */
  generatorVersion: string;
}

/** What makes two attempts the same one. */
type AttemptId = Pick<GameStore, 'mode' | 'level' | 'dailyKey'>;

const isSameBoard = (a: AttemptId, b: AttemptId): boolean =>
  a.mode === b.mode && (a.mode === 'daily' ? a.dailyKey === b.dailyKey : a.level === b.level);

/** Whether the player has done something on the board that a reload must not lose. */
export const isPlayed = ({ moves, undos, hintUsed }: Pick<GameStore, 'moves' | 'undos' | 'hintUsed'>) =>
  moves.length > 0 || undos > 0 || hintUsed;

/** The attempt in play as it is saved, or null when it is not one to save. */
export function toSavedAttempt(state: GameStore, epoch: number): SavedAttempt | null {
  const { mode, level, dailyKey, current, hidden, funnels, ice, history, hiddenHistory } = state;
  // A won board is over. An auto-solve run is not the player's own work.
  if (state.loading || state.autoSolving || state.status === 'won' || !isPlayed(state)) return null;
  if (mode !== 'campaign' && mode !== 'daily') return null;
  if (state.moves.length > MAX_POURS) return null;
  if (mode === 'campaign' && level > BAKED_LEVEL_COUNT) return null;

  return {
    v: VERSION,
    epoch,
    savedAt: Date.now(),
    mode,
    level: Math.min(level, BAKED_LEVEL_COUNT),
    dailyKey: mode === 'daily' ? dailyKey : null,
    late: mode === 'daily' && state.dailyLate,
    board: history[0] ?? current,
    overlays: { hidden: hiddenHistory[0] ?? hidden, funnels, ice },
    openingMove: state.opening?.move ?? null,
    pours: state.moves.map(({ from, to }) => [from, to]),
    undos: state.undos,
    hintUsed: state.hintUsed,
    optimal: state.optimal,
    twoStarMax: state.twoStarMax,
    phase: state.phase,
    mechanics: state.mechanics,
    generatorVersion: GENERATOR_VERSION,
  };
}

/** The limits of the core (`core/src/state.rs`). A board beyond them must not reach it. */
const MAX_TUBES = 16;
const MAX_CAPACITY = 10;

/**
 * The replay of each pour costs time at the start of the app, and damaged data must not block it. No board
 * needs a tenth of this. A longer attempt goes on, and its slot keeps the state at the limit.
 */
export const MAX_POURS = 2_000;

const PHASES: readonly unknown[] = ['easy', 'normal', 'hard'] satisfies Difficulty[];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isWhole = (value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number =>
  Number.isSafeInteger(value) && Number(value) >= min && Number(value) <= max;

/** Whether `value` is a list with one entry per item of `shape`, and each entry passes `test`. */
const fits = <S>(
  value: unknown,
  shape: readonly S[],
  test: (entry: unknown, item: S) => boolean,
): value is unknown[] =>
  Array.isArray(value) && value.length === shape.length && shape.every((item, i) => test(value[i], item));

const isColor = (value: unknown): value is Color => (PALETTE as readonly unknown[]).includes(value);
const isTint = (value: unknown): boolean => value === null || isColor(value);

/** A board that a level can open with: each color has the cells for exactly one full tube. */
function isOpeningBoard(value: unknown): value is GameState {
  if (!isRecord(value)) return false;
  const { bottles, capacity } = value;
  if (!isWhole(capacity, 1, MAX_CAPACITY)) return false;
  if (!Array.isArray(bottles) || bottles.length > MAX_TUBES) return false;
  const isBottle = (b: unknown) => Array.isArray(b) && b.length <= capacity && b.every(isColor);
  if (!bottles.every(isBottle)) return false;
  const cells: unknown[] = bottles.flat();
  const colors = new Set(cells);
  return colors.size > 0 && [...colors].every((c) => cells.filter((cell) => cell === c).length === capacity);
}

/** Overlays with the shape of `board`. The ice of a tube is one block of one tint from the bottom. */
function areOverlays(value: unknown, { bottles }: GameState): value is OverlaySet {
  if (!isRecord(value)) return false;
  const isIce = (column: unknown, bottle: readonly Color[]) =>
    fits(column, bottle, isTint) &&
    column.every((tint, i) => i === 0 || tint === null || tint === column[i - 1]);
  return (
    fits(value.hidden, bottles, (column, bottle) =>
      fits(column, bottle, (cell) => typeof cell === 'boolean'),
    ) &&
    fits(value.funnels, bottles, isTint) &&
    fits(value.ice, bottles, isIce)
  );
}

function isSavedAttempt(value: unknown): value is SavedAttempt {
  if (!isRecord(value)) return false;
  const { mode, dailyKey, late, board, openingMove, pours, mechanics } = value;
  if (value.v !== VERSION || !isOpeningBoard(board) || !areOverlays(value.overlays, board)) return false;
  const isPair = (from: unknown, to: unknown) => {
    const last = board.bottles.length - 1;
    return isWhole(from, 0, last) && isWhole(to, 0, last);
  };
  const isBoardId =
    mode === 'daily'
      ? typeof dailyKey === 'string' && isDateKey(dailyKey)
      : mode === 'campaign' && dailyKey === null;
  return (
    isBoardId &&
    (late === undefined || typeof late === 'boolean') &&
    isWhole(value.level, 1, BAKED_LEVEL_COUNT) &&
    isWhole(value.epoch, 0) &&
    isWhole(value.savedAt, 0) &&
    (openingMove === null || (isRecord(openingMove) && isPair(openingMove.from, openingMove.to))) &&
    Array.isArray(pours) &&
    pours.length <= MAX_POURS &&
    pours.every((pour: unknown) => Array.isArray(pour) && pour.length === 2 && isPair(pour[0], pour[1])) &&
    isWhole(value.undos, 0) &&
    typeof value.hintUsed === 'boolean' &&
    isWhole(value.optimal, 1) &&
    isWhole(value.twoStarMax, value.optimal + 1) &&
    PHASES.includes(value.phase) &&
    Array.isArray(mechanics) &&
    mechanics.every((mechanic) => (MECHANICS as readonly unknown[]).includes(mechanic)) &&
    typeof value.generatorVersion === 'string'
  );
}

/** Read a stored slot. Anything but a complete attempt of this version gives null. */
export function parseAttempt(raw: string): SavedAttempt | null {
  try {
    const value: unknown = JSON.parse(raw);
    return isSavedAttempt(value) ? value : null;
  } catch {
    return null;
  }
}

/** Whether a later version of the app wrote this slot, in a format that this one does not know. */
function isLaterFormat(raw: string): boolean {
  try {
    const value: unknown = JSON.parse(raw);
    return isRecord(value) && isWhole(value.v, VERSION + 1);
  } catch {
    return false;
  }
}

/**
 * Play the saved pours on the opening board, under the rules of the core. Null when one of them is not a
 * real pour, or when the board is won: a won board is over, and its record is already kept.
 */
export function replayAttempt({
  board,
  overlays,
  pours,
}: Pick<SavedAttempt, 'board' | 'overlays' | 'pours'>): PlayedBoard | null {
  let played: PlayedBoard = {
    current: board,
    hidden: overlays.hidden,
    history: [],
    hiddenHistory: [],
    moves: [],
  };
  for (const [from, to] of pours) {
    const plan = planTap(played.current, { ...overlays, hidden: played.hidden }, from, to);
    if (plan.kind !== 'pour') return null;
    played = afterPour(played, plan);
  }
  const { status } = viewOf(played.current, { ...overlays, hidden: played.hidden }, null);
  return status === 'won' ? null : played;
}

/**
 * The tubes of a board without their order and their colors. A deal changes only those two, so the board
 * of a level always keeps this layout.
 */
export function layoutOf({ bottles, capacity }: GameState, { hidden, funnels, ice }: OverlaySet): string {
  const tubes = bottles.map((bottle, t) =>
    JSON.stringify([
      bottle.map((color) => bottle.indexOf(color)),
      hidden[t],
      funnels[t] !== null,
      ice[t]?.map((tint) => tint !== null),
    ]),
  );
  return [capacity, ...tubes.sort()].join();
}

/**
 * The level of a saved attempt, without its board, or null when the board is not the one of that level.
 * A campaign level takes its star limits from the shipped data, because a recheck can correct them. Only
 * the slot knows those of a daily board: another version of the app can make another board for that day.
 */
function savedLevelFields(saved: SavedAttempt): Omit<LevelFields, `initial${string}`> | null {
  const { mode, phase, mechanics, optimal, twoStarMax } = saved;
  if (mode === 'daily') return { phase, mechanics, optimal, twoStarMax, liveProvenance: null };
  if (saved.generatorVersion !== GENERATOR_VERSION) return null;
  const level = getLevel(saved.level);
  const isItsBoard = layoutOf(level.state, level) === layoutOf(saved.board, saved.overlays);
  return isItsBoard ? levelFields(level) : null;
}

/** An attempt as it is in its slot, with the stored text. */
interface StoredAttempt {
  slot: Slot;
  raw: string;
  saved: SavedAttempt;
}

/** An attempt that is ready to go back in play. */
export interface Resumable extends StoredAttempt {
  fields: LevelFields & BoardFields;
}

/** Rebuild the attempt. Null when the slot does not hold one that can go on. */
function resume(saved: SavedAttempt): Resumable['fields'] | null {
  const { board, overlays, openingMove, undos, hintUsed } = saved;
  const level = savedLevelFields(saved);
  const played = replayAttempt(saved);
  if (!level || !played) return null;
  if (openingMove && planTap(board, overlays, openingMove.from, openingMove.to).kind !== 'pour') return null;
  return {
    ...level,
    // Restart deals from these. All five have the tube order of the saved board.
    initial: board,
    initialHidden: overlays.hidden,
    initialFunnels: overlays.funnels,
    initialIce: overlays.ice,
    initialFirstMove: openingMove,
    ...clearedAttempt(),
    funnels: overlays.funnels,
    ice: overlays.ice,
    ...played,
    // The replay starts from this same object, so `opening` still matches after an undo of each pour.
    opening: openingMove && { board, move: openingMove },
    undos,
    hintUsed,
  };
}

/** The stored text of a slot, or null when it is empty or the storage is not available. */
function rawSlot(slot: Slot): string | null {
  try {
    return localStorage.getItem(slotKey(slot));
  } catch {
    return null;
  }
}

/** Delete a slot. A failure is silent: the next start checks the slot again. */
function removeSlot(slot: Slot): void {
  try {
    localStorage.removeItem(slotKey(slot));
  } catch {
    // Storage unavailable.
  }
}

/**
 * The attempt in a slot, for the run `epoch`. An unreadable one and one from before "Start Over" are
 * deleted. A newer run is not for this tab: another tab started over, and this one does not know it yet.
 * A later format is not for this tab either: it stays for the tabs that already run the next version.
 */
function readSlot(slot: Slot, epoch: number): StoredAttempt | null {
  const raw = rawSlot(slot);
  if (raw === null) return null;
  const saved = parseAttempt(raw);
  if (saved && saved.epoch >= epoch) return saved.epoch === epoch ? { slot, raw, saved } : null;
  if (!isLaterFormat(raw)) removeSlot(slot);
  return null;
}

/** The newest attempt of the run `epoch` that `isWanted` accepts and that can go on, or null. */
export function newestAttempt(
  epoch: number,
  isWanted: (saved: SavedAttempt, stored: StoredAttempt) => boolean,
): Resumable | null {
  // Without the core, no attempt can be checked. The start then fails, and the retry needs the slots.
  if (!coreWasmReady()) return null;
  const found = SLOTS.flatMap((slot) => {
    const stored = readSlot(slot, epoch);
    return stored && isWanted(stored.saved, stored) ? [stored] : [];
  }).sort((a, b) => b.saved.savedAt - a.saved.savedAt);
  for (const stored of found) {
    try {
      const fields = resume(stored.saved);
      if (fields) return { ...stored, fields };
    } catch (err) {
      // The core refused the board. A damaged slot must never stop the start of the app.
      console.warn('[resume] the saved attempt is not usable', err);
    }
    removeSlot(stored.slot);
  }
  return null;
}

/**
 * The attempt on `board` that another tab saved after this tab last read or wrote it, or null. One that
 * cannot go on, for example after a free pour, is deleted as at each other read.
 */
export const unseenAttempt = (board: AttemptId, epoch: number, seen: SeenSlots): Resumable | null =>
  newestAttempt(epoch, (saved, { slot, raw }) => isSameBoard(saved, board) && seen.get(slot) !== raw);

/**
 * Whether a slot holds the daily board of the date `key`. One of a later format counts as that board, because
 * this version cannot read its date.
 */
export function holdsDaily(slot: Slot, key: string, epoch: number): boolean {
  const stored = readSlot(slot, epoch);
  return stored ? stored.saved.dailyKey === key : isLaterFormat(rawSlot(slot) ?? '');
}

/**
 * Save an attempt. The caller has no {@link unseenAttempt} on that board. A failure is silent: the game goes
 * on, and only a reload loses the board.
 */
export function writeAttempt(slot: Slot, saved: SavedAttempt, seen: SeenSlots): void {
  const raw = JSON.stringify(saved);
  try {
    localStorage.setItem(slotKey(slot), raw);
  } catch {
    return; // Storage unavailable or full.
  }
  seen.set(slot, raw);
  // The frontier can move past a level in play. Its attempt then changes the slot, and the old copy goes.
  const older = slot === 'replay' ? readSlot('campaign', saved.epoch) : null;
  if (older && isSameBoard(older.saved, saved)) removeSlot('campaign');
}

/** Delete the saved attempt of one board, in each slot. Other boards and unseen attempts stay. */
export function clearAttempt(board: AttemptId, epoch: number, seen: SeenSlots): void {
  for (const slot of SLOTS) {
    const stored = readSlot(slot, epoch);
    if (stored && isSameBoard(stored.saved, board) && seen.get(slot) === stored.raw) removeSlot(slot);
  }
}
