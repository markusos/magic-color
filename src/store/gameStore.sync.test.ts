/** What the store shows when progress changes: a win in this tab, and a write from another tab. */
import { beforeEach, describe, expect, it } from 'vitest';
import { useGameStore } from './gameStore';
import { useOnboarding } from './onboarding';
import { useSettings } from './settings';
import { createCampaign } from './campaign';
import { getLevel, hasBakedLevel } from '../game/levelLoader';
import { solveViaHints } from '../test/core';
import { flushLoad, resetStore } from '../test/store';
import { todayKey } from '../game/daily';

const store = () => useGameStore.getState();
const KEY = 'magic-color:v1';

const line = solveViaHints(getLevel(1).state);
if (!line) throw new Error('expected level 1 to be solvable');
const winLevelOne = () => {
  for (const { from, to } of line) {
    store().tapBottle(from);
    store().tapBottle(to);
  }
  expect(store().status).toBe('won');
};

/** Tell this tab that another tab wrote. Browsers fire `storage` only in the OTHER tabs. */
const announce = () => window.dispatchEvent(new StorageEvent('storage', { key: KEY }));

beforeEach(resetStore);

describe('a campaign win', () => {
  it('unlocks the next level before the player leaves the win panel', () => {
    winLevelOne();
    expect(store().level).toBe(1); // still on the solved board
    expect(store().furthest).toBe(2); // Home offers "Continue · Level 2"
    expect(createCampaign().furthest).toBe(2); // and a closed app keeps it
  });

  it('keeps offering the new frontier after a daily', async () => {
    winLevelOne();
    store().playDaily();
    await flushLoad();
    expect(store().furthest).toBe(2);
    expect(hasBakedLevel(store().furthest)).toBe(true);
  });
});

describe('progress from another tab', () => {
  it('appears in this tab without a reload, and leaves the board alone', () => {
    const inPlay = store().current;
    const other = createCampaign();
    other.complete(1, 30, 2);
    other.complete(2, 12, 3);
    other.recordDaily(todayKey(), { stars: 3, moves: 10, late: false });
    other.recordRandomHard(4);
    announce();

    expect(store().furthest).toBe(3);
    expect(store().levelStars).toEqual({ 1: 2, 2: 3 });
    expect(store().best).toBe(30);
    expect(store().dailyResult).toEqual({ stars: 3, moves: 10, late: false });
    expect(store().dailyStreak).toBe(1);
    expect(store().endlessBestStreak).toBe(4);
    expect(store().current).toBe(inPlay);
  });

  it('a write for another key changes nothing', () => {
    createCampaign().complete(1, 30, 2);
    window.dispatchEvent(new StorageEvent('storage', { key: 'some-other-key' }));
    expect(store().furthest).toBe(1);
  });

  it('a Start Over there starts this tab over too', () => {
    winLevelOne();
    store().nextLevel();
    useSettings.setState({ patterns: true });
    useOnboarding.getState().markSeen(['hidden']);
    expect(store().level).toBe(2);

    createCampaign().reset();
    announce();
    expect(store().level).toBe(1);
    expect(store().furthest).toBe(1);
    expect(store().levelStars).toEqual({});
    expect(useSettings.getState().patterns).toBe(false);
    expect(useOnboarding.getState().seenMechanics).toEqual([]);
  });

  it('starts over even when no event comes and a write here finds the wiped storage', async () => {
    winLevelOne();
    store().nextLevel();
    createCampaign().reset();
    store().requestHint(); // a write, which reads storage first
    await Promise.resolve();
    expect(store().level).toBe(1);
    expect(store().campaignStats().hintsUsed).toBe(0);
  });

  it('does not write in answer to an event, so two tabs cannot trigger each other', () => {
    createCampaign().complete(1, 30, 2);
    const before = localStorage.getItem(KEY);
    announce();
    expect(localStorage.getItem(KEY)).toBe(before);
  });
});

it('Start Over begins a run that is newer than the stored one, even when its epoch is ahead', () => {
  const ahead = Date.now() + 86_400_000; // the other tab wrote it before the clock was set back
  localStorage.setItem(
    KEY,
    JSON.stringify({ version: 1, current: 40, best: { 39: 9 }, stars: { 39: 3 }, epoch: ahead }),
  );
  const other = createCampaign();
  store().startOver(); // no event has told this tab about that run
  other.recordHint();
  expect(createCampaign().furthest).toBe(1);
});

it('Start Over removes the copy of an unreadable save', () => {
  localStorage.setItem(KEY, 'not json');
  createCampaign().reach(1);
  expect(Object.values({ ...localStorage })).toContain('not json');
  store().startOver();
  expect(Object.keys(localStorage).sort()).toEqual(['magic-color:last-board', KEY]);
});
