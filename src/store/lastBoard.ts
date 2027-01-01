/**
 * Which board was last on the screen. An untouched board is in no slot of `savedAttempt`, so the slots
 * alone cannot tell a reload what to show. This record holds only the name of the board, and no pours.
 *
 * Each write goes to two places. `sessionStorage` belongs to one tab and lives through a reload, so a second
 * tab on another board changes nothing for this one. `localStorage` is for a new tab, and for an installed
 * app that the system has closed. It names the last board of any tab.
 */
import { isDateKey } from '../game/daily';
import { BAKED_LEVEL_COUNT } from '../game/levelLoader';
import { storageKey } from '../storage';
import type { GameMode, GameStore } from './gameStore';

const KEY = storageKey('last-board');
const VERSION = 1;

/** In the order of a read. Functions, because a browser that denies storage throws at the name itself. */
const PLACES: readonly (() => Storage)[] = [() => sessionStorage, () => localStorage];

/** The name of a board. `dailyKey` and `dailyLate` have a meaning only on a daily board. */
export type LastBoard = Pick<GameStore, 'mode' | 'level' | 'dailyKey' | 'dailyLate'>;

const MODES: readonly GameMode[] = ['campaign', 'endless', 'daily', 'guide'];

/** The board in `raw` for the run `epoch`. Null for damaged data, another version or another run. */
function parse(raw: string | null, epoch: number): LastBoard | null {
  const value = JSON.parse(raw ?? 'null') as Record<string, unknown> | null;
  if (value?.v !== VERSION || value.epoch !== epoch) return null;
  const { level, dailyKey, dailyLate } = value;
  const mode = MODES.find((known) => known === value.mode);
  if (!mode) return null;
  if (!Number.isSafeInteger(level) || Number(level) < 1 || Number(level) > BAKED_LEVEL_COUNT) return null;
  const day = typeof dailyKey === 'string' && isDateKey(dailyKey) ? dailyKey : null;
  if (mode === 'daily' && day === null) return null;
  return { mode, level: Number(level), dailyKey: day, dailyLate: dailyLate === true };
}

/** The last board of this tab, else the last one of any tab. Null when neither is known for this run. */
export function readLastBoard(epoch: number): LastBoard | null {
  for (const place of PLACES) {
    try {
      const last = parse(place().getItem(KEY), epoch);
      if (last) return last;
    } catch {
      // Storage unavailable or damaged data. The other place can still know.
    }
  }
  return null;
}

/** Record the board on the screen. A failure is silent: a reload then shows the newest attempt. */
export function writeLastBoard({ mode, level, dailyKey, dailyLate }: LastBoard, epoch: number): void {
  const day = mode === 'daily' ? { dailyKey, dailyLate } : {};
  const raw = JSON.stringify({ v: VERSION, epoch, mode, level: Math.min(level, BAKED_LEVEL_COUNT), ...day });
  for (const place of PLACES) {
    try {
      if (place().getItem(KEY) !== raw) place().setItem(KEY, raw);
    } catch {
      forget(place); // full: an older board must not stay as the last one
    }
  }
}

function forget(place: () => Storage): void {
  try {
    place().removeItem(KEY);
  } catch {
    // Storage unavailable.
  }
}
