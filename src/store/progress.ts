/**
 * Campaign progress persisted to localStorage: which level the player has reached, their best
 * (fewest) move count per completed level, and the best star rating earned per level. One
 * versioned blob under a single key. Every access is wrapped so a disabled/full/private-mode
 * storage degrades to in-memory defaults rather than throwing.
 */
import type { DailyRecord } from '../game/daily';
import type { Stars } from '../game/stars';
import { storageKey } from '../storage';

/** The blob's storage key. Exported for the `storage` event, which names the key that changed. */
export const PROGRESS_KEY = storageKey('v1');
const VERSION = 1;

/**
 * Copies of blobs that this version cannot read: the FIRST one ever seen and the LATEST one. The first
 * usually holds the most progress, because play restarts from level 1 after it. The latest matters when
 * a newer version of the app in another tab keeps writing. Both are in the namespace, so "Start Over"
 * removes them.
 */
const FIRST_BACKUP_KEY = storageKey('v1:unreadable:first');
const LATEST_BACKUP_KEY = storageKey('v1:unreadable:latest');

export interface Progress {
  version: number;
  /** The level the player is currently on (1-based). */
  current: number;
  /** Best move count keyed by level number, for completed levels. */
  best: Record<number, number>;
  /** Best star rating (1-3) keyed by level number, for completed levels. */
  stars: Record<number, Stars>;
  /** Longest win streak in the post-campaign endless "Random Hard" mode. */
  randomHardBestStreak: number;
  /** Lifetime count of hints taken (every hint tap that surfaced a move), across all play. */
  hintsUsed: number;
  /** Best daily-challenge result keyed by UTC date string (`YYYY-MM-DD`); presence means "solved". */
  daily: Record<string, DailyRecord>;
  /**
   * Which run this is: 0 for a player who never used "Start Over", else the time of the last one (ms).
   * A tab that still holds the progress from before the wipe has a smaller epoch, so its copy loses
   * (see {@link reconcileProgress}).
   *
   * LIMIT: a tab that still runs an app version without this field drops it on every write. After a
   * "Start Over", its blob reads as epoch 0. An open tab of this version then treats the blob as the
   * older run and discards what that tab recorded. If no such tab is open, the next load accepts the
   * blob, and with it any wiped progress that the old tab still held. This ends when that tab reloads.
   */
  epoch: number;
}

function defaults(): Progress {
  return {
    version: VERSION,
    current: 1,
    best: {},
    stars: {},
    randomHardBestStreak: 0,
    hintsUsed: 0,
    daily: {},
    epoch: 0,
  };
}

const asStars = (n: number): Stars => Math.min(3, Math.max(1, Math.floor(n))) as Stars;

/** JSON can hold 1e999, which parses to Infinity and serializes as null. Accept only usable numbers. */
const isUsable = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(Math.floor(value));

/** A whole number of at least `min`, or `min` when the value is missing or malformed. */
const asCount = (value: unknown, min = 0): number =>
  isUsable(value) ? Math.max(min, Math.floor(value)) : min;

/** Parse a per-level map, keeping only usable numbers for whole levels from 1. */
function asLevelMap<T extends number>(value: unknown, convert: (n: number) => T): Record<number, T> {
  const out: Record<number, T> = {};
  if (!value || typeof value !== 'object') return out;
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const level = Number(key);
    if (Number.isSafeInteger(level) && level >= 1 && isUsable(raw)) out[level] = convert(raw);
  }
  return out;
}

/**
 * Parse the daily-results map, keeping only well-formed entries. This names each field of a record, so a
 * new field is lost on every read until it is added here. A record without `late` is from before players
 * could play past days, so it is on time.
 */
function asDaily(value: unknown): Record<string, DailyRecord> {
  if (!value || typeof value !== 'object') return {};
  const out: Record<string, DailyRecord> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!raw || typeof raw !== 'object') continue;
    const { stars, moves, late } = raw as { stars?: unknown; moves?: unknown; late?: unknown };
    if (!isUsable(stars) || !isUsable(moves)) continue;
    out[key] = { stars: asStars(stars), moves: Math.max(0, Math.floor(moves)), late: late === true };
  }
  return out;
}

/** Read a serialized blob. Null when this version cannot read it (bad JSON, other version or shape). */
export function parseProgress(raw: string): Progress | null {
  let parsed: Partial<Progress> | null;
  try {
    parsed = JSON.parse(raw) as Partial<Progress> | null;
  } catch {
    return null;
  }
  if (parsed?.version !== VERSION || typeof parsed.current !== 'number') return null;
  return {
    version: VERSION,
    current: asCount(parsed.current, 1),
    best: asLevelMap(parsed.best, (n) => n),
    stars: asLevelMap(parsed.stars, asStars),
    // Additive fields — older saves lack them and get the default, no version bump needed.
    randomHardBestStreak: asCount(parsed.randomHardBestStreak),
    hintsUsed: asCount(parsed.hintsUsed),
    daily: asDaily(parsed.daily),
    epoch: asCount(parsed.epoch),
  };
}

/** Make sure that an unreadable blob has a copy. Throws when the copy cannot be written. */
function backUpUnreadable(raw: string): void {
  const first = localStorage.getItem(FIRST_BACKUP_KEY);
  if (first === raw || localStorage.getItem(LATEST_BACKUP_KEY) === raw) return;
  localStorage.setItem(first === null ? FIRST_BACKUP_KEY : LATEST_BACKUP_KEY, raw);
}

/**
 * Load progress. Returns fresh defaults when nothing is stored, when storage is unavailable, and when
 * this version cannot read the blob. {@link saveProgress} keeps a copy of such a blob.
 */
export function loadProgress(): Progress {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    return (raw && parseProgress(raw)) || defaults();
  } catch {
    return defaults(); // storage unavailable
  }
}

/**
 * Persist progress. An unreadable blob is copied aside before this replaces it. When that copy cannot be
 * written (storage full), nothing is written: the original stays, and play continues in memory. Returns
 * whether the write worked. It never throws.
 */
export function saveProgress(progress: Progress): boolean {
  try {
    const stored = localStorage.getItem(PROGRESS_KEY);
    if (stored && !parseProgress(stored)) backUpUnreadable(stored);
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
    return true;
  } catch {
    return false; // Storage unavailable (private mode / quota): progress won't survive a reload.
  }
}

/**
 * Record a completed level's result: keep the fewest moves and the most stars seen. Returns the
 * updated progress (immutably). Does not advance `current` — that's the caller's call.
 */
export function recordResult(progress: Progress, level: number, moves: number, stars: Stars): Progress {
  const prevMoves = progress.best[level];
  const prevStars = progress.stars[level];
  const best =
    prevMoves !== undefined && prevMoves <= moves ? progress.best : { ...progress.best, [level]: moves };
  const starMap =
    prevStars !== undefined && prevStars >= stars ? progress.stars : { ...progress.stars, [level]: stars };
  return { ...progress, best, stars: starMap };
}

/** Keep the longest random-hard win streak seen. Returns the updated progress (immutably). */
export function recordRandomHardStreak(progress: Progress, streak: number): Progress {
  if (streak <= progress.randomHardBestStreak) return progress;
  return { ...progress, randomHardBestStreak: streak };
}

/** Tally one more hint taken. Returns the updated progress (immutably). */
export function recordHint(progress: Progress): Progress {
  return { ...progress, hintsUsed: progress.hintsUsed + 1 };
}

/**
 * Record a daily-challenge result for the day `key`, keeping the best (most stars, fewest moves) seen for
 * that day — so replaying to improve a result sticks, but a worse replay never downgrades it. Returns the
 * updated progress (immutably).
 */
export function recordDaily(progress: Progress, key: string, result: DailyRecord): Progress {
  const prev = progress.daily[key];
  const next = prev ? mergeDaily(prev, result) : result;
  if (next === prev) return progress;
  return { ...progress, daily: { ...progress.daily, [key]: next } };
}

/**
 * Two results for one day as one: the better of them (more stars, or the same stars in fewer moves), and
 * on time if either was. So a late replay can improve an on-time result, but never makes the day late.
 * Gives `a` itself when `b` adds nothing.
 */
function mergeDaily(a: DailyRecord, b: DailyRecord): DailyRecord {
  const better = b.stars > a.stars || (b.stars === a.stars && b.moves < a.moves) ? b : a;
  const late = a.late && b.late;
  return better.late === late ? better : { ...better, late };
}

/** The union of two maps. `pick` decides an entry that both have. */
function union<K extends PropertyKey, V>(
  a: Record<K, V>,
  b: Record<K, V>,
  pick: (a: V, b: V) => V,
): Record<K, V> {
  const out = { ...a };
  for (const key of Object.keys(b) as K[]) {
    // Not `Object.hasOwn`: the oldest browsers in the build target lack it.
    out[key] = Object.prototype.hasOwnProperty.call(a, key) ? pick(a[key], b[key]) : b[key];
  }
  return out;
}

/**
 * Merge two saves and keep the best of each field: the highest frontier, the fewest moves and the most
 * stars per level, the longest streak, and the better result per daily. Pure. The order does not matter,
 * and merging the same save again changes nothing.
 *
 * `hintsUsed` takes the LARGER count. Two saves usually share most of their hints, so a sum would count
 * those twice. Tabs lose nothing by this: each one merges what is stored BEFORE it adds its own hint.
 * Only two saves that grew apart (two devices) can show too few.
 *
 * This ignores what "Start Over" means: use {@link reconcileProgress} for two copies of one device's
 * save. Call this directly to add a backup to the current progress on purpose, and give the backup the
 * epoch of the current progress first: the larger epoch wins here.
 */
export function mergeProgress(a: Progress, b: Progress): Progress {
  return {
    version: VERSION,
    current: Math.max(a.current, b.current),
    best: union(a.best, b.best, Math.min),
    stars: union(a.stars, b.stars, (x, y) => (x >= y ? x : y)),
    randomHardBestStreak: Math.max(a.randomHardBestStreak, b.randomHardBestStreak),
    hintsUsed: Math.max(a.hintsUsed, b.hintsUsed),
    daily: union(a.daily, b.daily, mergeDaily),
    epoch: Math.max(a.epoch, b.epoch),
  };
}

/**
 * Combine this tab's copy with the stored one. Copies of the same run merge. After a "Start Over" in
 * one tab the epochs differ, and the newer run wins alone: merging would bring the wiped progress back.
 */
export function reconcileProgress(a: Progress, b: Progress): Progress {
  if (a.epoch === b.epoch) return mergeProgress(a, b);
  return a.epoch > b.epoch ? a : b;
}

/**
 * Wipe the save and begin a new run, newer than both `previous` and the stored one. The fresh blob is
 * written at once, because its epoch is what tells the other tabs that their copy is out of date.
 */
export function startNewRun(previous: Progress): Progress {
  const epoch = Math.max(Date.now(), previous.epoch + 1, loadProgress().epoch + 1);
  clearProgress();
  const fresh = { ...defaults(), epoch };
  saveProgress(fresh);
  return fresh;
}

/** Remove the saved progress and the copies of unreadable saves. */
export function clearProgress(): void {
  try {
    for (const key of [PROGRESS_KEY, FIRST_BACKUP_KEY, LATEST_BACKUP_KEY]) localStorage.removeItem(key);
  } catch {
    // ignore
  }
}
