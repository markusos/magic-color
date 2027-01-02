/** Which board a reload shows, when the player has left one board for another. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCampaign } from './campaign';
import { todayKey } from '../game/daily';
import { legalPours, solveViaHints } from '../test/core';
import { bootStore, flushLoad } from '../test/store';
import { navigate } from '../useHashRoute';

type Store = ReturnType<typeof bootStore>;

const LAST = 'magic-color:last-board';
const atLevel = (current: number) => ({ v1: { version: 1, current, hintsUsed: 1 } });

const pour = (store: Store) => {
  const { current, hidden, funnels, ice, tapBottle } = store.getState();
  const move = legalPours(current, { hidden, funnels, ice })[0]?.move;
  if (!move) throw new Error('expected a legal pour');
  tapBottle(move.from);
  tapBottle(move.to);
};
const win = (store: Store) => {
  const { current, hidden, funnels, ice, tapBottle } = store.getState();
  for (const { from, to } of solveViaHints(current, { hidden, funnels, ice }) ?? []) {
    tapBottle(from);
    tapBottle(to);
  }
  expect(store.getState().status).toBe('won');
};

/** What a second browser tab does. It shares `localStorage`, and has its own `sessionStorage`. */
async function inAnotherTab(run: () => void | Promise<void>) {
  const mine = Object.entries({ ...sessionStorage });
  sessionStorage.clear();
  await run();
  sessionStorage.clear();
  for (const [key, value] of mine) sessionStorage.setItem(key, String(value));
}

beforeEach(() => {
  localStorage.clear();
  window.location.hash = '#/play';
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  window.location.hash = '';
});

describe('a reload on the game screen', () => {
  it('shows the untouched frontier, and not the replay that the player left', () => {
    const store = bootStore(atLevel(6));
    store.getState().loadLevel(3);
    pour(store);
    const { current } = store.getState();
    store.getState().loadLevel(6);

    const reloaded = bootStore();
    expect(reloaded.getState()).toMatchObject({ mode: 'campaign', level: 6, moves: [] });
    reloaded.getState().loadLevel(3); // the replay is still there from the level list
    expect(reloaded.getState()).toMatchObject({ level: 3, current });
  });

  it('shows the untouched frontier, and not an old daily attempt', async () => {
    const store = bootStore(atLevel(6));
    store.getState().playDaily();
    await flushLoad();
    pour(store);
    const { current } = store.getState();
    store.getState().continueCampaign();

    const reloaded = bootStore();
    expect(reloaded.getState()).toMatchObject({ mode: 'campaign', level: 6, moves: [] });
    reloaded.getState().playDaily();
    expect(reloaded.getState()).toMatchObject({ mode: 'daily', current });
  });

  it('shows an untouched replay, and not the attempt at the frontier', () => {
    const store = bootStore(atLevel(6));
    pour(store);
    store.getState().loadLevel(3);
    expect(bootStore().getState()).toMatchObject({ level: 3, furthest: 6, moves: [] });
  });

  it('shows the resumed attempt, also when another one was played later', () => {
    const store = bootStore(atLevel(6));
    pour(store);
    const { current } = store.getState();
    store.getState().loadLevel(3);
    pour(store);
    store.getState().loadLevel(6);
    expect(bootStore().getState()).toMatchObject({ level: 6, current });
  });

  it('shows an untouched daily board again, and it stays on time after midnight', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-07-01T23:59:00Z') });
    const store = bootStore(atLevel(6));
    pour(store);
    store.getState().playDaily();
    await flushLoad();
    const tubes = store.getState().current.bottles.map((tube) => tube.length);
    vi.setSystemTime(new Date('2026-07-02T00:01:00Z'));

    const reloaded = bootStore();
    const daily = { mode: 'daily', dailyKey: '2026-07-01', dailyLate: false };
    expect(reloaded.getState()).toMatchObject({ ...daily, loading: true });
    await flushLoad();
    expect(reloaded.getState()).toMatchObject({ ...daily, loading: false, status: 'playing', moves: [] });
    expect(reloaded.getState().current.bottles.map((tube) => tube.length)).toEqual(tubes);
  });

  it('shows the guided board again, until the player has finished it', () => {
    const store = bootStore();
    store.getState().continueCampaign();
    expect(store.getState().mode).toBe('guide');
    const reloaded = bootStore();
    expect(reloaded.getState()).toMatchObject({ mode: 'guide', status: 'playing', furthest: 1 });
    win(reloaded);
    expect(bootStore().getState()).toMatchObject({ mode: 'campaign', level: 1 });
  });

  it('goes on at the frontier after a win, and not with an old attempt', () => {
    const store = bootStore(atLevel(3));
    store.getState().loadLevel(2);
    pour(store);
    store.getState().loadLevel(3);
    win(store);
    expect(bootStore().getState()).toMatchObject({ mode: 'campaign', level: 4, moves: [] });
  });

  it('after a random board shows the newest attempt', async () => {
    const store = bootStore(atLevel(6));
    store.getState().loadLevel(3);
    pour(store);
    store.getState().loadLevel(6);
    store.getState().loadRandom(5);
    await flushLoad();
    expect(bootStore().getState()).toMatchObject({ mode: 'campaign', level: 3, moves: { length: 1 } });
  });
});

it('a start on Home does not deal an untouched daily board', async () => {
  const store = bootStore(atLevel(6));
  store.getState().playDaily();
  await flushLoad();
  window.location.hash = '#/';
  expect(bootStore().getState()).toMatchObject({ mode: 'campaign', level: 6, loading: false });
});

describe('with two tabs', () => {
  it('each tab shows its own board after a reload', async () => {
    const store = bootStore(atLevel(6));
    await inAnotherTab(() => {
      const other = bootStore();
      other.getState().loadLevel(3);
      pour(other);
      expect(bootStore().getState()).toMatchObject({ level: 3 });
    });
    expect(store.getState().level).toBe(6);
    expect(bootStore().getState()).toMatchObject({ level: 6, moves: [] });
  });

  it('a board that was ready before the player left Home counts from the move to the game screen', async () => {
    window.location.hash = '#/';
    const store = bootStore(atLevel(6));
    store.getState().continueCampaign();
    navigate('play');
    await inAnotherTab(() => {
      const other = bootStore();
      other.getState().loadLevel(3);
      pour(other);
    });
    expect(bootStore().getState()).toMatchObject({ level: 6, moves: [] });
  });

  it('a new tab shows the board of the last pour', async () => {
    const store = bootStore(atLevel(6));
    await inAnotherTab(() => bootStore().getState().loadLevel(3));
    pour(store);
    await inAnotherTab(() => {
      expect(bootStore().getState()).toMatchObject({ level: 6, moves: { length: 1 } });
    });
  });
});

describe('a record that does not fit', () => {
  it('from before Start Over is ignored', async () => {
    const store = bootStore(atLevel(6));
    store.getState().loadLevel(3);
    await inAnotherTab(() => {
      createCampaign().reset();
      createCampaign().reach(4);
    });
    expect(bootStore().getState()).toMatchObject({ level: 4 });
  });

  it('from a tab that missed a Start Over is not written', async () => {
    const old = bootStore(atLevel(6));
    await inAnotherTab(() => createCampaign().reset());
    localStorage.removeItem(LAST);
    old.getState().loadLevel(3);
    expect(localStorage.getItem(LAST)).toBeNull();
  });

  it.each([
    ['damaged', '{'],
    ['null', 'null'],
    ['of a newer version', JSON.stringify({ v: 2, epoch: 0, mode: 'campaign', level: 2 })],
    ['with an unknown mode', JSON.stringify({ v: 1, epoch: 0, mode: 'versus', level: 2 })],
    ['above the frontier', JSON.stringify({ v: 1, epoch: 0, mode: 'campaign', level: 9 })],
    ['with a level that is no number', JSON.stringify({ v: 1, epoch: 0, mode: 'campaign', level: '2' })],
    ['of a future day', JSON.stringify({ v: 1, epoch: 0, mode: 'daily', level: 2, dailyKey: '2999-01-01' })],
    ['of no day', JSON.stringify({ v: 1, epoch: 0, mode: 'daily', level: 2 })],
  ])('%s shows the newest attempt', (_name, record) => {
    const store = bootStore(atLevel(6));
    store.getState().loadLevel(3);
    pour(store);
    sessionStorage.clear();
    expect(bootStore({ 'last-board': record }).getState()).toMatchObject({ level: 3, moves: { length: 1 } });
  });

  it('because the storage is full does not leave an older board as the last one', () => {
    const store = bootStore(atLevel(6));
    store.getState().loadLevel(3);
    vi.spyOn(Object.getPrototypeOf(localStorage) as Storage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    store.getState().loadLevel(6);
    expect(bootStore().getState()).toMatchObject({ level: 6, moves: [] });
  });
});

it('a daily board that cannot be dealt again gives way to the campaign', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const levels = await import('../game/levelLoader');
  const key = todayKey();
  const record = JSON.stringify({ v: 1, epoch: 0, mode: 'daily', level: 4, dailyKey: key, dailyLate: false });
  vi.spyOn(levels, 'generateDailyLevel').mockImplementation(() => {
    throw new Error('no board');
  });
  const store = bootStore({ ...atLevel(6), 'last-board': record });
  await flushLoad();
  expect(store.getState()).toMatchObject({ mode: 'campaign', level: 4, loading: false, loadFailed: true });
});
