/**
 * The hint flow against an off-thread worker. The sync fallback that jsdom uses answers before
 * `requestHint` returns, so only a stubbed worker can show what a LATE answer does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeWorker } from '../test/fakeWorker';

vi.stubGlobal('Worker', FakeWorker);
const { useGameStore } = await import('./gameStore');
const { wasmHintMove } = await import('../game/coreWasm');

const store = () => useGameStore.getState();
const hintsUsed = () => store().campaignStats().hintsUsed;

/** A legal pour on the current board. */
function legalMove() {
  const { current, hidden, funnels, ice } = store();
  const move = wasmHintMove(current, hidden, { funnels, ice }, 200_000);
  if (!move) throw new Error('expected a hint for the test board');
  return move;
}

function pour() {
  const { from, to } = legalMove();
  store().tapBottle(from);
  store().tapBottle(to);
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  store().startOver();
  pour(); // the opening board has a committed hint, which needs no worker
});
afterEach(() => vi.useRealTimers());

describe('a late hint answer', () => {
  const takeovers: [string, () => void][] = [
    ['another level', () => store().loadLevel(2)],
    ['a restart', () => store().restart()],
    ['a live load', () => store().playRandom()],
    ['a pour', pour],
  ];

  it.each(takeovers)('has no effect after %s', (_label, takeOver) => {
    store().requestHint();
    const worker = FakeWorker.live;
    takeOver();
    worker.reply({ from: 0, to: 1 });
    vi.advanceTimersByTime(1000);

    expect(store().hint).toBeNull();
    expect(store().hintUsed).toBe(false);
    expect(store().hintLoading).toBe(false);
    expect(store().hintUnavailable).toBe(false);
    expect(hintsUsed()).toBe(0);
  });

  it('has no effect after an undo', () => {
    pour();
    store().requestHint();
    const worker = FakeWorker.live;
    store().undo();
    worker.reply({ from: 0, to: 1 });
    expect(store().hint).toBeNull();
    expect(store().hintUsed).toBe(false);
  });

  it('has no effect when the board changed by a path that did not cancel it', () => {
    store().requestHint();
    const worker = FakeWorker.live;
    useGameStore.setState({ current: { ...store().current } });
    worker.reply({ from: 0, to: 1 });
    expect(store().hint).toBeNull();
    expect(store().hintUsed).toBe(false);
    expect(hintsUsed()).toBe(0);
  });

  it('does not block a request on the new board', () => {
    store().requestHint();
    store().loadLevel(2);
    pour();
    store().requestHint();
    FakeWorker.live.reply({ from: 0, to: 1 });
    expect(store().hint).toEqual({ from: 0, to: 1 });
    expect(hintsUsed()).toBe(1);
  });

  it('does not follow an auto-solve run', () => {
    store().requestHint();
    store().autoSolve();
    expect(store().autoSolving).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(store().hintLoading).toBe(false);
    store().cancelAutoSolve();
  });
});

describe('a slow hint', () => {
  it('stops, says that the time ran out, and lets the player ask again', () => {
    store().requestHint();
    const slow = FakeWorker.live;
    vi.advanceTimersByTime(60_000);

    expect(slow.terminated).toBe(true); // the search really stops: a phone does not stay hot
    expect(store().hintLoading).toBe(false);
    expect(store().hintUnavailable).toBe(true);
    expect(store().hintUnavailableReason).toBe('timeout');
    expect(hintsUsed()).toBe(0);

    store().requestHint();
    expect(store().hintUnavailable).toBe(false);
    FakeWorker.live.reply({ from: 0, to: 1 });
    expect(store().hint).toEqual({ from: 0, to: 1 });
  });

  it('that spends its node budget says the same, and never "no move"', () => {
    store().requestHint();
    const full = FakeWorker.live;
    full.reply('budget');
    expect(store().hintUnavailableReason).toBe('timeout');
    expect(full.terminated).toBe(true); // wasm keeps its memory, so only a new worker frees it
    expect(hintsUsed()).toBe(0);
  });

  it('is different from a board with no suggestion', () => {
    store().requestHint();
    FakeWorker.live.reply(null);
    expect(store().hintUnavailable).toBe(true);
    expect(store().hintUnavailableReason).toBe('no-move');
    store().dismissHintUnavailable();
    expect(store().hintUnavailable).toBe(false);
    expect(store().hintUnavailableReason).toBeNull();
  });
});

describe('a hint on the opening board', () => {
  /** Take the hint on the opening board, pour it, and expect progress along a real win. */
  const expectOpeningHint = () => {
    const searches = FakeWorker.all.flatMap((w) => w.posted).length;
    store().requestHint();
    const hint = store().hint;
    if (!hint) throw new Error('expected an instant hint');
    expect(FakeWorker.all.flatMap((w) => w.posted)).toHaveLength(searches); // no search ran
    // The same tubes as the committed line, wherever a restart put them.
    const { initial, initialFirstMove, initialFunnels, funnels, current } = store();
    if (!initialFirstMove) throw new Error('expected a baked level');
    for (const end of ['from', 'to'] as const) {
      expect(current.bottles[hint[end]]).toHaveLength(initial.bottles[initialFirstMove[end]]?.length ?? -1);
      expect(funnels[hint[end]] === null).toBe(initialFunnels[initialFirstMove[end]] === null);
    }
    store().tapBottle(hint.from);
    store().tapBottle(hint.to);
    expect(store().moves.at(-1)).toMatchObject(hint);
  };

  // Each of these levels spends the whole node budget on its opening board.
  it.each([188, 200])('is instant on level %i, also after a restart moved the tubes', (level) => {
    store().loadLevel(level);
    expectOpeningHint();
    for (let i = 0; i < 5; i++) {
      store().restart();
      expectOpeningHint();
    }
  });

  it('counts as a hint, and works again after an undo', () => {
    store().restart();
    store().requestHint();
    expect(store().hintUsed).toBe(true);
    expect(hintsUsed()).toBe(1);
    pour();
    expect(store().hint).toBeNull();
    store().undo();
    expectOpeningHint();
  });

  it('is not used on any other board', () => {
    pour();
    store().requestHint();
    expect(store().hint).toBeNull();
    FakeWorker.live.reply({ from: 0, to: 1 });
    expect(store().hint).toEqual({ from: 0, to: 1 });
  });
});

describe('a broken or busy worker', () => {
  it('does not disable hints: the next request gets a new worker', () => {
    store().requestHint();
    const dead = FakeWorker.live;
    const postedBefore = dead.posted.length;
    dead.fail(); // answered from the main thread
    expect(store().hint).not.toBeNull();

    store().restart();
    pour();
    store().requestHint();
    expect(dead.posted).toHaveLength(postedBefore);
    FakeWorker.live.reply({ from: 0, to: 1 });
    expect(store().hint).toEqual({ from: 0, to: 1 });
  });

  it('a stopped auto-solve frees the worker for the next hint', () => {
    store().autoSolve();
    const busy = FakeWorker.live;
    store().cancelAutoSolve();
    expect(busy.terminated).toBe(true);
    store().requestHint();
    expect(FakeWorker.live).not.toBe(busy);
  });
});
