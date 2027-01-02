/** An unfinished board after a reload, on a store that starts from stored data as the app does. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rewindTo } from './attempt';
import { createCampaign } from './campaign';
import type { GameStore } from './gameStore';
import { loadProgress } from './progress';
import { layoutOf, MAX_POURS, type SavedAttempt } from './savedAttempt';
import { useSettings } from './settings';
import { todayKey } from '../game/daily';
import { getLevel } from '../game/levelLoader';
import { GENERATOR_VERSION } from '../game/levels.meta';
import { emptyOverlays, mechanicsOnBoard } from '../game/mechanics';
import { PALETTE } from '../game/palette';
import { mulberry32 } from '../game/rng';
import type { GameState, Mechanic } from '../game/types';
import { board } from '../test/board';
import { legalPours, solveViaHints } from '../test/core';
import { DEAD_END, DEAD_END_AT_ONCE } from '../test/deadEnd';
import { bootStore, flushLoad } from '../test/store';

type Store = ReturnType<typeof bootStore>;
type SlotName = 'campaign' | 'replay' | 'daily' | 'archive';

const KEY = (slot: SlotName) => `magic-color:attempt:${slot}`;
const rawSlot = (slot: SlotName) => localStorage.getItem(KEY(slot));
const savedSlot = (slot: SlotName) => JSON.parse(rawSlot(slot) ?? 'null') as SavedAttempt | null;
/** Start as if no board was on the screen yet, for example after an update from an older version. */
const forgetLastBoard = () => {
  sessionStorage.clear();
  localStorage.removeItem('magic-color:last-board');
};
const atLevel = (current: number) => ({ v1: { version: 1, current, best: {}, stars: {} } });

const overlaysOf = ({ hidden, funnels, ice }: GameStore) => ({ hidden, funnels, ice });
const pour = (store: Store, from: number, to: number) => {
  store.getState().tapBottle(from);
  store.getState().tapBottle(to);
};

/** Play `count` legal pours. */
function pourAny(store: Store, count: number) {
  for (let i = 0; i < count; i++) {
    const s = store.getState();
    const move = legalPours(s.current, overlaysOf(s))[0]?.move;
    if (!move) throw new Error('expected a legal pour');
    pour(store, move.from, move.to);
    expect(store.getState().moves).toHaveLength(s.moves.length + 1);
  }
}

const restOfWin = (store: Store) => {
  const s = store.getState();
  const line = solveViaHints(s.current, overlaysOf(s));
  if (!line) throw new Error('expected a board that can be won');
  return line;
};

const win = (store: Store) => {
  for (const { from, to } of restOfWin(store)) pour(store, from, to);
  expect(store.getState().status).toBe('won');
};

/** What the player sees and keeps of an attempt. */
const attempt = (store: Store) => {
  const s = store.getState();
  // A hint uses `opening` only while its board is this same object.
  expect(s.opening === null || s.opening.board === (s.history[0] ?? s.current)).toBe(true);
  const { mode, level, dailyKey, dailyLate, current, history, moves, undos } = s;
  const { hidden, hiddenHistory, funnels, ice } = s;
  const { hintUsed, opening, optimal, twoStarMax, phase, mechanics, best, bestStars, furthest, status } = s;
  return {
    ...{ mode, level, dailyKey, dailyLate, current, history, moves, undos },
    ...{ hidden, hiddenHistory, funnels, ice },
    ...{ hintUsed, opening, optimal, twoStarMax, phase, mechanics, best, bestStars, furthest, status },
    loading: s.loading,
  };
};

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  useSettings.setState({ freePour: false });
});

/** A small board with no mechanics, dealt at random. Most of them lead into a dead end. */
function smallBoard(random: () => number): GameState {
  const cells = PALETTE.slice(0, 3).flatMap((color) => [color, color, color]);
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const [a, b] = [cells[i], cells[j]];
    if (a && b) [cells[i], cells[j]] = [b, a];
  }
  return { bottles: [cells.slice(0, 3), cells.slice(3, 6), cells.slice(6), []], capacity: 3 };
}

/** A daily attempt on a board of the test, after a hint. */
const dailyAttempt = (state: GameState, over: Partial<SavedAttempt> = {}): SavedAttempt => ({
  v: 1,
  epoch: 0,
  savedAt: 1,
  mode: 'daily',
  level: 1,
  dailyKey: todayKey(),
  board: state,
  overlays: emptyOverlays(state),
  openingMove: null,
  pours: [],
  undos: 0,
  hintUsed: true,
  optimal: 6,
  twoStarMax: 9,
  phase: 'hard',
  mechanics: [],
  generatorVersion: GENERATOR_VERSION,
  ...over,
});

describe('random play with reloads', () => {
  /** Play `steps` random actions, and reload after each few of them. */
  function playAtRandom(start: Store, random: () => number, steps: number) {
    let store = start;
    for (let step = 0; step < steps; step++) {
      const s = store.getState();
      const pours = legalPours(s.current, overlaysOf(s));
      const choice = pours[Math.floor(random() * pours.length)];
      const dice = random();
      if (dice < 0.05) {
        s.restart();
        pourAny(store, 1); // an untouched deal is not saved
      } else if (dice < 0.2 || !choice) {
        s.undo();
      } else if (dice < 0.25) {
        s.requestHint();
      } else if (dice < 0.3 && s.moves.length > 2) {
        // What "Go Back" at a dead end leaves: a shorter history, more undos and the limit of 1 star.
        const index = 1 + Math.floor(random() * (s.moves.length - 1));
        store.setState({ ...rewindTo(s, index), hintUsed: true, status: 'playing' });
      } else {
        pour(store, choice.move.from, choice.move.to);
      }
      if (store.getState().status === 'won') return store;
      if (random() < 0.3) {
        store.getState().tapBottle(0); // a selection is not restored, and must not disturb the rest
        const before = attempt(store);
        const progress = loadProgress();
        store = bootStore();
        const after = attempt(store);
        // The undone pours are not saved, so the loop check can need some pours to see the loop again.
        if (before.status === 'stuck' && before.undos > 0) before.status = after.status;
        expect(after).toEqual(before);
        expect(loadProgress()).toEqual(progress);
      }
    }
    return store;
  }

  it('keeps the attempt on levels with each mechanic', { timeout: 60_000 }, () => {
    const seen = new Set<Mechanic>();
    for (const level of [3, 12, 75, 110, 135, 170, 195, 230]) {
      const random = mulberry32(level);
      vi.spyOn(Math, 'random').mockImplementation(mulberry32(level + 1));
      localStorage.clear();
      sessionStorage.clear();
      const store = bootStore(atLevel(level));
      mechanicsOnBoard(overlaysOf(store.getState())).forEach((m) => seen.add(m));
      pourAny(store, 1);
      playAtRandom(store, random, 60);
    }
    expect([...seen].sort()).toEqual(['funnel', 'hidden', 'ice']);
  });

  it('keeps the attempt on the daily board', { timeout: 60_000 }, async () => {
    const store = bootStore();
    store.getState().playDaily();
    await flushLoad();
    expect(mechanicsOnBoard(overlaysOf(store.getState()))).not.toEqual([]);
    pourAny(store, 1);
    playAtRandom(store, mulberry32(7), 80);
  });

  it('keeps each status on the way into a dead end', { timeout: 60_000 }, () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 60; seed++) {
      const random = mulberry32(seed);
      const state = smallBoard(random);
      let store = bootStore({ 'attempt:daily': dailyAttempt(state) });
      for (let i = 0; i < 40; i++) {
        const before = attempt(store);
        if (before.status === 'won') break;
        store = bootStore();
        expect(attempt(store)).toEqual(before);
        seen.add(before.status);
        if (before.status === 'deadlocked') break;
        const pours = legalPours(before.current);
        const { move } = pours[Math.floor(random() * pours.length)] ?? {};
        if (before.status === 'stuck' || !move) break;
        pour(store, move.from, move.to);
      }
      localStorage.clear();
      sessionStorage.clear();
    }
    expect([...seen].sort()).toEqual(['deadlocked', 'playing', 'stuck']);
  });
});

describe('the price of an attempt after a reload', () => {
  it('a hint still costs the stars', () => {
    const first = bootStore(atLevel(2));
    first.getState().requestHint();
    expect(first.getState().hintUsed).toBe(true);
    const store = bootStore();
    expect(store.getState()).toMatchObject({ hintUsed: true, hint: null, moves: [] });
    win(store);
    expect(store.getState().bestStars).toBe(1);
  });

  it('an undo still counts', () => {
    const first = bootStore(atLevel(2));
    pourAny(first, 1);
    first.getState().undo();
    const store = bootStore();
    expect(store.getState()).toMatchObject({ undos: 1, moves: [], history: [] });
    const pours = restOfWin(store).length;
    win(store);
    expect(store.getState().best).toBe(pours + 1);
  });
});

describe('Go Back at a dead end', () => {
  /** Start on the board of a dead end, and pour into it. Three stars would be easy. */
  const playInto = ({ tubes, pours }: typeof DEAD_END) => {
    const limits = { hintUsed: false, optimal: 50, twoStarMax: 60 };
    const store = bootStore({ 'attempt:daily': dailyAttempt(board(tubes, 3), limits) });
    for (const [from, to] of pours) pour(store, from, to);
    expect(store.getState()).toMatchObject({ status: 'deadlocked', hintUsed: false });
    return store;
  };
  const searchEnds = (store: Store) => vi.waitFor(() => expect(store.getState().rescueResult).not.toBeNull());

  it('keeps its price after a reload, and the win ends the saved attempt', async () => {
    const first = playInto(DEAD_END);
    first.getState().goBack();
    await searchEnds(first);
    const before = attempt(first);
    const undos = DEAD_END.pours.length - DEAD_END.lastWinnable;
    expect(before).toMatchObject({ status: 'playing', undos, hintUsed: true });
    expect(before.moves).toHaveLength(DEAD_END.lastWinnable);

    const store = bootStore();
    expect(attempt(store)).toEqual(before);
    const score = DEAD_END.lastWinnable + undos + restOfWin(store).length;
    win(store);
    expect(store.getState().moves.length + store.getState().undos).toBe(score);
    expect(loadProgress().daily).toEqual({ [todayKey()]: { stars: 1, moves: score, late: false } });
    expect(rawSlot('daily')).toBeNull();
  });

  it('a free restart ends the saved attempt', async () => {
    const store = playInto(DEAD_END_AT_ONCE);
    expect(rawSlot('daily')).not.toBeNull();
    store.getState().goBack();
    await searchEnds(store);
    expect(store.getState()).toMatchObject({ rescueResult: 'restarted', moves: [], hintUsed: false });
    expect(rawSlot('daily')).toBeNull();
  });

  it('a reload during the search shows the dead end, and Go Back works again', async () => {
    const first = playInto(DEAD_END);
    const before = attempt(first);
    first.getState().goBack();
    expect(first.getState().rescuing).toBe(true);

    const store = bootStore();
    first.getState().cancelGoBack(); // the reload has ended the old page
    expect(attempt(store)).toEqual(before);
    expect(store.getState()).toMatchObject({ rescuing: false, rescueResult: null });
    store.getState().goBack();
    await searchEnds(store);
    expect(store.getState()).toMatchObject({ status: 'playing', rescueResult: 'found' });
    win(store);
  });
});

describe('a win', () => {
  it('is recorded once, and ends the saved attempt', () => {
    const first = bootStore(atLevel(2));
    pourAny(first, 1);
    const store = bootStore();
    win(store);
    const progress = loadProgress();
    expect(progress).toMatchObject({ current: 3, stars: { 2: store.getState().bestStars } });
    expect(rawSlot('campaign')).toBeNull();

    expect(bootStore().getState()).toMatchObject({ level: 3, status: 'playing', moves: [] });
    expect(loadProgress()).toEqual(progress);
  });

  it('that is still in a slot is not shown and not recorded', () => {
    const first = bootStore(atLevel(2));
    const line = restOfWin(first);
    pour(first, line[0]?.from ?? 0, line[0]?.to ?? 0);
    const saved = savedSlot('campaign');
    const pours = line.map(({ from, to }) => [from, to]);
    const daily = dailyAttempt(board([['r', 'r'], ['r'], []], 3), { savedAt: Date.now(), pours: [[1, 0]] });

    forgetLastBoard();
    const store = bootStore({ 'attempt:campaign': { ...saved, pours }, 'attempt:daily': daily });
    expect(store.getState()).toMatchObject({ mode: 'campaign', level: 2, status: 'playing', moves: [] });
    expect(store.getState()).toMatchObject({ furthest: 2, best: null, bestStars: null, dailyResult: null });
    expect(loadProgress()).toMatchObject({ current: 2, stars: {}, best: {}, daily: {}, hintsUsed: 0 });
    expect([rawSlot('campaign'), rawSlot('daily')]).toEqual([null, null]);
  });

  it('on the daily counts for the day, and a second look starts a fresh board', async () => {
    const first = bootStore({ 'attempt:daily': dailyAttempt(board([['r', 'r'], ['r'], []], 3)) });
    expect(first.getState()).toMatchObject({ mode: 'daily', dailyKey: todayKey() });
    pour(first, 1, 0);
    expect(first.getState()).toMatchObject({ status: 'won', dailyResult: { stars: 1, moves: 1 } });
    expect(rawSlot('daily')).toBeNull();
    const store = bootStore();
    expect(store.getState()).toMatchObject({ mode: 'campaign', dailyResult: { stars: 1, moves: 1 } });
    store.getState().playDaily();
    await flushLoad();
    expect(store.getState()).toMatchObject({ mode: 'daily', status: 'playing', moves: [] });
  });
});

describe('a win that the browser refuses to store', () => {
  it('keeps the attempt, so that a reload can win again', () => {
    const first = bootStore(atLevel(2));
    pourAny(first, 1);
    const storage = Object.getPrototypeOf(localStorage) as Storage;
    const refuse = vi.spyOn(storage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    win(first);
    refuse.mockRestore();

    const store = bootStore();
    expect(store.getState()).toMatchObject({ level: 2, furthest: 2, status: 'playing' });
    expect(store.getState().moves).toHaveLength(1);
    win(store);
    expect(loadProgress()).toMatchObject({ current: 3 });
    expect(rawSlot('campaign')).toBeNull();
  });
});

describe('a very long attempt', () => {
  /** One loose cell goes from one empty tube to another, for ever. */
  const state = board([['r', 'r'], ['r'], [], ['g', 'b', 'g'], ['b', 'g', 'b']], 3);
  const laps = (count: number) =>
    Array.from({ length: count }, (_, i): [number, number] => (i % 2 ? [2, 1] : [1, 2]));

  it('starts at the limit, and goes on past it with the last good slot', () => {
    const store = bootStore({ 'attempt:daily': dailyAttempt(state, { pours: laps(MAX_POURS) }) });
    expect(store.getState().moves).toHaveLength(MAX_POURS);
    const saved = rawSlot('daily');
    pour(store, 1, 2);
    expect(store.getState().moves).toHaveLength(MAX_POURS + 1);
    expect(rawSlot('daily')).toBe(saved);
    expect(bootStore().getState().moves).toHaveLength(MAX_POURS);
  });

  it('past the limit in a slot is refused at once', () => {
    const store = bootStore({ 'attempt:daily': dailyAttempt(state, { pours: laps(50_000) }) });
    expect(store.getState()).toMatchObject({ mode: 'campaign', moves: [] });
    expect(rawSlot('daily')).toBeNull();
  });
});

describe('a slot that cannot be used', () => {
  /** A real slot of level 200 after two pours, with its progress. */
  const realSlot = (): SavedAttempt => {
    const store = bootStore({
      v1: { version: 1, current: 200, best: { 199: 30 }, stars: { 199: 2 }, hintsUsed: 4 },
    });
    pourAny(store, 2);
    const saved = savedSlot('campaign');
    if (!saved) throw new Error('expected a saved attempt');
    return saved;
  };
  const edit = (change: (saved: SavedAttempt) => unknown) => () => change(realSlot());
  const swapped = ({ bottles, capacity }: GameState): GameState => {
    const [a = [], b = [], ...rest] = bottles;
    return {
      capacity,
      bottles: [[...a.slice(0, -1), ...b.slice(-1)], [...b.slice(0, -1), ...a.slice(-1)], ...rest],
    };
  };

  it.each<[string, () => unknown]>([
    ['bad JSON', () => '{"v":1,'],
    ['an empty string', () => ''],
    ['null', () => null],
    ['a list', () => []],
    ['a foreign object', () => ({ hello: 'world' })],
    ['an unknown version', edit((s) => ({ ...s, v: 0 }))],
    ['a version that is not a number', edit((s) => ({ ...s, v: '2' }))],
    ['no version', edit((s) => ({ ...s, v: undefined }))],
    ['a daily date that does not exist', edit((s) => ({ ...s, mode: 'daily', dailyKey: '2026-13-45' }))],
    ['a mode that is not saved', edit((s) => ({ ...s, mode: 'endless' }))],
    ['a level that does not exist', edit((s) => ({ ...s, level: 9999 }))],
    ['the board of another level', edit((s) => ({ ...s, level: 199 }))],
    ['no board', edit((s) => ({ ...s, board: null }))],
    ['a tube too many', edit((s) => ({ ...s, board: { ...s.board, bottles: [...s.board.bottles, []] } }))],
    ['a huge capacity', edit((s) => ({ ...s, board: { ...s.board, capacity: 250 } }))],
    [
      'an unknown color',
      edit((s) => ({ ...s, board: { ...s.board, bottles: [['gold'], ...s.board.bottles.slice(1)] } })),
    ],
    ['a changed board', edit((s) => ({ ...s, board: swapped(s.board) }))],
    ['overlays of another shape', edit((s) => ({ ...s, overlays: { ...s.overlays, ice: [] } }))],
    [
      'no concealment',
      edit((s) => ({ ...s, overlays: { ...s.overlays, hidden: emptyOverlays(s.board).hidden } })),
    ],
    ['no pours', edit((s) => ({ ...s, pours: undefined }))],
    ['a tube that does not exist', edit((s) => ({ ...s, pours: [[0, 99]] }))],
    ['a tap that is not a pour', edit((s) => ({ ...s, pours: [[0, 0]] }))],
    ['a pour out of order', edit((s) => ({ ...s, pours: [...s.pours, ...s.pours, ...s.pours, ...s.pours] }))],
    ['negative undos', edit((s) => ({ ...s, undos: -3 }))],
    ['no hint penalty', edit((s) => ({ ...s, hintUsed: undefined }))],
    ['a `late` that is not a boolean', edit((s) => ({ ...s, late: 'no' }))],
    ['an opening hint that is not a pour', edit((s) => ({ ...s, openingMove: { from: 1, to: 1 } }))],
  ])('with %s is deleted, and the level starts fresh with the progress intact', (_name, slot) => {
    const damaged = slot();
    localStorage.clear();
    sessionStorage.clear();
    const store = bootStore({
      v1: { version: 1, current: 200, best: { 199: 30 }, stars: { 199: 2 }, hintsUsed: 4 },
      'attempt:campaign': damaged,
    });
    expect(store.getState()).toMatchObject({
      level: 200,
      mode: 'campaign',
      status: 'playing',
      loading: false,
    });
    expect(store.getState()).toMatchObject({ moves: [], undos: 0, hintUsed: false, furthest: 200 });
    expect(rawSlot('campaign')).toBeNull();
    expect(loadProgress()).toMatchObject({
      current: 200,
      best: { 199: 30 },
      stars: { 199: 2 },
      hintsUsed: 4,
    });
    pourAny(store, 1);
    expect(savedSlot('campaign')?.pours).toHaveLength(1);
  });

  it('of a later format stays for the next version, and does not stop the play here', () => {
    const later = JSON.stringify({ ...realSlot(), v: 2, board: 'in a new format' });
    localStorage.clear();
    sessionStorage.clear();
    const store = bootStore({ ...atLevel(5), 'attempt:replay': later, 'attempt:daily': later });
    expect(store.getState()).toMatchObject({ level: 5, status: 'playing', moves: [] });
    pourAny(store, 2);
    store.getState().undo();
    store.getState().restart();
    expect(rawSlot('replay')).toBe(later);
    expect(rawSlot('daily')).toBe(later);

    // The slot of the board in play belongs to the player here.
    localStorage.setItem('magic-color:attempt:campaign', later);
    pourAny(store, 1);
    expect(savedSlot('campaign')?.pours).toHaveLength(1);
  });

  it('gives way to an older one that can', () => {
    const first = bootStore(atLevel(5));
    pourAny(first, 2);
    const { current } = first.getState();
    first.getState().loadLevel(3);
    pourAny(first, 1);
    forgetLastBoard();
    const store = bootStore({ 'attempt:replay': 'x' });
    expect(store.getState()).toMatchObject({ level: 5, current });
  });

  it('is not needed: storage that refuses each call still starts a board', () => {
    const storage = Object.getPrototypeOf(localStorage) as Storage;
    for (const call of ['getItem', 'setItem', 'removeItem'] as const) {
      vi.spyOn(storage, call).mockImplementation(() => {
        throw new DOMException('denied', 'SecurityError');
      });
    }
    const store = bootStore();
    pourAny(store, 2);
    store.getState().undo();
    store.getState().restart();
    win(store);
    expect(store.getState()).toMatchObject({ level: 1, furthest: 2 });
  });

  it('from a level above the frontier is not shown', () => {
    pourAny(bootStore(atLevel(7)), 1);
    expect(bootStore(atLevel(2)).getState()).toMatchObject({ level: 2, moves: [], furthest: 2 });
  });

  it('with a free pour starts fresh', () => {
    const first = bootStore(atLevel(3));
    useSettings.setState({ freePour: true });
    const { current } = first.getState();
    const to = current.bottles.findIndex((b) => b.length < current.capacity);
    pour(first, 0, to);
    pour(first, 1, to);
    pour(first, 2, to);
    expect(savedSlot('campaign')?.pours.length).toBeGreaterThan(0);
    expect(bootStore().getState()).toMatchObject({ level: 3, moves: [], status: 'playing' });
  });
});

describe('the opening hint after a restart', () => {
  /** The marked pour must be legal and the first of a shortest win. */
  function expectHintOfShortestWin(store: Store) {
    const s = store.getState();
    const shortest = restOfWin(store).length;
    s.requestHint();
    const { hint, opening } = store.getState();
    expect(hint).toEqual(opening?.move);
    if (!hint) throw new Error('expected a hint');
    pour(store, hint.from, hint.to);
    expect(store.getState().moves).toHaveLength(s.moves.length + 1);
    expect(restOfWin(store)).toHaveLength(shortest - 1);
    win(store);
  }

  // Short boards, one per chapter, so that the test can solve them.
  describe.each([2, 62, 122, 182])('level %i', (level) => {
    it('marks the right tubes after hint and reload', { timeout: 60_000 }, () => {
      const first = bootStore(atLevel(level));
      first.getState().restart();
      first.getState().requestHint();
      const marked = first.getState().hint;
      const store = bootStore();
      expect(store.getState().opening?.move).toEqual(marked);
      expectHintOfShortestWin(store);
    });

    it('marks the right tubes after pour, reload and undo', { timeout: 60_000 }, () => {
      const first = bootStore(atLevel(level));
      first.getState().restart();
      const opening = first.getState().current;
      pourAny(first, 2);
      const store = bootStore();
      store.getState().undo();
      store.getState().undo();
      expect(store.getState()).toMatchObject({ current: opening, undos: 2, hiddenHistory: [] });
      expectHintOfShortestWin(store);
    });

    it('marks the right tubes after pour, reload and a second restart', { timeout: 60_000 }, () => {
      const first = bootStore(atLevel(level));
      first.getState().restart();
      pourAny(first, 1);
      const store = bootStore();
      store.getState().restart();
      const s = store.getState();
      const shipped = getLevel(level);
      expect(layoutOf(s.current, s)).toBe(layoutOf(shipped.state, shipped));
      expect(mechanicsOnBoard(s)).toEqual(mechanicsOnBoard(shipped));
      expectHintOfShortestWin(store);
    });
  });
});

describe('which attempt comes back', () => {
  it('a look at another level or at the daily keeps the saved attempt', async () => {
    const first = bootStore(atLevel(9));
    pourAny(first, 2);
    const { current } = first.getState();
    first.getState().loadLevel(4);
    first.getState().tapBottle(0);
    first.getState().playDaily();
    await flushLoad();
    first.getState().tapBottle(0);
    expect(bootStore().getState()).toMatchObject({ mode: 'campaign', level: 9, current });
    first.getState().continueCampaign();
    expect(first.getState()).toMatchObject({ mode: 'campaign', level: 9, current });
  });

  it('a look at an older level keeps the attempt of another older level', () => {
    const store = bootStore(atLevel(9));
    store.getState().loadLevel(4);
    pourAny(store, 2);
    const { current } = store.getState();
    store.getState().loadLevel(5);
    store.getState().loadLevel(4);
    expect(store.getState()).toMatchObject({ level: 4, current });
  });

  it('each slot keeps its own board, and the last one in play shows after a reload', async () => {
    const first = bootStore(atLevel(9));
    vi.spyOn(Date, 'now').mockReturnValue(Date.now());
    const clock = vi.mocked(Date.now);
    const tick = () => clock.mockReturnValue(Date.now() + 1000);
    pourAny(first, 1);
    const frontier = first.getState().current;
    tick();
    first.getState().loadLevel(4);
    pourAny(first, 1);
    const older = first.getState().current;
    tick();
    first.getState().playDaily();
    await flushLoad();
    pourAny(first, 1);
    const daily = first.getState().current;

    const store = bootStore();
    expect(store.getState()).toMatchObject({ mode: 'daily', current: daily, dailyKey: todayKey() });
    tick();
    store.getState().continueCampaign();
    expect(store.getState()).toMatchObject({ mode: 'campaign', level: 9, current: frontier });
    expect(bootStore().getState()).toMatchObject({ mode: 'campaign', level: 9, current: frontier });
    tick();
    store.getState().loadLevel(4);
    expect(store.getState()).toMatchObject({ level: 4, current: older });
    expect(bootStore().getState()).toMatchObject({ level: 4, current: older });
    store.getState().playDaily();
    expect(store.getState()).toMatchObject({ mode: 'daily', current: daily, loading: false });
  });

  it('finds the attempt when the frontier has moved past it', () => {
    const first = bootStore(atLevel(3));
    pourAny(first, 2);
    createCampaign().reach(8); // for example another tab, or a restored backup
    const store = bootStore();
    expect(store.getState()).toMatchObject({ level: 3, furthest: 8 });
    pourAny(store, 1);
    const { current } = store.getState();
    store.getState().continueCampaign();
    expect(store.getState()).toMatchObject({ level: 8, moves: [] });
    store.getState().loadLevel(3);
    expect(store.getState().current).toEqual(current);
    win(store);
    expect([rawSlot('campaign'), rawSlot('replay')]).toEqual([null, null]);
  });

  it('a look at a resumed level does not replace the attempt of another level', () => {
    const first = bootStore(atLevel(3));
    pourAny(first, 2);
    first.getState().loadLevel(2);
    pourAny(first, 1);
    const { current } = first.getState();
    createCampaign().reach(8); // both levels are older ones now
    const store = bootStore();
    store.getState().loadLevel(3);
    expect(store.getState().moves).toHaveLength(2);
    store.getState().loadLevel(2);
    expect(store.getState()).toMatchObject({ level: 2, current });
  });

  it('a restart ends the attempt, and the level starts fresh', () => {
    const first = bootStore(atLevel(3));
    pourAny(first, 3);
    first.getState().restart();
    expect(bootStore().getState()).toMatchObject({ level: 3, moves: [], undos: 0 });
  });

  it('a level 1 with pours comes before the guided board', async () => {
    const first = bootStore();
    pourAny(first, 1);
    const { current } = first.getState();
    first.getState().playDaily();
    await flushLoad();
    first.getState().continueCampaign();
    expect(first.getState()).toMatchObject({ mode: 'campaign', level: 1, current });
  });

  it('the pours of an auto-solve run are not saved while it runs', () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const store = bootStore(atLevel(2));
    pourAny(store, 1);
    const saved = rawSlot('campaign');
    store.getState().autoSolve();
    expect(store.getState().moves).toHaveLength(2);
    expect(rawSlot('campaign')).toBe(saved);
    store.getState().cancelAutoSolve();
    store.getState().undo();
    expect(savedSlot('campaign')).toMatchObject({ undos: 1 });
  });

  it('the guided board and a random board are not saved', async () => {
    const store = bootStore();
    store.getState().continueCampaign();
    expect(store.getState().mode).toBe('guide');
    pour(store, 0, 2);
    store.getState().loadRandom(5);
    await flushLoad();
    pourAny(store, 1);
    expect(Object.keys(localStorage).filter((key) => key.includes('attempt'))).toEqual([]);
  });
});

describe('a new version of the boards', () => {
  it('loads the shipped campaign board, and keeps the stars', () => {
    const first = bootStore({ v1: { version: 1, current: 6, best: { 6: 50 }, stars: { 6: 1 } } });
    const level = first.getState().level;
    pourAny(first, 1);
    const old = { ...savedSlot('campaign'), generatorVersion: 'older' };
    const store = bootStore({ 'attempt:campaign': old });
    const s = store.getState();
    expect(s).toMatchObject({ level, moves: [], levelStars: { 6: 1 } });
    const shipped = getLevel(level);
    expect(layoutOf(s.current, s)).toBe(layoutOf(shipped.state, shipped));
  });

  it('takes the star limits of a campaign level from the shipped data', () => {
    pourAny(bootStore(atLevel(6)), 1);
    bootStore({ 'attempt:campaign': { ...savedSlot('campaign'), optimal: 1, twoStarMax: 2 } });
    const { optimal, twoStarMax, moves } = bootStore().getState();
    const shipped = getLevel(6);
    expect({ optimal, twoStarMax }).toEqual({ optimal: shipped.optimal, twoStarMax: shipped.twoStarMax });
    expect(moves).toHaveLength(1);
  });

  it('keeps the daily board and its limits', () => {
    const state = board([['r', 'g', 'r'], ['g', 'r', 'g'], []], 3);
    const saved = dailyAttempt(state, { generatorVersion: 'older', optimal: 11, twoStarMax: 15 });
    const s = bootStore({ 'attempt:daily': saved }).getState();
    expect(s).toMatchObject({ mode: 'daily', current: state, optimal: 11, twoStarMax: 15 });
  });
});

describe('a new day', () => {
  it('keeps the board of yesterday on time, until the player plays the board of today', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T23:59:00Z') });
    const first = bootStore();
    first.getState().playDaily();
    await flushLoad();
    pourAny(first, 1);
    vi.setSystemTime(new Date('2027-01-01T00:01:00Z'));

    const store = bootStore();
    expect(attempt(store)).toEqual(attempt(first));
    store.getState().loadLevel(1);
    store.getState().playDaily('2026-12-31');
    expect(attempt(store)).toMatchObject({ dailyKey: '2026-12-31', dailyLate: false });
    expect(store.getState().moves).toHaveLength(1);
    store.getState().playDaily();
    await flushLoad();
    expect(store.getState()).toMatchObject({ dailyKey: '2027-01-01', moves: [] });
    pourAny(store, 2);
    const { current } = store.getState();
    pourAny(first, 1); // the tab that is still open on the board of yesterday
    first.getState().restart();
    expect(bootStore().getState()).toMatchObject({ dailyKey: '2027-01-01', current });

    // The next version of the app saved the board of today.
    const later = JSON.stringify({ ...savedSlot('daily'), v: 2 });
    localStorage.setItem('magic-color:attempt:daily', later);
    pourAny(first, 1);
    expect(first.getState().moves).toHaveLength(1);
    expect(rawSlot('daily')).toBe(later);
  });
});

describe('a past day', () => {
  const PAST = '2026-07-01';
  const openPast = async (store: Store) => {
    store.getState().playDaily(PAST);
    await flushLoad();
    expect(store.getState()).toMatchObject({ dailyKey: PAST, dailyLate: true, moves: [] });
  };

  /** Play the first `count` pours of a winning line, which no dead end cuts short. */
  const pourToWin = (store: Store, count: number) => {
    for (const { from, to } of restOfWin(store).slice(0, count)) pour(store, from, to);
    expect(store.getState()).toMatchObject({ status: 'playing', moves: { length: count } });
  };

  beforeEach(() => {
    // The winning line of this day has 31 pours, and the solver finds it fast.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-07-04T12:00:00Z') });
  });

  it('does not replace 25 pours on the board of today', async () => {
    const store = bootStore();
    store.getState().playDaily();
    await flushLoad();
    pourToWin(store, 25);
    const today = attempt(store);

    await openPast(store);
    pourAny(store, 1);
    expect([savedSlot('daily')?.dailyKey, savedSlot('archive')?.dailyKey]).toEqual([todayKey(), PAST]);
    store.getState().playDaily(); // "Daily Challenge" on Home
    expect(attempt(store)).toEqual(today);
    expect(today.dailyLate).toBe(false);
  });

  it('goes on after a reload, and its win is still late', async () => {
    const first = bootStore();
    await openPast(first);
    pourToWin(first, 1);
    const store = bootStore();
    expect(attempt(store)).toEqual(attempt(first));
    win(store);
    expect(loadProgress().daily[PAST]).toMatchObject({ late: true });
    expect(store.getState().dailyStreak).toBe(0);
    expect(rawSlot('archive')).toBeNull();
  });

  it('goes on from the calendar after play on another board', async () => {
    const store = bootStore();
    await openPast(store);
    pourAny(store, 2);
    const past = attempt(store);
    store.getState().loadLevel(1);
    pourAny(store, 1);
    store.getState().playDaily(PAST);
    expect(attempt(store)).toEqual(past);
  });

  it.each(['daily', 'archive'])('a board of a future day in the %s slot does not open', (slot) => {
    const state = board([['r', 'r'], ['r'], []], 3);
    const at = (dailyKey: string) => ({ [`attempt:${slot}`]: dailyAttempt(state, { dailyKey }) });
    expect(bootStore(at('2026-07-04')).getState()).toMatchObject({ mode: 'daily' });
    expect(bootStore(at('2026-07-05')).getState()).toMatchObject({ mode: 'campaign', moves: [] });
  });

  it('a daily slot with no `late` goes on as on time', () => {
    const saved = dailyAttempt(board([['r', 'r'], ['r'], []], 3));
    expect('late' in saved).toBe(false);
    const store = bootStore({ 'attempt:daily': saved });
    expect(store.getState().dailyLate).toBe(false);
    pour(store, 1, 0);
    expect(store.getState().dailyStreak).toBe(1);
    expect(loadProgress().daily[todayKey()]).toMatchObject({ late: false });
  });
});

describe('Start Over and a second tab', () => {
  it('Start Over removes each attempt', async () => {
    const store = bootStore(atLevel(9));
    pourAny(store, 1);
    store.getState().playDaily();
    await flushLoad();
    pourAny(store, 1);
    store.getState().startOver();
    const fresh = { mode: 'guide', level: 1, furthest: 1, moves: [] };
    expect(store.getState()).toMatchObject(fresh);
    expect(bootStore().getState()).toMatchObject(fresh);
    expect(Object.keys(localStorage).filter((key) => key.includes('attempt'))).toEqual([]);
  });

  it('an attempt from before Start Over does not come back', () => {
    const first = bootStore(atLevel(1));
    pourAny(first, 1);
    const old = rawSlot('campaign');
    first.getState().startOver();
    const store = bootStore({ 'attempt:campaign': old });
    store.getState().loadLevel(1);
    expect(store.getState().moves).toEqual([]);
    expect(rawSlot('campaign')).toBeNull();
  });

  it('a pour in a tab that missed a Start Over keeps the attempt of the new run, and starts over', async () => {
    const old = bootStore(atLevel(9));
    createCampaign().reset(); // no `storage` event comes
    const other = bootStore();
    pourAny(other, 2);
    const saved = rawSlot('campaign');

    pourAny(old, 1);
    expect(old.getState()).toMatchObject({ level: 9 }); // nothing changes in the middle of the tap
    expect(rawSlot('campaign')).toBe(saved);
    await Promise.resolve();
    expect(old.getState()).toMatchObject({ level: 1, furthest: 1, current: other.getState().current });
  });

  it('a pour in a tab that missed a win keeps the attempt on the next level', () => {
    const old = bootStore(atLevel(2));
    const other = bootStore();
    win(other);
    other.getState().nextLevel();
    pourAny(other, 2);
    const saved = rawSlot('campaign');

    const updates = vi.fn();
    const stop = old.subscribe(updates);
    pourAny(old, 1);
    stop();
    expect(updates).toHaveBeenCalledTimes(2); // the selection and the pour
    expect(rawSlot('campaign')).toBe(saved);
    expect(savedSlot('replay')).toMatchObject({ level: 2 });
  });

  it('a tab that finds a Start Over does not touch the new run before it has started over too', () => {
    const old = bootStore();
    createCampaign().reset();
    pourAny(bootStore(), 2);
    const saved = rawSlot('campaign');
    old.getState().requestHint(); // the write finds the new run, and the report comes later
    old.getState().restart();
    expect(rawSlot('campaign')).toBe(saved);
  });

  it('a tab of the old run does not delete the attempt of the new one', () => {
    const old = bootStore();
    createCampaign().reset();
    const other = bootStore();
    pourAny(other, 2);
    const saved = rawSlot('campaign');
    old.getState().restart();
    old.getState().loadLevel(1);
    expect(rawSlot('campaign')).toBe(saved);
  });

  it('an untouched daily gives way to the attempt of another tab', async () => {
    const first = bootStore();
    const other = bootStore();
    first.getState().playDaily();
    other.getState().playDaily();
    await flushLoad();
    pourAny(other, 2);
    first.getState().playDaily();
    expect(attempt(first)).toEqual(attempt(other));
  });

  it('a win in one tab leaves the attempt of another board alone', () => {
    const first = bootStore(atLevel(2));
    const other = bootStore();
    win(first);
    window.dispatchEvent(new StorageEvent('storage', { key: 'magic-color:v1' }));
    const next = bootStore();
    pourAny(next, 1);
    win(other);
    expect(savedSlot('campaign')).toMatchObject({ level: 3 });
  });
});
