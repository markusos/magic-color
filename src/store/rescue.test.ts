/**
 * "Go Back" against an off-thread worker: the search for a position, and what a late or missing proof
 * does. The same action on the real core is in `gameStore.rescue.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { color } from '../test/board';
import { DEAD_END, playToDeadEnd } from '../test/deadEnd';
import { FakeWorker } from '../test/fakeWorker';
import { findWayBack, type Verdict } from './rescue';

vi.stubGlobal('Worker', FakeWorker);
const { useGameStore } = await import('./gameStore');
const { wasmHint } = await import('../game/coreWasm');

const store = () => useGameStore.getState();

describe('findWayBack', () => {
  /** An attempt whose last winnable position is `last`. The positions in `unknown` give no proof. */
  const attempt = (last: number, unknown: number[] = []) => {
    const probed: number[] = [];
    const probe = (index: number): Promise<Verdict> => {
      probed.push(index);
      return Promise.resolve(unknown.includes(index) ? 'unknown' : index <= last ? 'winnable' : 'lost');
    };
    return { probe, probed };
  };

  it('finds the last winnable position, wherever the mistake is', async () => {
    for (let pours = 2; pours <= 40; pours++) {
      for (let last = 0; last < pours; last++) {
        const { probe, probed } = attempt(last);
        const expected = last === 0 ? { kind: 'restart' } : { kind: 'position', index: last };
        expect(await findWayBack(pours, probe), `${pours} pours, mistake after ${last}`).toEqual(expected);
        expect(new Set(probed).size).toBe(probed.length);
        expect(probed.length).toBeLessThanOrEqual(11);
      }
    }
  });

  it('starts near the end, where the boards are small', async () => {
    const { probe, probed } = attempt(3);
    await findWayBack(30, probe);
    expect(probed.slice(0, 4)).toEqual([29, 27, 23, 15]);
  });

  it('never returns a position without a proof, and never restarts without one', async () => {
    const pours = 9;
    for (let last = 0; last < pours; last++) {
      for (let mask = 0; mask < 2 ** (pours - 1); mask++) {
        const unknown = Array.from({ length: pours - 1 }, (_, i) => i + 1).filter(
          (i) => mask & (1 << (i - 1)),
        );
        const result = await findWayBack(pours, attempt(last, unknown).probe);
        if (result.kind === 'position') {
          expect(result.index).toBeGreaterThan(0);
          expect(result.index).toBeLessThanOrEqual(last);
          expect(unknown).not.toContain(result.index);
        }
        if (result.kind === 'restart') {
          expect(last).toBe(0);
          expect(unknown).not.toContain(1);
        }
      }
    }
  });

  it('gives no answer when every position is unknown', async () => {
    const { probe } = attempt(5, [1, 2, 3, 4, 5, 6, 7]);
    expect(await findWayBack(8, probe)).toEqual({ kind: 'timeout' });
  });
});

/** What the player has, and what a search without an answer must leave alone. */
const attemptNow = () => {
  const { current, hidden, history, hiddenHistory, moves, undos, hintUsed, status, boardNonce } = store();
  return { current, hidden, history, hiddenHistory, moves, undos, hintUsed, status, boardNonce };
};

/** Let the search send its next question to the worker. */
const nextProbe = () => vi.advanceTimersByTimeAsync(0);

/** Answer each question of the search. */
async function answerAll(answer: (worker: FakeWorker) => void) {
  for (let i = 0; i < 20 && store().rescuing; i++) {
    await nextProbe();
    if (store().rescuing) answer(FakeWorker.live);
    await nextProbe();
  }
  expect(store().rescuing).toBe(false);
}

/** Answer as the real worker does. */
const fromCore = (worker: FakeWorker) => {
  const { state, overlays, maxNodes } = worker.lastRequest;
  const result = wasmHint(state, overlays, maxNodes);
  worker.reply(result?.kind === 'move' ? result.move : null);
};

describe('goBack', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }); // it measures its limit
    localStorage.clear();
    store().startOver();
    store().loadLevel(1);
    playToDeadEnd();
  });
  afterEach(() => vi.useRealTimers());

  it('goes to the last position that can be won', async () => {
    const { history } = store();
    store().goBack();
    expect(store().rescuing).toBe(true);
    await answerAll(fromCore);
    expect(store().current).toBe(history[DEAD_END.lastWinnable]);
    expect(store().status).toBe('playing');
    expect(store().rescueResult).toBe('found');
  });

  it('changes nothing when no position gives an answer', async () => {
    const before = attemptNow();
    store().goBack();
    await answerAll((worker) => worker.reply('budget'));
    expect(attemptNow()).toEqual(before);
    expect(store().current).toBe(before.current);
    expect(store().rescueResult).toBe('timeout');
  });

  it('does not restart when only the later positions are proven lost', async () => {
    const before = attemptNow();
    const firstPosition = store().history[1];
    store().goBack();
    await answerAll((worker) => worker.reply(worker.lastRequest.state === firstPosition ? 'budget' : null));
    expect(attemptNow()).toEqual(before);
    expect(store().rescueResult).toBe('timeout');
  });

  it('stops after 10 seconds, and lets the player ask again', async () => {
    const before = attemptNow();
    store().goBack();
    await nextProbe();
    const slow = FakeWorker.live;
    await vi.advanceTimersByTimeAsync(9_900);
    expect(store().rescuing).toBe(true);
    await vi.advanceTimersByTimeAsync(200);
    expect(store().rescuing).toBe(false);
    expect(slow.terminated).toBe(true);
    expect(attemptNow()).toEqual(before);
    expect(store().rescueResult).toBe('timeout');

    store().goBack();
    expect(store().rescueResult).toBeNull();
    await answerAll(fromCore);
    expect(store().rescueResult).toBe('found');
  });

  it('gives all positions together 10 seconds, not each one', async () => {
    const before = attemptNow();
    store().goBack();
    await nextProbe();
    await vi.advanceTimersByTimeAsync(6_000);
    FakeWorker.live.reply('budget');
    await vi.advanceTimersByTimeAsync(3_900); // the second position gives no answer
    expect(store().rescuing).toBe(true);
    await vi.advanceTimersByTimeAsync(200);
    expect(store().rescuing).toBe(false);
    expect(store().rescueResult).toBe('timeout');
    expect(attemptNow()).toEqual(before);
  });

  it('asks about each position with its own hidden cells, and with the funnels and the ice', async () => {
    const { history, current } = store();
    // A different cell is hidden at each position, so a wrong grid cannot pass.
    const hiddenHistory = history.map((state, i) =>
      state.bottles.map((bottle, tube) => bottle.map((_, cell) => tube === i && cell === 0)),
    );
    const funnels = current.bottles.map((_, tube) => (tube === 0 ? color('r') : null));
    const ice = current.bottles.map((bottle, tube) => bottle.map(() => (tube === 1 ? color('g') : null)));
    useGameStore.setState({ hiddenHistory, funnels, ice });

    const asked: number[] = [];
    store().goBack();
    await answerAll((worker) => {
      const { state, overlays } = worker.lastRequest;
      const index = history.indexOf(state);
      asked.push(index);
      expect(overlays).toEqual({ hidden: hiddenHistory[index], funnels, ice });
      worker.reply('budget');
    });
    expect(asked).toEqual([4, 2, 1]);
  });

  it('uses the position that it has proven when the time runs out', async () => {
    const { history } = store();
    store().goBack();
    await nextProbe();
    FakeWorker.live.reply(null); // position 4
    await nextProbe();
    fromCore(FakeWorker.live); // position 2
    await vi.advanceTimersByTimeAsync(11_000); // no answer for position 3
    expect(store().current).toBe(history[2]);
    expect(store().rescueResult).toBe('found');
  });

  it('ignores a second tap while it searches', async () => {
    store().goBack();
    await nextProbe();
    const posted = FakeWorker.all.flatMap((w) => w.posted).length;
    store().goBack();
    await nextProbe();
    expect(FakeWorker.all.flatMap((w) => w.posted)).toHaveLength(posted);
  });

  const takeovers: [string, () => void][] = [
    ['a restart', () => store().restart()],
    ['another level', () => store().loadLevel(2)],
    ['a live load', () => store().playRandom()],
    ['an undo', () => store().undo()],
    ['leaving the screen', () => store().cancelGoBack()],
  ];

  it.each(takeovers)('a late answer has no effect after %s', async (_label, takeOver) => {
    store().goBack();
    await nextProbe();
    const worker = FakeWorker.live;
    takeOver();
    expect(store().rescuing).toBe(false);
    expect(worker.terminated).toBe(true);
    const after = { ...attemptNow(), loading: store().loading };
    worker.reply(null);
    await vi.advanceTimersByTimeAsync(0);
    expect({ ...attemptNow(), loading: store().loading }).toEqual(after);
    expect(store().rescueResult).toBeNull();
  });

  // The last answer has arrived, but the store has not used it yet.
  it.each(takeovers)('a finished search has no effect after %s', async (_label, takeOver) => {
    store().goBack();
    await nextProbe();
    FakeWorker.live.reply(null); // position 4
    await nextProbe();
    fromCore(FakeWorker.live); // position 2
    await nextProbe();
    FakeWorker.live.reply(null); // position 3: the search is complete
    takeOver();
    const after = attemptNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(attemptNow()).toEqual(after);
    expect(store().rescueResult).toBeNull();
  });

  it('has no effect when the board changed by a path that did not cancel it', async () => {
    store().goBack();
    useGameStore.setState({ current: { ...store().current } });
    const before = attemptNow();
    await answerAll(fromCore);
    expect(attemptNow()).toEqual(before);
    expect(store().rescueResult).toBeNull();
  });

  it('ends with no message when another solve takes the worker', async () => {
    const { solveMove } = await import('./solverWorker');
    const before = attemptNow();
    store().goBack();
    await nextProbe();
    const cancel = solveMove(FakeWorker.live.lastRequest, 1000, () => {});
    expect(store().rescuing).toBe(false);
    expect(store().rescueResult).toBeNull();
    expect(attemptNow()).toEqual(before);
    cancel();
  });

  it('returns to a usable panel when a load that interrupted it fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    store().goBack();
    await nextProbe();
    const loader = await import('../game/levelLoader');
    const generate = vi.spyOn(loader, 'generateRandomLevel').mockImplementation(() => {
      throw new Error('no board');
    });
    store().playRandom();
    await vi.advanceTimersByTimeAsync(1000);
    expect(store().loadFailed).toBe(true);
    expect(store().status).toBe('deadlocked');
    expect(store().rescuing).toBe(false);
    generate.mockRestore();
    error.mockRestore();
  });
});
