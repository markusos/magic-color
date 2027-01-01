/** When the guided board shows, what it keeps, and where it leads. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCampaign } from './campaign';
import { decodeBackup, encodeBackup } from './backup';
import { loadProgress } from './progress';
import { useGameStore } from './gameStore';
import { guideStep } from './guide';
import { useOnboarding } from './onboarding';
import { getLevel } from '../game/levelLoader';
import { todayKey } from '../game/daily';
import { board } from '../test/board';
import { bootStore, flushLoad, playBoard, resetStore } from '../test/store';

const ask = vi.hoisted(() => vi.fn());
vi.mock('../persistStorage', () => ({ askToKeepStorage: ask }));

const PROGRESS = 'magic-color:v1';
const store = () => useGameStore.getState();
const guideDone = () => useOnboarding.getState().guideDone;
const tap = (...tubes: number[]) => tubes.forEach((tube) => store().tapBottle(tube));

/** Win the guided board by tapping what it marks. */
function followMarks() {
  while (store().status === 'playing') {
    const { current, hidden, funnels, ice, selected, moves } = store();
    const { marks } = guideStep({ current, hidden, funnels, ice, selected, poured: moves.length > 0 });
    const next = selected === null ? marks?.from : marks?.to;
    if (next == null) throw new Error('expected a marked tube');
    tap(next);
  }
  expect(store().status).toBe('won');
}

beforeEach(() => {
  resetStore();
  ask.mockClear();
});

describe('a new player', () => {
  it('gets the guided board from Play, and then level 1', () => {
    store().continueCampaign();
    expect(store().mode).toBe('guide');
    followMarks();
    expect(store().moves).toHaveLength(3);
    store().nextLevel();
    expect(store()).toMatchObject({ mode: 'campaign', level: 1, status: 'playing', moves: [] });
    expect(store().current.bottles).toHaveLength(getLevel(1).state.bottles.length);
  });

  it('starts on level 1 without a tap on Play', () => {
    const { mode, level, current } = bootStore().getState();
    expect({ mode, level }).toEqual({ mode: 'campaign', level: 1 });
    expect(current.bottles).toHaveLength(getLevel(1).state.bottles.length);
  });

  it('does not see the guide again after the win', () => {
    store().continueCampaign();
    followMarks();
    store().continueCampaign(); // Play, after leaving the win panel
    expect(store()).toMatchObject({ mode: 'campaign', level: 1, status: 'playing' });
  });

  it('goes to level 1 with Skip, and does not see the guide again', () => {
    store().continueCampaign();
    tap(0, 2);
    store().skipGuide();
    expect(store()).toMatchObject({ mode: 'campaign', level: 1, moves: [] });
    store().continueCampaign();
    expect(store().mode).toBe('campaign');
  });

  it('keeps the pours of the guide after a look at Home', () => {
    store().continueCampaign();
    tap(0, 2);
    store().continueCampaign();
    expect(store()).toMatchObject({ mode: 'guide' });
    expect(store().moves).toHaveLength(1);
  });

  // A player who opened `#/play` directly has pours on level 1, and Play must not remove them.
  it('keeps a level 1 that is in play', () => {
    playBoard(board([['r', 'g'], ['g'], ['r']]));
    tap(0, 1);
    const { current } = store();
    expect(store().moves.length).toBeGreaterThan(0);
    store().continueCampaign();
    expect(store()).toMatchObject({ mode: 'campaign', current });
  });

  it('keeps a level 1 whose pours are all undone', () => {
    playBoard(board([['r', 'g'], ['g'], ['r']]));
    tap(0, 1);
    store().undo();
    const { current } = store();
    expect(store()).toMatchObject({ moves: [], undos: 1 });
    store().continueCampaign();
    expect(store()).toMatchObject({ mode: 'campaign', undos: 1 });
    expect(store().current).toBe(current);
  });

  it('sees the guide again after Start Over', () => {
    store().continueCampaign();
    followMarks();
    store().nextLevel();
    createCampaign().complete(8, 20, 2);
    store().startOver();
    // Settings goes straight to the game screen, with no tap on Play.
    expect(store()).toMatchObject({ mode: 'guide', status: 'playing', moves: [] });
    expect(store()).toMatchObject({ level: 1, furthest: 1, levelStars: {}, best: null, bestStars: null });
    expect(guideDone()).toBe(false);
    followMarks();
    store().nextLevel();
    expect(store()).toMatchObject({ mode: 'campaign', level: 1 });
  });

  it('sees a fresh guide after Start Over in the middle of it', () => {
    store().continueCampaign();
    tap(0, 2);
    store().startOver();
    expect(store()).toMatchObject({ mode: 'guide', moves: [] });
  });

  it('sees the guide at once in another open tab that receives the Start Over', () => {
    createCampaign().complete(8, 20, 2);
    const here = bootStore();
    const other = bootStore();
    other.getState().loadLevel(9);
    here.getState().startOver();
    window.dispatchEvent(new StorageEvent('storage', { key: PROGRESS }));
    expect(other.getState()).toMatchObject({
      mode: 'guide',
      level: 1,
      furthest: 1,
      levelStars: {},
      moves: [],
    });
  });
});

describe('the guide keeps nothing', () => {
  it('leaves the stored progress and the records alone', () => {
    const before = localStorage.getItem(PROGRESS);
    const stats = store().campaignStats();
    store().continueCampaign();
    store().requestHint(); // the button is disabled, and no other path may count a hint either
    expect(store()).toMatchObject({ hint: null, hintUsed: false });
    tap(0, 2);
    store().undo();
    store().restart();
    followMarks();
    expect(localStorage.getItem(PROGRESS)).toBe(before);
    expect(store().campaignStats()).toEqual(stats);
    expect(store()).toMatchObject({
      furthest: 1,
      levelStars: {},
      best: null,
      bestStars: null,
      newBest: false,
      endlessStreak: 0,
      endlessBestStreak: 0,
      dailyResult: null,
      dailyStreak: 0,
    });
    expect(guideDone()).toBe(true);
  });

  // Firefox asks with a popup. Nothing is worth keeping yet.
  it('does not ask the browser to keep the storage', () => {
    store().continueCampaign();
    followMarks();
    expect(ask).not.toHaveBeenCalled();
  });
});

it('never ends at a dead end, also after each board was seen and undone', () => {
  store().continueCampaign();
  const explore = (depth: number) => {
    for (let from = 0; from < 3; from++) {
      for (let to = 0; to < 3; to++) {
        if (from === to) continue;
        const pours = store().moves.length;
        tap(from, to);
        expect(['playing', 'won']).toContain(store().status);
        if (store().moves.length > pours) {
          // A won board stays unseen, because the win panel ends the attempt.
          if (store().status === 'playing' && depth > 0) explore(depth - 1);
          store().undo();
        } else if (store().selected !== null) {
          tap(store().selected ?? 0);
        }
      }
    }
  };
  explore(3);
  expect(store().status).toBe('playing');
});

describe('a player with progress never sees the guide', () => {
  /** Another tab writes, and this tab hears of it. */
  const elsewhere = (change: (campaign: ReturnType<typeof createCampaign>) => void) => {
    change(createCampaign());
    window.dispatchEvent(new StorageEvent('storage', { key: PROGRESS }));
  };

  it.each<[string, Parameters<typeof elsewhere>[0]]>([
    ['a won level', (c) => c.complete(1, 20, 2)],
    ['a reached level', (c) => c.reach(2)],
    ['only a daily result', (c) => c.recordDaily('2026-12-30', { stars: 1, moves: 40, late: false })],
    ['only a random streak', (c) => c.recordRandomHard(1)],
    ['only a hint', (c) => c.recordHint()],
  ])('with %s', (_label, change) => {
    change(createCampaign());
    const booted = bootStore();
    booted.getState().continueCampaign();
    expect(booted.getState().mode).toBe('campaign');
    expect(booted.getState().level).toBe(booted.getState().furthest);
  });

  it('with only a daily result, after the daily board', async () => {
    store().playDaily();
    await flushLoad();
    createCampaign().recordDaily(todayKey(), { stars: 2, moves: 30, late: false });
    window.dispatchEvent(new StorageEvent('storage', { key: PROGRESS }));
    store().continueCampaign();
    expect(store()).toMatchObject({ mode: 'campaign', level: 1 });
  });

  const backup = () => {
    const decoded = decodeBackup(
      encodeBackup({ ...loadProgress(), current: 9, best: { 8: 20 }, stars: { 8: 2 } }),
    );
    if (decoded.kind !== 'ok') throw new Error('expected a usable code');
    return decoded.backup;
  };

  it('with a restored backup', () => {
    store().restoreProgress(backup());
    store().continueCampaign();
    expect(store()).toMatchObject({ mode: 'campaign', level: 9 });
  });

  // The Back button of the browser returns to `#/play` without a tap on Continue.
  it('also when the progress arrives while the guide is open', () => {
    store().continueCampaign();
    store().restoreProgress(backup());
    expect(store()).toMatchObject({ mode: 'campaign', level: 9, furthest: 9 });

    resetStore();
    store().continueCampaign();
    elsewhere((c) => c.complete(1, 20, 2));
    expect(store()).toMatchObject({ mode: 'campaign', level: 2 });
  });
});
