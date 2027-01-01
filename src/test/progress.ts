/** Fixtures for specs about saved progress. */
import type { Backup } from '../store/backup';
import { aggregateProgress, type CampaignStats } from '../store/progressStats';

/** The stats of a player with this saved progress. Without an argument, the player is new. */
export const statsOf = (progress: Partial<Backup> = {}): CampaignStats =>
  aggregateProgress({
    version: 1,
    current: 1,
    best: {},
    stars: {},
    randomHardBestStreak: 0,
    hintsUsed: 0,
    daily: {},
    ...progress,
  });

/** One past daily board, solved after its day, and nothing else. It gives no streak. */
export const ONE_DAILY_WIN: Partial<Backup> = {
  daily: { '2026-07-13': { stars: 2, moves: 30, late: true } },
};
