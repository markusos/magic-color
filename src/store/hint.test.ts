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

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  store().startOver();
});
afterEach(() => vi.useRealTimers());

describe('a late hint answer', () => {
  const takeovers: [string, () => void][] = [
    ['another level', () => store().loadLevel(2)],
    ['a restart', () => store().restart()],
    ['a live load', () => store().playRandom()],
    [
      'a pour',
      () => {
        const { from, to } = legalMove();
        store().tapBottle(from);
        store().tapBottle(to);
      },
    ],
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
    const { from, to } = legalMove();
    store().tapBottle(from);
    store().tapBottle(to);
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

describe('a broken or busy worker', () => {
  it('does not disable hints: the next request gets a new worker', () => {
    store().requestHint();
    const dead = FakeWorker.live;
    const postedBefore = dead.posted.length;
    dead.fail(); // answered from the main thread
    expect(store().hint).not.toBeNull();

    store().restart();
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
