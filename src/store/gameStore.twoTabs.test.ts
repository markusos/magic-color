/** Two tabs on the same board. Each store is one tab, and both share the storage. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCampaign } from './campaign';
import { loadProgress } from './progress';
import type { SavedAttempt } from './savedAttempt';
import { todayKey } from '../game/daily';
import { legalPours, solveViaHints } from '../test/core';
import { bootStore, flushLoad } from '../test/store';

type Store = ReturnType<typeof bootStore>;
type SlotName = 'campaign' | 'replay' | 'daily' | 'archive';

const KEY = (slot: SlotName) => `magic-color:attempt:${slot}`;
const pours = (slot: SlotName) =>
  (JSON.parse(localStorage.getItem(KEY(slot)) ?? 'null') as SavedAttempt | null)?.pours.length ?? null;
const atLevel = (current: number) => ({ v1: { version: 1, current, hintsUsed: 1 } });

const line = (store: Store) => {
  const { current, hidden, funnels, ice } = store.getState();
  return solveViaHints(current, { hidden, funnels, ice }) ?? [];
};
/** Play the first `count` pours of a win, or all of them. */
const play = (store: Store, count = Infinity) => {
  for (const { from, to } of line(store).slice(0, count)) {
    store.getState().tapBottle(from);
    store.getState().tapBottle(to);
  }
};
/** One try of a pour, as the player sees it: two taps. */
const tryPour = (store: Store) => {
  const { current, hidden, funnels, ice, tapBottle } = store.getState();
  const move = legalPours(current, { hidden, funnels, ice })[0]?.move;
  if (!move) throw new Error('expected a legal pour');
  tapBottle(move.from);
  tapBottle(move.to);
};

/** Browsers fire `storage` in the tabs that did not write. */
const announce = (slot: SlotName) => window.dispatchEvent(new StorageEvent('storage', { key: KEY(slot) }));
const comeBack = () => document.dispatchEvent(new Event('visibilitychange'));

/** An older tab with 2 pours on a board, and a newer tab that has resumed it and played on to 8. */
function twoTabs() {
  const older = bootStore(atLevel(10));
  play(older, 2);
  const newer = bootStore();
  play(newer, 6);
  expect([older.getState().moves.length, pours('campaign')]).toEqual([2, 8]);
  return { older, newer };
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('an older tab', () => {
  it.each<[string, (store: Store) => void]>([
    ['a pour', tryPour],
    ['Undo', (s) => s.getState().undo()],
    ['a hint', (s) => s.getState().requestHint()],
    ['Restart', (s) => s.getState().restart()],
    ['auto-solve', (s) => s.getState().autoSolve()],
    ['Continue on Home', (s) => s.getState().continueCampaign()],
  ])('shows the newer attempt on %s, and keeps its slot', (_name, act) => {
    const { older, newer } = twoTabs();
    const saved = localStorage.getItem(KEY('campaign'));
    act(older);
    older.getState().cancelAutoSolve();
    const { current, moves, undos, hintUsed } = newer.getState();
    expect(older.getState()).toMatchObject({ level: 10, current, moves, undos, hintUsed });
    expect(localStorage.getItem(KEY('campaign'))).toBe(saved);
  });

  it('can go on after that, also with a Restart', () => {
    const { older } = twoTabs();
    older.getState().restart();
    older.getState().undo();
    expect(pours('campaign')).toBe(7);
    older.getState().restart();
    expect(older.getState()).toMatchObject({ level: 10, moves: [], undos: 0 });
    expect(pours('campaign')).toBeNull();
  });

  it.each([
    ['at once beside the other one', () => announce('campaign')],
    ['on the return to it', comeBack],
  ])('shows the newer attempt before a tap, %s', (_name, happen) => {
    const { older, newer } = twoTabs();
    happen();
    expect(older.getState().current).toEqual(newer.getState().current);
  });

  it('with an untouched board takes over the attempt', () => {
    const older = bootStore(atLevel(10));
    play(bootStore(), 3);
    tryPour(older);
    expect(older.getState().moves).toHaveLength(3);
    expect(pours('campaign')).toBe(3);
  });

  it('finds the attempt when the frontier has moved on', () => {
    const older = bootStore(atLevel(10));
    play(older, 2);
    createCampaign().reach(12);
    play(bootStore(), 4);
    expect([pours('campaign'), pours('replay')]).toEqual([null, 6]);
    tryPour(older);
    expect(older.getState().moves).toHaveLength(6);
    expect([pours('campaign'), pours('replay')]).toEqual([null, 6]);
  });

  it.each([
    ['the same time', 0],
    ['a clock that went back', -3_600_000],
  ])('sees the newer attempt with %s', (_name, shift) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-07-01T12:00:00Z') });
    const older = bootStore(atLevel(10));
    play(older, 2);
    vi.setSystemTime(Date.now() + shift);
    play(bootStore(), 6);
    tryPour(older);
    expect([older.getState().moves.length, pours('campaign')]).toEqual([8, 8]);
  });

  it.each<['daily' | 'archive', string]>([
    ['daily', '2026-07-04'],
    ['archive', '2026-07-01'],
  ])('does the same on a board of the %s slot', async (slot, day) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-07-04T12:00:00Z') });
    const older = bootStore(atLevel(10));
    older.getState().playDaily(day);
    await flushLoad();
    tryPour(older);
    const newer = bootStore();
    tryPour(newer);
    tryPour(newer);
    expect(pours(slot)).toBe(3);
    older.getState().restart();
    expect(older.getState()).toMatchObject({ dailyKey: day, current: newer.getState().current });
    expect(pours(slot)).toBe(3);
  });
});

describe('work in progress in the older tab', () => {
  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });

  it('ends an auto-solve run, and no pour of it reaches the newer board', () => {
    const older = bootStore(atLevel(10));
    play(older, 2);
    older.getState().autoSolve();
    expect(older.getState().autoSolving).toBe(true);
    const newer = bootStore();
    play(newer, 6);
    announce('campaign');
    vi.advanceTimersByTime(5_000);
    expect(older.getState()).toMatchObject({ autoSolving: false, current: newer.getState().current });
  });

  it('a change without a tap does not replace the newer attempt', async () => {
    const { older, newer } = twoTabs();
    older.setState({ hintUsed: true }); // the late answer of a hint
    expect(pours('campaign')).toBe(8);
    await Promise.resolve();
    expect(older.getState()).toMatchObject({ current: newer.getState().current, hintUsed: false });
  });

  it('a selection on the older board does not stay', () => {
    const { older } = twoTabs();
    older.setState({ selected: 0 });
    announce('campaign');
    expect(older.getState().selected).toBeNull();
  });

  it('a won board stays on the screen, and its win does not delete the newer attempt', () => {
    const older = bootStore(atLevel(2));
    play(older, 1);
    older.getState().autoSolve();
    play(bootStore(), 2); // the event of this write has not come yet
    vi.advanceTimersByTime(60_000);
    expect(older.getState().status).toBe('won');
    expect(pours('campaign')).toBe(3);
    announce('campaign');
    comeBack();
    expect(older.getState().status).toBe('won');
    expect(loadProgress().current).toBe(3);
  });
});

it('two visible tabs do not answer each other', () => {
  const { older, newer } = twoTabs();
  const write = vi.spyOn(Object.getPrototypeOf(localStorage) as Storage, 'setItem');
  const nonce = () => older.getState().boardNonce + newer.getState().boardNonce;
  const before = nonce();
  for (let i = 0; i < 5; i++) announce('campaign');
  expect(nonce()).toBe(before + 1); // the older tab, once
  expect(write.mock.calls.filter(([key]) => key.includes('attempt'))).toEqual([]);
});

it('a Restart in the other tab does not end the attempt here', () => {
  const { older, newer } = twoTabs();
  announce('campaign');
  newer.getState().restart();
  announce('campaign');
  expect(older.getState().moves).toHaveLength(8);
});

it('a tab on another board does not change', async () => {
  const { older } = twoTabs();
  older.getState().playDaily();
  announce('campaign'); // while the daily board is not there yet
  await flushLoad();
  announce('campaign');
  expect(older.getState()).toMatchObject({ mode: 'daily', dailyKey: todayKey(), moves: [] });
});

it('a full storage keeps the pours of this tab on the screen', () => {
  const store = bootStore(atLevel(10));
  play(store, 2);
  vi.spyOn(Object.getPrototypeOf(localStorage) as Storage, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  play(store, 2);
  comeBack();
  expect(store.getState().moves).toHaveLength(4);
});

it('an attempt that cannot go on does not block this tab', () => {
  const store = bootStore(atLevel(10));
  play(store, 1);
  const saved = JSON.parse(localStorage.getItem(KEY('campaign')) ?? '{}') as SavedAttempt;
  localStorage.setItem(KEY('campaign'), JSON.stringify({ ...saved, pours: [[0, 0]] }));
  tryPour(store);
  expect([store.getState().moves.length, pours('campaign')]).toEqual([2, 2]);
});
