/**
 * The shared solver seam. jsdom has no `Worker`, so the app's own specs only ever exercise the
 * synchronous fallback — these stub one in to drive the OFF-THREAD path, which is where request
 * routing actually matters: the worker is reused, its handlers are overwritten per call, and its
 * replies used to carry nothing that said which solve they answered.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { FakeWorker } from '../test/fakeWorker';
import { board } from '../test/board';

vi.stubGlobal('Worker', FakeWorker);
const { solveMove } = await import('./solverWorker');
const { getLevel } = await import('../game/levelLoader');

const req = {
  state: board([['ruby', 'sapphire'], ['sapphire', 'ruby'], []], 2),
  hidden: [[false, false], [false, false], []],
  overlays: {},
  maxNodes: 1000,
};
const MOVE = { from: 0, to: 2 };
const LIMIT = 5_000;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('reply routing', () => {
  it('delivers an answer to the solve that asked for it', () => {
    const onResult = vi.fn();
    solveMove(req, LIMIT, onResult);
    FakeWorker.live.reply(MOVE);
    expect(onResult).toHaveBeenCalledOnce();
    expect(onResult).toHaveBeenCalledWith({ kind: 'move', move: MOVE });
  });

  // The old caller must be told that it was dropped. Left waiting, it never unwinds.
  it('unwinds the previous caller when a new solve takes the worker', () => {
    const first = vi.fn();
    const second = vi.fn();
    solveMove(req, LIMIT, first);
    const firstWorker = FakeWorker.live;
    const firstId = firstWorker.lastRequest.id;

    solveMove(req, LIMIT, second);
    expect(first).toHaveBeenCalledOnce();
    expect(first).toHaveBeenCalledWith({ kind: 'superseded' });
    expect(second).not.toHaveBeenCalled();

    // The abandoned solve's answer must not reach the new caller.
    firstWorker.reply({ from: 9, to: 9 }, firstId);
    expect(second).not.toHaveBeenCalled();
    expect(first).toHaveBeenCalledOnce();

    FakeWorker.live.reply(MOVE);
    expect(second).toHaveBeenCalledOnce();
    expect(second).toHaveBeenCalledWith({ kind: 'move', move: MOVE });
  });

  it('ignores a duplicate reply for an already-settled solve', () => {
    const onResult = vi.fn();
    solveMove(req, LIMIT, onResult);
    FakeWorker.live.reply(null);
    FakeWorker.live.reply(MOVE);
    expect(onResult).toHaveBeenCalledOnce();
    expect(onResult).toHaveBeenCalledWith({ kind: 'none' });
  });

  it('reuses one worker for consecutive solves', () => {
    solveMove(req, LIMIT, vi.fn());
    const worker = FakeWorker.live;
    worker.reply(MOVE);
    solveMove(req, LIMIT, vi.fn());
    expect(FakeWorker.live).toBe(worker);
    worker.reply(MOVE);
  });
});

// The A* runs in one blocking call, so a worker cannot read a "stop" message. Only `terminate` ends it.
describe('stopping a search', () => {
  it('ends the worker at the time limit, and the next solve gets a new one', () => {
    const onResult = vi.fn();
    solveMove(req, LIMIT, onResult);
    const slow = FakeWorker.live;
    vi.advanceTimersByTime(LIMIT);
    expect(onResult.mock.calls).toEqual([[{ kind: 'timeout' }]]);
    expect(slow.terminated).toBe(true);

    const next = vi.fn();
    solveMove(req, LIMIT, next);
    FakeWorker.live.reply(MOVE);
    expect(next).toHaveBeenCalledWith({ kind: 'move', move: MOVE });
  });

  it('does not time out after an answer', () => {
    const onResult = vi.fn();
    solveMove(req, LIMIT, onResult);
    FakeWorker.live.reply(MOVE);
    vi.advanceTimersByTime(LIMIT * 2);
    expect(onResult).toHaveBeenCalledOnce();
  });

  it('cancel ends the search and never calls back', () => {
    const onResult = vi.fn();
    const cancel = solveMove(req, LIMIT, onResult);
    const worker = FakeWorker.live;
    cancel();
    worker.reply(MOVE);
    vi.advanceTimersByTime(LIMIT * 2);
    expect(onResult).not.toHaveBeenCalled();
    expect(worker.terminated).toBe(true);
  });

  it('a late cancel does not stop a newer solve', () => {
    const cancelFirst = solveMove(req, LIMIT, vi.fn());
    FakeWorker.live.reply(MOVE);
    const second = vi.fn();
    solveMove(req, LIMIT, second);
    cancelFirst();
    FakeWorker.live.reply(MOVE);
    expect(second).toHaveBeenCalledWith({ kind: 'move', move: MOVE });
  });
});

describe('a search that spends its node budget', () => {
  it('is a limit and no verdict, and its worker ends because wasm keeps the memory', () => {
    const onResult = vi.fn();
    solveMove(req, LIMIT, onResult);
    const full = FakeWorker.live;
    full.reply('budget');
    expect(onResult.mock.calls).toEqual([[{ kind: 'timeout' }]]);
    expect(full.terminated).toBe(true);

    solveMove(req, LIMIT, vi.fn());
    expect(FakeWorker.live).not.toBe(full);
    FakeWorker.live.reply(MOVE);
  });
});

describe('a worker that fails', () => {
  it('reports a proven lost board as such from the main thread', () => {
    const onResult = vi.fn();
    const lost = {
      ...req,
      state: board(
        [
          ['ruby', 'sapphire'],
          ['sapphire', 'ruby'],
        ],
        2,
      ),
      hidden: [
        [false, false],
        [false, false],
      ],
    };
    solveMove(lost, LIMIT, onResult);
    FakeWorker.live.fail();
    expect(onResult.mock.calls).toEqual([[{ kind: 'none' }]]);
  });

  it('answers from the main thread, and the next solve tries a new worker', () => {
    const onResult = vi.fn();
    solveMove(req, LIMIT, onResult);
    const dead = FakeWorker.live;
    dead.fail();
    expect(onResult).toHaveBeenCalledOnce();
    expect(onResult.mock.calls[0]?.[0]).toMatchObject({ kind: 'move' });
    expect(dead.terminated).toBe(true);

    const next = vi.fn();
    solveMove(req, LIMIT, next);
    expect(FakeWorker.live).not.toBe(dead);
    FakeWorker.live.reply(MOVE);
    expect(next).toHaveBeenCalledWith({ kind: 'move', move: MOVE });
  });

  it('bounds the main-thread search, so a hard board cannot freeze the page', () => {
    // Level 188 needs far more nodes than the main thread may spend.
    const hard = getLevel(188);
    const onResult = vi.fn();
    solveMove(
      {
        state: hard.state,
        hidden: hard.hidden,
        overlays: { funnels: hard.funnels, ice: hard.ice },
        maxNodes: 200_000,
      },
      LIMIT,
      onResult,
    );
    FakeWorker.live.fail();
    // It gave up at the bound. That is not a verdict that the board has no move.
    expect(onResult.mock.calls).toEqual([[{ kind: 'timeout' }]]);
  });
});
