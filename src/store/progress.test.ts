import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  clearProgress,
  loadProgress,
  mergeProgress,
  parseProgress,
  reconcileProgress,
  recordDaily,
  recordHint,
  recordRandomHardStreak,
  recordResult,
  saveProgress,
  type Progress,
} from './progress';
import type { DailyRecord } from '../game/daily';
import type { Stars } from '../game/stars';

const base = (over: Partial<Progress> = {}): Progress => ({
  version: 1,
  current: 1,
  best: {},
  stars: {},
  randomHardBestStreak: 0,
  hintsUsed: 0,
  daily: {},
  epoch: 0,
  ...over,
});

describe('progress persistence', () => {
  beforeEach(() => localStorage.clear());

  it('returns fresh defaults when nothing is stored', () => {
    expect(loadProgress()).toEqual({
      version: 1,
      current: 1,
      best: {},
      stars: {},
      randomHardBestStreak: 0,
      hintsUsed: 0,
      daily: {},
      epoch: 0,
    });
  });

  it('round-trips through localStorage', () => {
    saveProgress(
      base({ current: 7, best: { 3: 18 }, stars: { 3: 2 }, randomHardBestStreak: 4, hintsUsed: 9 }),
    );
    expect(loadProgress()).toEqual({
      version: 1,
      current: 7,
      best: { 3: 18 },
      stars: { 3: 2 },
      randomHardBestStreak: 4,
      hintsUsed: 9,
      daily: {},
      epoch: 0,
    });
  });

  it('defaults the random-hard streak, hint count, and daily map for older saves that lack them', () => {
    localStorage.setItem('magic-color:v1', JSON.stringify({ version: 1, current: 5, best: {}, stars: {} }));
    expect(loadProgress().randomHardBestStreak).toBe(0);
    expect(loadProgress().hintsUsed).toBe(0);
    expect(loadProgress().daily).toEqual({});
    expect(loadProgress().epoch).toBe(0);
  });

  it('drops malformed best and star entries, so a merge never compares garbage', () => {
    localStorage.setItem(
      'magic-color:v1',
      JSON.stringify({ version: 1, current: 3, best: { 1: 9, 2: 'x' }, stars: { 1: 7, 2: null } }),
    );
    expect(loadProgress().best).toEqual({ 1: 9 });
    expect(loadProgress().stars).toEqual({ 1: 3 });
  });

  it('round-trips and sanitizes the daily map (dropping malformed entries)', () => {
    const daily: Progress['daily'] = {
      '2026-06-24': { stars: 2, moves: 14, late: false },
      '2026-06-25': { stars: 3, moves: 9, late: true },
    };
    saveProgress(base({ daily }));
    expect(loadProgress().daily).toEqual(daily);

    localStorage.setItem(
      'magic-color:v1',
      JSON.stringify({
        version: 1,
        current: 1,
        best: {},
        stars: {},
        daily: { good: { stars: 3, moves: 5 }, bad: { stars: 'x' }, alsoBad: 7 },
      }),
    );
    expect(loadProgress().daily).toEqual({ good: { stars: 3, moves: 5, late: false } });
  });

  it('accepts only whole levels from 1, and only finite numbers', () => {
    const read = parseProgress(
      '{"version":1,"current":1e999,"best":{"5":9,"2.5":9,"0":9,"-3":9,"x":9,"6":1e999},' +
        '"stars":{"5":3,"2.5":3},"hintsUsed":1e999,"epoch":1e999,' +
        '"daily":{"2026-06-24":{"stars":3,"moves":1e999}}}',
    );
    expect(read).toEqual(base({ best: { 5: 9 }, stars: { 5: 3 } }));
  });

  // The build targets Safari 15.0 and Chrome 89, and nothing polyfills newer functions.
  it('merges in a browser without Object.hasOwn', () => {
    const original = Object.getOwnPropertyDescriptor(Object, 'hasOwn');
    Reflect.deleteProperty(Object, 'hasOwn');
    try {
      expect(mergeProgress(base({ best: { 1: 9 } }), base({ best: { 1: 7 } })).best).toEqual({ 1: 7 });
    } finally {
      if (original) Object.defineProperty(Object, 'hasOwn', original);
    }
  });

  it('tallies hints immutably', () => {
    const start = base({ hintsUsed: 2 });
    expect(recordHint(start).hintsUsed).toBe(3);
    expect(start.hintsUsed).toBe(2); // input unchanged
  });

  it('keeps the longest random-hard streak only', () => {
    expect(recordRandomHardStreak(base({ randomHardBestStreak: 3 }), 5).randomHardBestStreak).toBe(5);
    expect(recordRandomHardStreak(base({ randomHardBestStreak: 6 }), 4).randomHardBestStreak).toBe(6);
  });

  it('falls back to defaults on a version mismatch or garbage', () => {
    localStorage.setItem('magic-color:v1', JSON.stringify({ version: 99, current: 5 }));
    expect(loadProgress().current).toBe(1);
    localStorage.setItem('magic-color:v1', 'not json');
    expect(loadProgress().current).toBe(1);
  });

  it('clamps a bogus current level to at least 1', () => {
    saveProgress(base({ current: -4 }));
    expect(loadProgress().current).toBe(1);
  });

  describe('recordResult', () => {
    it('keeps the fewest moves and the most stars', () => {
      const first = recordResult(base(), 2, 20, 2);
      expect(first.best[2]).toBe(20);
      expect(first.stars[2]).toBe(2);

      const worse = recordResult(first, 2, 25, 1); // more moves, fewer stars — unchanged
      expect(worse.best[2]).toBe(20);
      expect(worse.stars[2]).toBe(2);

      const better = recordResult(first, 2, 16, 3); // fewer moves, more stars — improved
      expect(better.best[2]).toBe(16);
      expect(better.stars[2]).toBe(3);
    });

    it('does not mutate the input', () => {
      const start = base();
      recordResult(start, 1, 5, 3);
      expect(start.best[1]).toBeUndefined();
      expect(start.stars[1]).toBeUndefined();
    });
  });

  it.each([undefined, null, 0, 1, 'true', {}])('reads a daily result with late: %j as on time', (late) => {
    const daily = { '2026-06-24': { stars: 2, moves: 14, late } };
    localStorage.setItem('magic-color:v1', JSON.stringify({ version: 1, current: 1, daily }));
    expect(loadProgress().daily).toEqual({ '2026-06-24': { stars: 2, moves: 14, late: false } });
  });

  describe('recordDaily', () => {
    const key = '2026-06-24';
    const onTime = (stars: Stars, moves: number): DailyRecord => ({ stars, moves, late: false });
    const late = (stars: Stars, moves: number): DailyRecord => ({ stars, moves, late: true });

    it('records the first result for a day', () => {
      expect(recordDaily(base(), key, onTime(2, 14)).daily[key]).toEqual(onTime(2, 14));
      expect(recordDaily(base(), key, late(2, 14)).daily[key]).toEqual(late(2, 14));
    });

    it('keeps a better result (more stars, or fewer moves at equal stars)', () => {
      const first = recordDaily(base(), key, onTime(2, 14));
      expect(recordDaily(first, key, onTime(3, 20)).daily[key]).toEqual(onTime(3, 20)); // more stars
      expect(recordDaily(first, key, onTime(2, 10)).daily[key]).toEqual(onTime(2, 10)); // fewer moves
    });

    it('ignores a worse result', () => {
      const first = recordDaily(base(), key, onTime(3, 12));
      expect(recordDaily(first, key, onTime(1, 8))).toBe(first); // fewer stars
      expect(recordDaily(first, key, onTime(3, 20))).toBe(first); // more moves
    });

    it('a late replay can improve the result, but never makes the day late', () => {
      const first = recordDaily(base(), key, onTime(2, 14));
      expect(recordDaily(first, key, late(3, 20)).daily[key]).toEqual(onTime(3, 20));
      expect(recordDaily(first, key, late(1, 8))).toBe(first);
    });

    it('does not mutate the input', () => {
      const start = base();
      recordDaily(start, key, onTime(3, 5));
      expect(start.daily[key]).toBeUndefined();
    });
  });

  it('clears stored progress', () => {
    saveProgress(base({ current: 9 }));
    clearProgress();
    expect(loadProgress().current).toBe(1);
  });

  // The next write replaces the blob, so the original must be somewhere else by then.
  describe('a blob that this version cannot read', () => {
    const KEY = 'magic-color:v1';
    const backups = () =>
      Object.keys(localStorage)
        .filter((key) => key.startsWith('magic-color:v1:'))
        .map((key) => localStorage.getItem(key));

    it.each([
      ['a newer version', JSON.stringify({ version: 2, current: 80 })],
      ['a truncated write', '{"version":1,"current":80,"best":{"1":'],
      ['a wrong shape', JSON.stringify({ version: 1, best: { 1: 9 } })],
      ['JSON null', 'null'],
    ])('keeps a copy of %s before a write replaces it', (_label, raw) => {
      localStorage.setItem(KEY, raw);
      saveProgress(loadProgress());
      expect(loadProgress().current).toBe(1);
      expect(backups()).toEqual([raw]);
    });

    it('keeps the first copy and the latest copy', () => {
      for (const raw of ['first', 'second', 'third', 'third']) {
        localStorage.setItem(KEY, raw);
        saveProgress(loadProgress());
      }
      expect(backups().sort()).toEqual(['first', 'third']);
    });

    it('leaves the original in place while the copy cannot be written', () => {
      localStorage.setItem(KEY, 'the only copy');
      const real = globalThis.localStorage;
      const full: Partial<Storage> = {
        getItem: (key) => real.getItem(key),
        setItem: (key, value) => {
          if (key !== KEY) throw new DOMException('full', 'QuotaExceededError');
          real.setItem(key, value);
        },
      };
      vi.stubGlobal('localStorage', full);
      try {
        saveProgress(base({ current: 2 }));
      } finally {
        vi.unstubAllGlobals();
      }
      expect(localStorage.getItem(KEY)).toBe('the only copy');
    });

    it('makes no copy of a readable blob', () => {
      saveProgress(base({ current: 4 }));
      saveProgress(base({ current: 5 }));
      expect(backups()).toEqual([]);
    });

    it('clearProgress removes the copies too', () => {
      localStorage.setItem(KEY, 'not json');
      saveProgress(loadProgress());
      expect(backups()).toHaveLength(1);
      clearProgress();
      expect(localStorage.length).toBe(0);
    });
  });

  it('parseProgress returns null for text it cannot read', () => {
    expect(parseProgress('not json')).toBeNull();
    expect(parseProgress(JSON.stringify({ version: 99, current: 2 }))).toBeNull();
    expect(parseProgress(JSON.stringify(base({ current: 6 })))?.current).toBe(6);
  });
});

describe('mergeProgress', () => {
  const day1 = '2026-06-23';
  const day2 = '2026-06-24';
  const a = base({
    current: 9,
    best: { 1: 10, 2: 20 },
    stars: { 1: 3, 2: 1 },
    randomHardBestStreak: 2,
    hintsUsed: 7,
    daily: { [day1]: { stars: 2, moves: 14, late: false } },
  });
  const b = base({
    current: 4,
    best: { 2: 15, 3: 30 },
    stars: { 1: 2, 2: 2, 3: 1 },
    randomHardBestStreak: 5,
    hintsUsed: 4,
    daily: {
      [day1]: { stars: 2, moves: 11, late: true },
      [day2]: { stars: 1, moves: 30, late: true },
    },
  });
  const merged = base({
    current: 9,
    best: { 1: 10, 2: 15, 3: 30 },
    stars: { 1: 3, 2: 2, 3: 1 },
    randomHardBestStreak: 5,
    hintsUsed: 7, // the larger count: a sum would count shared hints twice
    daily: {
      [day1]: { stars: 2, moves: 11, late: false },
      [day2]: { stars: 1, moves: 30, late: true },
    },
  });

  it('keeps the best of each field, in either order', () => {
    expect(mergeProgress(a, b)).toEqual(merged);
    expect(mergeProgress(b, a)).toEqual(merged);
  });

  it('changes nothing when it repeats', () => {
    expect(mergeProgress(merged, a)).toEqual(merged);
    expect(mergeProgress(merged, merged)).toEqual(merged);
  });

  it('does not mutate its inputs', () => {
    const before = structuredClone([a, b]);
    mergeProgress(a, b);
    expect([a, b]).toEqual(before);
  });
});

describe('reconcileProgress', () => {
  const old = base({ current: 50, best: { 49: 12 }, hintsUsed: 8 });
  const restarted = base({ current: 2, epoch: 1_700_000_000_000 });

  it('merges two copies of the same run', () => {
    expect(reconcileProgress(old, base({ current: 51 })).current).toBe(51);
  });

  it('keeps only the newer run after a Start Over, in either order', () => {
    expect(reconcileProgress(old, restarted)).toEqual(restarted);
    expect(reconcileProgress(restarted, old)).toEqual(restarted);
  });
});
