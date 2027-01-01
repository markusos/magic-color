/** Deferred board loads that go wrong: an old load that lands late, and a generation that throws. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { board } from '../test/board';

const generator = vi.hoisted(() => ({ broken: false }));
vi.mock('../game/levelLoader', async (importOriginal) => {
  const real = await importOriginal<typeof import('../game/levelLoader')>();
  const orThrow =
    <A extends unknown[], R>(generate: (...args: A) => R) =>
    (...args: A): R => {
      if (generator.broken) throw new Error('live generation failed');
      return generate(...args);
    };
  return {
    ...real,
    generateDailyLevel: orThrow(real.generateDailyLevel),
    generateRandomLevel: orThrow(real.generateRandomLevel),
  };
});
const rules = vi.hoisted(() => ({ broken: false }));
vi.mock('./session', async (importOriginal) => {
  const real = await importOriginal<typeof import('./session')>();
  return {
    ...real,
    deriveStatus: (...args: Parameters<typeof real.deriveStatus>) => {
      if (rules.broken) throw new Error('the board could not be read');
      return real.deriveStatus(...args);
    },
  };
});
const { useGameStore } = await import('./gameStore');

const store = () => useGameStore.getState();
/** Wait until the deferred load has run (see `deferAfterPaint`). */
const flushLoad = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

/** Win the board in play with one pour, in the current mode. */
function win() {
  const bottles = board([['ruby', 'ruby', 'ruby'], ['ruby'], []], 4);
  useGameStore.setState({
    current: bottles,
    initial: bottles,
    hidden: [[false, false, false], [false], []],
    funnels: [null, null, null],
    ice: [[null, null, null], [null], []],
    selected: null,
    status: 'playing',
  });
  store().tapBottle(1);
  store().tapBottle(0);
  expect(store().status).toBe('won');
}

beforeEach(() => {
  generator.broken = false;
  rules.broken = false;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  localStorage.clear();
  store().startOver();
});

describe('a load that a newer one replaced', () => {
  it('does not replace a board that loaded at once', async () => {
    store().playDaily();
    store().loadLevel(2);
    const inPlay = store().current;
    await flushLoad();
    expect(store().mode).toBe('campaign');
    expect(store().level).toBe(2);
    expect(store().current).toBe(inPlay);
  });

  it('does not end the spinner of the newer load', async () => {
    store().playDaily();
    store().playRandom();
    await flushLoad();
    expect(store().mode).toBe('endless');
    expect(store().loading).toBe(false);
  });
});

describe('a generation that fails', () => {
  it('puts the board in play back, with the attempt intact', async () => {
    store().requestHint();
    const { from, to } = store().hint ?? { from: -1, to: -1 };
    store().tapBottle(from);
    store().tapBottle(to);
    const before = store();
    expect(before.moves).toHaveLength(1);

    generator.broken = true;
    store().playDaily();
    expect(store().loading).toBe(true);
    await flushLoad();

    expect(store().loading).toBe(false);
    expect(store().loadFailed).toBe(true);
    expect(store().mode).toBe('campaign');
    expect(store().current).toBe(before.current);
    expect(store().moves).toEqual(before.moves);
    expect(store().hintUsed).toBe(true); // a failed load must not launder the star cap
    store().undo(); // and the board still plays
    expect(store().moves).toHaveLength(0);
  });

  it('returns to the win panel, so the player can ask for the next board again', async () => {
    store().playRandom();
    await flushLoad();
    win();
    expect(store().endlessStreak).toBe(1);

    generator.broken = true;
    store().nextLevel();
    await flushLoad();
    expect(store().status).toBe('won');
    expect(store().endlessStreak).toBe(1);
    expect(store().loadFailed).toBe(true);

    generator.broken = false;
    store().nextLevel();
    expect(store().loadFailed).toBe(false);
    await flushLoad();
    expect(store().loading).toBe(false);
    expect(store().status).toBe('playing');
    expect(store().endlessStreak).toBe(1);
  });

  it('keeps the last real board when a second load replaces the failing one', async () => {
    const before = store().current;
    generator.broken = true;
    store().playDaily();
    store().playRandom();
    await flushLoad();
    expect(store().loading).toBe(false);
    expect(store().mode).toBe('campaign');
    expect(store().current).toBe(before);
  });

  it('also puts the board back when the new one fails at install', async () => {
    const before = store().current;
    store().playDaily();
    rules.broken = true;
    await flushLoad();
    expect(store().loading).toBe(false);
    expect(store().loadFailed).toBe(true);
    expect(store().mode).toBe('campaign');
    expect(store().current).toBe(before);
  });

  it('lets the player dismiss the notice', async () => {
    generator.broken = true;
    store().playDaily();
    await flushLoad();
    store().dismissLoadFailed();
    expect(store().loadFailed).toBe(false);
  });
});

describe('nextLevel', () => {
  it('advances one level for a double tap', () => {
    win();
    store().nextLevel();
    store().nextLevel();
    expect(store().level).toBe(2);
  });

  it('does nothing while the board is in play', async () => {
    store().nextLevel();
    expect(store().level).toBe(1);

    store().playRandom();
    await flushLoad();
    const inPlay = store().current;
    store().nextLevel();
    expect(store().loading).toBe(false);
    expect(store().current).toBe(inPlay);
  });
});
