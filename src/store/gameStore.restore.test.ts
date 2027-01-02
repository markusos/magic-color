/** Restoring a backup, on a store that starts from stored data as the app does. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCampaign } from './campaign';
import { decodeBackup, encodeBackup, type Backup } from './backup';
import type { Progress } from './progress';
import { getLevel } from '../game/levelLoader';
import { todayKey } from '../game/daily';
import { solveViaHints } from '../test/core';
import { bootStore } from '../test/store';

const progress = (over: Partial<Progress> = {}): Progress => ({
  version: 1,
  current: 1,
  best: {},
  stars: {},
  randomHardBestStreak: 0,
  hintsUsed: 0,
  daily: {},
  epoch: 0,
  ...over,
});

/** What the app gets when the player inserts the code of `saved`. */
const backupOf = (saved: Progress): Backup => {
  const decoded = decodeBackup(encodeBackup(saved));
  if (decoded.kind !== 'ok') throw new Error(`expected a usable code, got ${decoded.kind}`);
  return decoded.backup;
};

/** Play `level` to a win with taps. */
function win(store: ReturnType<typeof bootStore>, level: number) {
  const { state, ...overlays } = getLevel(level);
  const line = solveViaHints(state, overlays);
  if (!line) throw new Error(`expected level ${level} to be solvable`);
  store.getState().loadLevel(level);
  for (const { from, to } of line) {
    store.getState().tapBottle(from);
    store.getState().tapBottle(to);
  }
  expect(store.getState().status).toBe('won');
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('a win after a restore', () => {
  it('is still there after a reload, when the code comes from a later run', () => {
    const later = { ...progress({ current: 9, best: { 8: 20 }, stars: { 8: 2 } }), epoch: 5000 };
    const store = bootStore({ v1: progress({ current: 2, epoch: 10 }) });
    // Keep the epoch in the object, as a code that somebody edited could do.
    expect(store.getState().restoreProgress({ ...backupOf(later), ...later })).toBe('saved');
    win(store, 2);

    const reloaded = bootStore();
    expect(reloaded.getState().levelStars).toMatchObject({ 2: store.getState().bestStars, 8: 2 });
    expect(reloaded.getState().furthest).toBe(9);
  });

  it('is still there after a Start Over and a restore of the old run', () => {
    const store = bootStore({ v1: progress({ current: 40, best: { 39: 20 }, stars: { 39: 3 } }) });
    const backup = backupOf(progress({ current: 40, best: { 39: 20 }, stars: { 39: 3 } }));
    store.getState().startOver();
    expect(store.getState().furthest).toBe(1);

    expect(store.getState().restoreProgress(backup)).toBe('saved');
    win(store, 2);
    const reloaded = bootStore().getState();
    expect(reloaded.furthest).toBe(40);
    expect(reloaded.levelStars).toMatchObject({ 2: store.getState().bestStars, 39: 3 });
  });
});

describe('a restore', () => {
  const local = progress({
    current: 12,
    best: { 3: 10, 4: 30 },
    stars: { 3: 3, 4: 1 },
    randomHardBestStreak: 5,
    hintsUsed: 7,
    daily: {
      '2026-07-01': { stars: 3, moves: 12, late: false },
      '2026-07-02': { stars: 1, moves: 40, late: false },
    },
    epoch: 10,
  });
  const other = progress({
    current: 6,
    best: { 3: 15, 4: 20, 5: 9 },
    stars: { 3: 1, 4: 2, 5: 3 },
    randomHardBestStreak: 2,
    hintsUsed: 3,
    daily: {
      '2026-07-01': { stars: 2, moves: 9, late: true },
      '2026-07-02': { stars: 2, moves: 30, late: true },
      '2026-07-03': { stars: 1, moves: 50, late: true },
    },
  });
  const both = {
    ...local,
    best: { 3: 10, 4: 20, 5: 9 },
    stars: { 3: 3, 4: 2, 5: 3 },
    daily: {
      '2026-07-01': { stars: 3, moves: 12, late: false },
      '2026-07-02': { stars: 2, moves: 30, late: false },
      '2026-07-03': { stars: 1, moves: 50, late: true },
    },
  };
  const stored = () => JSON.parse(localStorage.getItem('magic-color:v1') ?? 'null') as unknown;

  it('never lowers or removes a record, and a second one changes nothing', () => {
    const store = bootStore({ v1: local });
    store.getState().restoreProgress(backupOf(other));
    expect(stored()).toEqual(both);
    store.getState().restoreProgress(backupOf(other));
    expect(stored()).toEqual(both);
    expect(bootStore().getState()).toMatchObject({ furthest: 12, levelStars: both.stars });
  });

  it('shows the restored records at once, and leaves the board in play alone', () => {
    const store = bootStore();
    const { current } = store.getState();
    const daily = { [todayKey()]: { stars: 2 as const, moves: 14, late: false } };
    store
      .getState()
      .restoreProgress(backupOf(progress({ current: 84, best: { 1: 20 }, stars: { 1: 2 }, daily })));
    expect(store.getState()).toMatchObject({
      furthest: 84,
      level: 1,
      best: 20,
      bestStars: 2,
      levelStars: { 1: 2 },
      dailyResult: { stars: 2, moves: 14, late: false },
      dailyStreak: 1,
    });
    expect(store.getState().current).toBe(current);
  });

  it('is dropped once after a Start Over in another tab, and then works', async () => {
    const store = bootStore({ v1: local });
    createCampaign().reset();
    expect(store.getState().restoreProgress(backupOf(other))).toBe('dropped');
    await Promise.resolve();
    expect(store.getState().furthest).toBe(1);
    expect(store.getState().restoreProgress(backupOf(other))).toBe('saved');
    expect(bootStore().getState().furthest).toBe(6);
  });

  it('keeps the records for this visit when the browser refuses the write', () => {
    const store = bootStore();
    vi.spyOn(Object.getPrototypeOf(localStorage) as Storage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(store.getState().restoreProgress(backupOf(other))).toBe('memory');
    expect(store.getState().furthest).toBe(6);
  });
});
