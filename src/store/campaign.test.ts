import { describe, it, expect, beforeEach } from 'vitest';
import { createCampaign } from './campaign';
import { BAKED_LEVEL_COUNT } from '../game/levelLoader';

beforeEach(() => {
  localStorage.clear();
});

describe('createCampaign', () => {
  it('starts a fresh player at level 1 with no records', () => {
    const c = createCampaign();
    expect(c.furthest).toBe(1);
    expect(c.levelStars).toEqual({});
    expect(c.recordFor(1)).toEqual({ best: null, bestStars: null });
  });

  it('reach raises the frontier but never lowers it', () => {
    const c = createCampaign();
    c.reach(5);
    expect(c.furthest).toBe(5);
    c.reach(3); // replaying an earlier level must not demote
    expect(c.furthest).toBe(5);
  });

  it('complete keeps the fewest moves and the most stars', () => {
    const c = createCampaign();
    expect(c.complete(2, 10, 2)).toEqual({ best: 10, bestStars: 2 });
    // A worse attempt does not overwrite the record.
    expect(c.complete(2, 14, 1)).toEqual({ best: 10, bestStars: 2 });
    // A better attempt does.
    expect(c.complete(2, 8, 3)).toEqual({ best: 8, bestStars: 3 });
    expect(c.levelStars).toEqual({ 2: 3 });
  });

  it('persists across instances via localStorage', () => {
    const a = createCampaign();
    a.reach(4);
    a.complete(4, 7, 3);
    const b = createCampaign(); // a new service reads the same storage
    expect(b.furthest).toBe(5); // the win on level 4 unlocked level 5
    expect(b.recordFor(4)).toEqual({ best: 7, bestStars: 3 });
  });

  it('unlockTo clamps to 1..max and only raises the frontier', () => {
    const c = createCampaign();
    c.unlockTo(30, BAKED_LEVEL_COUNT);
    expect(c.furthest).toBe(30);
    c.unlockTo(5000, BAKED_LEVEL_COUNT); // above max -> clamped
    expect(c.furthest).toBe(BAKED_LEVEL_COUNT);
    c.unlockTo(2, BAKED_LEVEL_COUNT); // below current frontier -> no demotion
    expect(c.furthest).toBe(BAKED_LEVEL_COUNT);
  });

  it('furthest never exceeds the baked campaign, even for a legacy save past it', () => {
    const a = createCampaign();
    a.reach(999); // a legacy save that advanced into the old endless tail
    expect(a.furthest).toBe(BAKED_LEVEL_COUNT);
  });

  it('campaignComplete flips once the last baked level is completed', () => {
    const c = createCampaign();
    expect(c.campaignComplete).toBe(false);
    c.complete(BAKED_LEVEL_COUNT, 20, 2);
    expect(c.campaignComplete).toBe(true);
  });

  it('admin unlock to the last level opens Play Random; a partial unlock does not', () => {
    const c = createCampaign();
    c.unlockTo(BAKED_LEVEL_COUNT - 1, BAKED_LEVEL_COUNT); // partial -> random still locked
    expect(c.campaignComplete).toBe(false);
    c.unlockTo(BAKED_LEVEL_COUNT, BAKED_LEVEL_COUNT); // full -> random unlocked
    expect(c.campaignComplete).toBe(true);
  });

  it('admin random unlock survives a reload (persisted)', () => {
    createCampaign().unlockTo(BAKED_LEVEL_COUNT, BAKED_LEVEL_COUNT);
    expect(createCampaign().campaignComplete).toBe(true);
  });

  it('admin random unlock re-arms when a later chapter raises the level count', () => {
    // The admin unlock forges a completion of *its* last level, not a standalone flag. If a future
    // chapter grows BAKED_LEVEL_COUNT past it (simulated here with a smaller `max`), campaignComplete
    // falls back to false — the campaign resumes into the new levels, just as for organic finishers.
    const c = createCampaign();
    c.unlockTo(5, 5); // as if the campaign were only 5 levels long today
    expect(c.campaignComplete).toBe(false); // best[BAKED_LEVEL_COUNT] still absent
  });

  it('a genuine win still overrides the worst-case score the admin unlock recorded', () => {
    const c = createCampaign();
    c.unlockTo(BAKED_LEVEL_COUNT, BAKED_LEVEL_COUNT);
    c.complete(BAKED_LEVEL_COUNT, 12, 3);
    expect(c.recordFor(BAKED_LEVEL_COUNT).best).toBe(12);
  });

  it('reset wipes progress back to level 1', () => {
    const c = createCampaign();
    c.reach(9);
    c.complete(9, 3, 3);
    c.reset();
    expect(c.furthest).toBe(1);
    expect(c.levelStars).toEqual({});
    expect(c.recordFor(9)).toEqual({ best: null, bestStars: null });
  });

  describe('daily challenge', () => {
    it('records a daily result, keeps the best, and exposes it', () => {
      const c = createCampaign();
      expect(c.dailyResult('2026-06-24')).toBeNull();
      expect(c.recordDaily('2026-06-24', { stars: 2, moves: 14, late: false })).toEqual({
        stars: 2,
        moves: 14,
        late: false,
      });
      // A better attempt improves it; a worse one doesn't.
      expect(c.recordDaily('2026-06-24', { stars: 3, moves: 20, late: false })).toEqual({
        stars: 3,
        moves: 20,
        late: false,
      });
      expect(c.recordDaily('2026-06-24', { stars: 1, moves: 5, late: false })).toEqual({
        stars: 3,
        moves: 20,
        late: false,
      });
      expect(c.dailyResult('2026-06-24')).toEqual({ stars: 3, moves: 20, late: false });
    });

    it('computes the consecutive-day streak and persists daily results', () => {
      const c = createCampaign();
      c.recordDaily('2026-06-22', { stars: 3, moves: 10, late: false });
      c.recordDaily('2026-06-23', { stars: 2, moves: 12, late: false });
      c.recordDaily('2026-06-24', { stars: 1, moves: 18, late: false });
      expect(c.dailyStreak('2026-06-24')).toBe(3);

      // Survives a reload.
      const reloaded = createCampaign();
      expect(reloaded.dailyResult('2026-06-23')).toEqual({ stars: 2, moves: 12, late: false });
      expect(reloaded.dailyStreak('2026-06-24')).toBe(3);
    });
  });

  describe('a late daily', () => {
    const late = { stars: 3, moves: 10, late: true } as const;

    it('fills no gap in the streak, also after a reload', () => {
      const c = createCampaign();
      c.recordDaily('2026-06-22', { stars: 3, moves: 10, late: false });
      c.recordDaily('2026-06-24', { stars: 3, moves: 10, late: false });
      expect(c.recordDaily('2026-06-23', late)).toEqual(late);
      expect(c.dailyStreak('2026-06-24')).toBe(1);

      const reloaded = createCampaign();
      expect(reloaded.dailyResult('2026-06-23')).toEqual(late);
      expect(reloaded.dailyStreak('2026-06-24')).toBe(1);
    });

    it('keeps the streak of a save from before late results', () => {
      const daily = Object.fromEntries(
        ['2026-06-22', '2026-06-23', '2026-06-24'].map((key) => [key, { stars: 2, moves: 14 }]),
      );
      localStorage.setItem('magic-color:v1', JSON.stringify({ version: 1, current: 3, daily }));
      const c = createCampaign();
      expect(c.dailyStreak('2026-06-24')).toBe(3);
      c.recordDaily('2026-06-23', late); // better, and later than its day
      expect(createCampaign().dailyStreak('2026-06-24')).toBe(3);
      expect(createCampaign().dailyResult('2026-06-23')).toEqual({ ...late, late: false });
    });
  });

  describe('unlocking', () => {
    it('a win unlocks the next level at once, and keeps it after a reload', () => {
      const c = createCampaign();
      c.complete(1, 10, 3);
      expect(c.furthest).toBe(2);
      expect(createCampaign().furthest).toBe(2);
    });

    it('a win on an early level does not lower the frontier', () => {
      const c = createCampaign();
      c.reach(9);
      c.complete(3, 10, 3);
      expect(c.furthest).toBe(9);
    });

    it('a win on the last level stays on the last level', () => {
      const c = createCampaign();
      c.complete(BAKED_LEVEL_COUNT, 10, 3);
      expect(c.furthest).toBe(BAKED_LEVEL_COUNT);
    });

    it('a result past the last baked level unlocks nothing', () => {
      localStorage.setItem(
        'magic-color:v1',
        JSON.stringify({ version: 1, current: 3, best: { 2: 9, [BAKED_LEVEL_COUNT + 1]: 9 }, stars: {} }),
      );
      expect(createCampaign().furthest).toBe(3);
    });

    it('heals a save that lost its unlock', () => {
      localStorage.setItem(
        'magic-color:v1',
        JSON.stringify({ version: 1, current: 12, best: { 11: 20, 12: 25 }, stars: { 11: 2, 12: 3 } }),
      );
      const c = createCampaign();
      expect(c.furthest).toBe(13);
      expect(c.stats().current).toBe(13);
    });
  });

  // Each service below stands for one open tab. They share storage and keep separate memory.
  describe('two open tabs', () => {
    it('a write keeps what the other tab recorded', () => {
      const stale = createCampaign();
      const other = createCampaign();
      other.complete(1, 9, 3);
      other.complete(2, 12, 2);
      other.recordDaily('2026-06-24', { stars: 3, moves: 10, late: false });
      other.recordRandomHard(6);

      stale.complete(1, 14, 1);

      const reloaded = createCampaign();
      expect(reloaded.furthest).toBe(3);
      expect(reloaded.recordFor(1)).toEqual({ best: 9, bestStars: 3 });
      expect(reloaded.recordFor(2)).toEqual({ best: 12, bestStars: 2 });
      expect(reloaded.dailyResult('2026-06-24')).toEqual({ stars: 3, moves: 10, late: false });
      expect(reloaded.randomHardBestStreak).toBe(6);
    });

    it('counts each hint once', () => {
      const a = createCampaign();
      const b = createCampaign();
      a.recordHint();
      b.recordHint();
      b.recordHint();
      a.recordHint();
      expect(createCampaign().stats().hintsUsed).toBe(4);
    });

    it('a stale tab cannot bring wiped progress back', () => {
      const stale = createCampaign();
      stale.complete(49, 20, 3);
      stale.recordHint();
      const other = createCampaign();
      other.reset();

      stale.complete(50, 20, 3); // the win belongs to the wiped run
      stale.recordHint();
      stale.reach(51);

      const reloaded = createCampaign();
      expect(reloaded.furthest).toBe(1);
      expect(reloaded.levelStars).toEqual({});
      expect(stale.furthest).toBe(1);
    });

    it('a tab that only holds old progress in memory cannot overwrite the new run', () => {
      const other = createCampaign();
      const stale = createCampaign();
      stale.reach(30);
      other.reset();
      other.complete(1, 9, 3);
      stale.recordRandomHard(4);
      expect(createCampaign().furthest).toBe(2);
    });
  });
});
