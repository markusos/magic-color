import { createHash } from 'node:crypto';
import { describe, it, expect, afterEach } from 'vitest';
import {
  configureLiveGenerator,
  DEFAULT_LIVE_CONFIG,
  generateDailyLevel,
  generateRandomLevel,
  getLevel,
  resetLiveGenerator,
  TEST_LIVE_CONFIG,
} from './levelLoader';

/** A board's identity for comparison — the tube contents (palette is recolored later, in the store). */
const fingerprint = (level: ReturnType<typeof generateDailyLevel>) => JSON.stringify(level.state.bottles);

describe('generateDailyLevel', () => {
  // The live cache memoizes by key; clear it so each spec exercises a real generation.
  afterEach(() => resetLiveGenerator());

  it('is deterministic: the same date yields the same board', () => {
    const a = generateDailyLevel('2026-06-24');
    resetLiveGenerator();
    const b = generateDailyLevel('2026-06-24');
    expect(fingerprint(a)).toBe(fingerprint(b));
  });

  it('different dates yield different boards', () => {
    const a = generateDailyLevel('2026-06-24');
    const b = generateDailyLevel('2026-06-25');
    expect(fingerprint(a)).not.toBe(fingerprint(b));
  });

  it('carries the full mechanic set (a daily showcases every mechanic)', () => {
    const level = generateDailyLevel('2026-06-24');
    expect([...level.mechanics].sort()).toEqual(['funnel', 'hidden', 'ice']);
  });

  it('memoizes within a key (the second call returns the cached board)', () => {
    const a = generateDailyLevel('2026-07-01');
    const b = generateDailyLevel('2026-07-01');
    expect(a).toBe(b);
  });
});

// Players can play each past date, and all players get the same board. So these boards must never change.
// A failure here means that the recipe, its budget or the generator changed the boards of old dates. Do
// not record new values to make it pass: keep the old recipe for the dates that exist.
describe('the board of a date is fixed', () => {
  afterEach(() => configureLiveGenerator(TEST_LIVE_CONFIG));

  /** The tubes, the overlays and the star limits, as one short text. */
  const boardHash = ({ state, hidden, funnels, ice, optimal, twoStarMax }: ReturnType<typeof getLevel>) =>
    createHash('sha256')
      .update(JSON.stringify([state.bottles, hidden, funnels, ice, optimal, twoStarMax]))
      .digest('hex')
      .slice(0, 16);

  // One date for each of the eight shapes: colors, tubes, capacity.
  it.each([
    ['2026-06-24', [11, 15, 4], 'hard', '0a06b1002f15e3c6'],
    ['2026-06-25', [7, 10, 4], 'normal', 'b5b7d7b84635930d'],
    ['2026-06-26', [3, 5, 6], 'hard', '7e0ae666bfc7d421'],
    ['2026-06-27', [12, 15, 4], 'hard', 'e71a3070aa4c3ade'],
    ['2026-06-29', [4, 5, 10], 'normal', '6275326a9c7ff308'],
    ['2026-07-08', [4, 5, 6], 'hard', '6227f30b0ed267b0'],
    ['2026-07-10', [8, 10, 4], 'hard', '40ccb64483fcf4f8'],
    ['2026-07-23', [4, 5, 8], 'normal', 'ec52f3a5aee4fa30'],
  ])('%s', (key, shape, phase, hash) => {
    configureLiveGenerator(DEFAULT_LIVE_CONFIG); // the budget of the app is part of the recipe
    const level = generateDailyLevel(key);
    expect([level.colors, level.bottles, level.capacity]).toEqual(shape);
    expect(level.phase).toBe(phase);
    expect(boardHash(level)).toBe(hash);
  });
});

describe('generateRandomLevel', () => {
  // A seed names one board for good. Another number in TOGGLE_STREAMS changes the mechanics below.
  it.each([
    [2, []],
    [5, ['hidden']],
    [7, ['funnel']],
    [16, ['hidden', 'ice']],
    [18, ['funnel', 'ice']],
  ])('gives seed %i its fixed mechanics', (seed, mechanics) => {
    expect(generateRandomLevel(seed).mechanics).toEqual(mechanics);
  });
});

describe('live provenance', () => {
  afterEach(() => resetLiveGenerator());

  it('attaches the chosen board metrics to a random board', () => {
    const lp = generateRandomLevel(12345).liveProvenance;
    expect(lp).toBeDefined();
    expect(typeof lp!.score).toBe('number');
    expect(typeof lp!.targetPercentile).toBe('number');
    expect(typeof lp!.family).toBe('string');
    // Live boards use the proxy optimal, never the exact A*.
    expect(lp!.metrics.optimalExact).toBe(false);
    expect(lp!.metrics.colors).toBeGreaterThan(0);
  });

  it('attaches metrics to the daily board too', () => {
    expect(generateDailyLevel('2026-06-24').liveProvenance).toBeDefined();
  });

  it('leaves it undefined for a baked level (its provenance is committed separately)', () => {
    expect(getLevel(1).liveProvenance).toBeUndefined();
  });
});
