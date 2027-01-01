/**
 * The campaign progress service: the single owner of the player's persisted progress. It reads and
 * writes that progress through `progress.ts`. The game store consults it for per-level records
 * and tells it when the player reaches or completes a level; the store never writes
 * progress itself.
 *
 * Pure progress *shaping* (load/parse/merge) lives in `progress.ts`; this adds the small stateful
 * layer on top — holding the current blob in memory and persisting it on every change — so the
 * store can stay focused on board play.
 *
 * Several tabs can be open at once, each with its own copy in memory. So every change first reads what
 * is stored and combines it with this tab's copy, and the service reports a change that another tab made
 * (see {@link ExternalChange}).
 */
import { type Backup, encodeBackup } from './backup';
import {
  loadProgress,
  mergeProgress,
  PROGRESS_KEY,
  reconcileProgress,
  recordDaily,
  recordHint,
  recordRandomHardStreak,
  recordResult,
  saveProgress,
  startNewRun,
  type Progress,
} from './progress';
import { aggregateProgress, type CampaignStats } from './progressStats';
import { BAKED_LEVEL_COUNT } from '../game/levelLoader';
import { type DailyRecord, dailyStreak } from '../game/daily';
import type { Stars } from '../game/stars';

/** A player's saved result for a single level. */
export interface LevelRecord {
  /** Fewest moves used to solve it, or null if never solved. */
  best: number | null;
  /** Best star rating earned, or null if never solved. */
  bestStars: Stars | null;
}

export interface Campaign {
  /**
   * The unlock frontier — the highest level reached, clamped to the baked campaign (the level
   * selector lists 1..furthest). The campaign no longer extends past the baked levels; once they're
   * all cleared, play continues in the random mode (see `campaignComplete`).
   */
  readonly furthest: number;
  /** Whether the player has completed the last baked campaign level (unlocks the random mode). */
  readonly campaignComplete: boolean;
  /** Best star rating per reached level, for the level selector. */
  readonly levelStars: Record<number, Stars>;
  /** Longest win streak in the endless "Random Hard" mode. */
  readonly randomHardBestStreak: number;
  /**
   * The run that the board in this tab belongs to (see `Progress.epoch`). After a "Start Over" in another
   * tab it stays the old run until this tab has started over too.
   */
  readonly epoch: number;
  /** Whether the last change reached the storage. Until then, only this page knows it. */
  readonly stored: boolean;
  /**
   * Take in what other tabs wrote, without a message to the owner. False when one of them started over: the
   * board in this tab is then out of date, and the owner hears of it after the current task.
   */
  refresh: () => boolean;
  /** The player's saved record for a level. */
  recordFor: (level: number) => LevelRecord;
  /** Read-only aggregate of all saved progress, for the stats screen. */
  stats: () => CampaignStats;
  /** All saved progress as a backup code. */
  backupCode: () => string;
  /** Mark a level as reached (raises the frontier, never lowers it) and persist. */
  reach: (level: number) => void;
  /**
   * Record a completed level's result (keeps the best moves/stars), unlock the next baked level, and
   * persist both in one write.
   */
  complete: (level: number, moves: number, stars: Stars) => LevelRecord;
  /** Record a random-hard win streak (keeps the longest seen) and persist; returns the best. */
  recordRandomHard: (streak: number) => number;
  /** Tally one hint taken and persist. */
  recordHint: () => void;
  /** All stored daily results, by UTC date. */
  readonly dailyResults: Record<string, DailyRecord>;
  /** The player's stored daily result for `key` (UTC date), or null if not yet solved. */
  dailyResult: (key: string) => DailyRecord | null;
  /** Current daily-challenge streak as of `today` (consecutive days solved on time, ending at today). */
  dailyStreak: (today: string) => number;
  /**
   * Record a daily result for `key` (keeps the best) and persist. Returns the stored best, or null when
   * another tab started over and the result was dropped (see `update` in {@link createCampaign}).
   */
  recordDaily: (key: string, result: DailyRecord) => DailyRecord | null;
  /**
   * Raise the frontier toward `level` (clamped to 1..`max`) for the admin unlock; persist.
   * Unlocking to `max` also flips `campaignComplete`, opening "Play Random".
   */
  unlockTo: (level: number, max: number) => void;
  /**
   * Add a backup to the progress and persist. It raises records and adds missing ones. It never lowers or
   * removes one, and this device stays in its own run.
   */
  restore: (backup: Backup) => WriteOutcome;
  /** Wipe all saved progress and reset to level 1. Other open tabs drop their copy. */
  reset: () => void;
}

/**
 * What happened to a change: `saved` in storage, only in `memory` because the browser refused the write,
 * or `dropped` because another tab had started over (see `update` in {@link createCampaign}).
 */
export type WriteOutcome = 'saved' | 'memory' | 'dropped';

/** Progress that changed from outside this tab. */
export interface ExternalChange {
  /** Another tab wiped the progress, so the board in this tab belongs to a run that no longer exists. */
  startedOver: boolean;
}

/**
 * Raise the frontier past every solved level. A win unlocks the next level, and this also heals the
 * saves from when a win did not: those hold a result for the level that they still call the frontier.
 * It also carries a finished campaign into new levels when a later version adds them.
 */
function withUnlocks(progress: Progress): Progress {
  const solved = Object.keys(progress.best)
    .map(Number)
    .filter((level) => level <= BAKED_LEVEL_COUNT);
  const unlocked = Math.min(Math.max(0, ...solved) + 1, BAKED_LEVEL_COUNT);
  return unlocked > progress.current ? { ...progress, current: unlocked } : progress;
}

/**
 * Create a campaign service backed by localStorage. Loads the persisted progress; thereafter every
 * mutator combines the in-memory blob with the stored one, changes it, and writes it synchronously.
 *
 * `onExternalChange` runs when another tab changed the progress. Only a service that has it listens to
 * the other tabs, and it listens for the life of the page.
 */
export function createCampaign(onExternalChange?: (change: ExternalChange) => void): Campaign {
  let progress: Progress = withUnlocks(loadProgress());
  // The run that the owner of this service knows about. It differs from `progress.epoch` between the
  // moment that this tab finds a "Start Over" from another one and the `report` of it.
  let reportedEpoch = progress.epoch;
  let stored = true;

  /** Tell the owner that the progress changed from outside. */
  const report = () => {
    const startedOver = progress.epoch !== reportedEpoch;
    reportedEpoch = progress.epoch;
    onExternalChange?.({ startedOver });
  };

  /** Take in what other tabs wrote. Reads only. */
  const pull = () => {
    progress = withUnlocks(reconcileProgress(progress, loadProgress()));
  };

  /**
   * Read what is stored before a write. Report a Start Over here too: a page that was frozen may never get
   * the `storage` event. Report it later, and not in the middle of the caller's own state change.
   */
  const refresh = (): boolean => {
    pull();
    if (progress.epoch === reportedEpoch) return true;
    queueMicrotask(report);
    return false;
  };

  /**
   * Apply one change on top of what is stored, and persist it. When another tab has started over in the
   * meantime, the change belongs to the wiped run, so it is dropped.
   */
  const update = (change: (latest: Progress) => Progress): WriteOutcome => {
    if (!refresh()) return 'dropped';
    progress = withUnlocks(change(progress));
    stored = saveProgress(progress);
    return stored ? 'saved' : 'memory';
  };

  const recordFor = (level: number): LevelRecord => ({
    best: progress.best[level] ?? null,
    bestStars: progress.stars[level] ?? null,
  });

  if (onExternalChange) {
    // Browsers fire `storage` only in the tabs that did NOT write. A null key means a full clear.
    window.addEventListener('storage', (e) => {
      if (e.key !== null && e.key !== PROGRESS_KEY) return;
      pull(); // never write here: two tabs would then answer each other's events
      report();
    });
  }

  return {
    get furthest() {
      // Clamp legacy saves that advanced past the baked range (the campaign used to keep going).
      return Math.min(progress.current, BAKED_LEVEL_COUNT);
    },
    get campaignComplete() {
      // Beating the last baked level records a best for it — the signal that the campaign is done.
      // The admin hatch forges the same signal (see `unlockTo`), so there is one source of truth:
      // when a new chapter raises BAKED_LEVEL_COUNT, both organic and admin saves re-arm alike.
      return progress.best[BAKED_LEVEL_COUNT] !== undefined;
    },
    get levelStars() {
      return progress.stars;
    },
    get randomHardBestStreak() {
      return progress.randomHardBestStreak;
    },
    get epoch() {
      return reportedEpoch;
    },
    get stored() {
      return stored;
    },
    refresh,
    recordFor,
    stats: () => aggregateProgress(progress),
    backupCode: () => encodeBackup(progress),
    reach(level) {
      update((latest) => ({ ...latest, current: Math.max(latest.current, level) }));
    },
    complete(level, moves, stars) {
      // `withUnlocks` in `update` then raises the frontier past this level.
      update((latest) => recordResult(latest, level, moves, stars));
      return recordFor(level);
    },
    recordRandomHard(streak) {
      update((latest) => recordRandomHardStreak(latest, streak));
      return progress.randomHardBestStreak;
    },
    recordHint() {
      update(recordHint);
    },
    get dailyResults() {
      return progress.daily;
    },
    dailyResult: (key) => progress.daily[key] ?? null,
    dailyStreak: (today) => dailyStreak(progress.daily, today),
    recordDaily(key, result) {
      update((latest) => recordDaily(latest, key, result));
      return progress.daily[key] ?? null;
    },
    unlockTo(level, max) {
      const target = Math.max(1, Math.min(max, Math.floor(level)));
      // Unlocking all the way to the last baked level also opens "Play Random" — there are no
      // numbered levels past it, so the only thing left to reach is the random mode. Forge the same
      // signal an organic finish leaves (a `best` for the last level) rather than a separate flag,
      // so a later chapter (raising `max`) re-arms the campaign exactly like it does for everyone
      // else. A worst-case score means a genuine win later overrides it; no star is recorded, so the
      // selector still shows the level as unplayed.
      update((latest) => ({
        ...latest,
        current: Math.max(latest.current, target),
        best:
          target >= max && latest.best[max] === undefined
            ? { ...latest.best, [max]: Number.MAX_SAFE_INTEGER }
            : latest.best,
      }));
    },
    restore(backup) {
      // The merge takes the larger epoch. A foreign one would name another run, and then `update` would
      // drop each later win in this tab. So the backup always gets the local epoch.
      return update((latest) => mergeProgress(latest, { ...backup, epoch: latest.epoch }));
    },
    reset() {
      progress = startNewRun(progress);
      reportedEpoch = progress.epoch;
    },
  };
}
