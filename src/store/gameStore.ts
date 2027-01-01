/**
 * Zustand store: the bridge between the pure engine and the React UI. It owns the mutable
 * session state (current board, undo history, selection, status) and the player's campaign
 * position (which level), delegating every rule decision to the engine, every level recipe to
 * `progression`, all progress to the `campaign` service, the unfinished attempts to `savedAttempt`, and the
 * name of the board on the screen to `lastBoard` — the store itself never touches localStorage.
 *
 * Progression is a single linear track: `level` is the player's global position and the board is
 * regenerated from it on demand. The reached level and best scores live in `campaign`, which the
 * store mirrors into its reactive fields (`furthest`, `best`, `bestStars`, `levelStars`).
 *
 * The board is declared `deadlocked` when the player has NO legal move at all (a genuine wall),
 * and `stuck` when moves remain but every reachable board has already been seen this attempt — the
 * player is provably going in circles (see `isStuckInLoop`). We deliberately do NOT fire on the
 * broader "no longer winnable but fresh states remain" condition: a mistake shouldn't end the game
 * while there's still somewhere new to explore — only once they're looping with nowhere to go.
 */
import { create, type StateCreator } from 'zustand';
import { initCoreWasm, wasmForcePour, wasmStuck, type HintMove } from '../game/coreWasm';
import {
  BAKED_LEVEL_COUNT,
  generateDailyLevel,
  generateRandomLevel,
  getLevel,
  hasBakedLevel,
  type LoadedLevel,
  resetLiveGenerator,
} from '../game/levelLoader';
import { GUIDE_LEVEL } from '../game/guideBoard';
import type { LiveProvenance } from '../game/provenance';
import { type DailyRecord, todayKey } from '../game/daily';
import { mechanicsForLevel, phaseForLevel } from '../game/progression';
import { type HiddenGrid } from '../game/hidden';
import { type FunnelGrid } from '../game/funnels';
import { type IceGrid } from '../game/ice';
import { rateAttempt, type Stars } from '../game/stars';
import { cueForTap, deriveStatus, type GameStatus, planTap } from './session';
import type { Difficulty, GameState, Mechanic, Move } from '../game/types';
import type { Backup } from './backup';
import { createCampaign, type WriteOutcome } from './campaign';
import { PROGRESS_KEY } from './progress';
import { useOnboarding } from './onboarding';
import { useSettings } from './settings';
import { type CampaignStats, isNewPlayer } from './progressStats';
import { deferAfterPaint } from './deferAfterPaint';
import { feedback } from '../audio/feedback';
import {
  afterPour,
  type BoardFields,
  boardFields,
  clearedAttempt,
  type LevelFields,
  levelFields,
  pendingLevelFields,
  type Pour,
  rewindTo,
} from './attempt';
import { createAutoSolve } from './autoSolve';
import { createHint, type HintUnavailableReason } from './hint';
import { createRescue, type RescueResult } from './rescue';
import {
  clearAttempt,
  holdsDaily,
  isPlayed,
  isSlotKey,
  newestAttempt,
  type Resumable,
  type SeenSlots,
  toSavedAttempt,
  unseenAttempt,
  writeAttempt,
} from './savedAttempt';
import { type LastBoard, readLastBoard, writeLastBoard } from './lastBoard';
import { askToKeepStorage } from '../persistStorage';
import { currentScreen } from '../useHashRoute';
import { clearOwnedStorage } from '../storage';

export type { GameStatus };

/**
 * Campaign play (the numbered track), the post-campaign "Random" challenge, the daily challenge, or the
 * guided first board. The guide is outside the campaign and keeps no record.
 */
export type GameMode = 'campaign' | 'endless' | 'daily' | 'guide';

/** Upper bound for the admin level-unlock hatch (see `unlockUpTo`) — the full baked campaign. */
const MAX_UNLOCK_LEVEL = BAKED_LEVEL_COUNT;

export interface GameStore {
  /** The active board. */
  current: GameState;
  /** Snapshots before each pour, enabling unlimited undo. */
  history: GameState[];
  /** Moves applied so far this attempt. */
  moves: Move[];
  /** Undos used this attempt. Counts toward the star metric (`moves.length + undos`) — undoing costs rating. */
  undos: number;
  // (The per-attempt visited set lives CORE-SIDE since F5 — see `wasmStuck` — kept
  // monotonically across undo and reset only on a fresh board / restart.)
  /** The board the level started from, for Restart. */
  initial: GameState;
  /** Concealment overlay for the live board (hidden-colors mechanic; all-false otherwise). */
  hidden: HiddenGrid;
  /** The level's starting concealment, for Restart. */
  initialHidden: HiddenGrid;
  /**
   * Per-tube funnel tints (funnel mechanic; all-null otherwise). Static for the whole attempt — a
   * tube's tint never changes — so, unlike `hidden`, there's no per-pour history to snapshot. Carried
   * in display (recolored) ids, parallel to `current.bottles`.
   */
  funnels: FunnelGrid;
  /** The level's starting funnels (generator-canonical ids), for Restart's re-roll. */
  initialFunnels: FunnelGrid;
  /**
   * Per-cell ice trigger tints (ice mechanic; all-null otherwise). Static for the whole attempt — the
   * grid never changes; whether a cell is *currently* frozen is DERIVED from the board (a cell thaws
   * once its trigger color is capped), so there's no per-pour history to snapshot. Carried in display
   * (recolored) ids, parallel to `current.bottles`.
   */
  ice: IceGrid;
  /** The level's starting ice (generator-canonical ids), for Restart's re-roll. */
  initialIce: IceGrid;
  /**
   * The opening board of a baked level and the first pour of its committed winning line, or null for a
   * live board. A hint uses the pour while `current` is this same object, so also after undoing each
   * pour. Restart moves the tubes, and then the pour moves with them.
   */
  opening: { board: GameState; move: HintMove } | null;
  /** The same pour in the tube order of {@link initial}, for Restart's shuffle. */
  initialFirstMove: HintMove | null;
  /** Concealment snapshots before each pour, mirroring `history` for undo. */
  hiddenHistory: HiddenGrid[];
  /** Currently selected source bottle, or null. */
  selected: number | null;
  /**
   * The tube most recently tapped as an ILLEGAL pour target (a source was selected but couldn't pour
   * here), or null. Paired with {@link rejectedNonce}, which bumps on every rejection so the same tube
   * being rejected twice still re-triggers the shake. Display-only feedback (U7); the move was already
   * rejected by the rules.
   */
  rejectedTube: number | null;
  /** Monotonic counter that increments on each illegal-pour rejection — the shake's change signal. */
  rejectedNonce: number;
  /**
   * The currently-pulsing hint pour (`{ from, to }` tube indices), or null. Set by `requestHint` and
   * cleared on the next tap / undo / restart / new board, so the pulse never lingers onto a stale
   * board. Display-order indices, parallel to `current.bottles`.
   */
  hint: HintMove | null;
  /**
   * Whether the player took help in this attempt: a hint, or "Go Back" at a dead end. Both show what the
   * solver knows, so the solve is capped to 1 star. Sticks across undos (so undoing the hinted move can't
   * launder the penalty) and only resets on a fresh board / restart.
   */
  hintUsed: boolean;
  /**
   * True while the hint A* is running AND has taken longer than the spinner threshold — drives a
   * small spinner on the Hint button (NOT the full-screen level-load spinner). The compute runs in a
   * worker, so this only flips on once a `setTimeout` has had a chance to fire (a fast hint never
   * shows a spinner). Cleared when the worker answers, at the hint time limit, and on a board change.
   */
  hintLoading: boolean;
  /**
   * True when the last hint request gave no move — drives a transient popover that auto-dismisses
   * after 2s. {@link hintUnavailableReason} says why, so the popover can use the honest words.
   */
  hintUnavailable: boolean;
  /** Why the last hint request gave no move, or null while {@link hintUnavailable} is false. */
  hintUnavailableReason: HintUnavailableReason | null;
  /** True while {@link goBack} searches for a board that can still be won. */
  rescuing: boolean;
  /** What the last {@link goBack} gave, for its message. Cleared by the next board change. */
  rescueResult: RescueResult | null;
  /**
   * True while an auto-solve run is in progress (admin/E4) — drives a "solving…" spinner on the game
   * screen. The per-move solve runs off-thread in the hint worker (so it never freezes the page), and
   * the run is cancelled by any manual interaction, a board change, or the Stop control.
   */
  autoSolving: boolean;
  /**
   * Transient message shown (then auto-faded) when an auto-solve run stops WITHOUT winning — the solver
   * timed out or found no continuation. Null while idle or during a successful run. See {@link autoSolve}.
   */
  autoSolveNotice: string | null;
  /**
   * Bumped whenever a whole new board is installed (level load or restart) — never on a pour or
   * undo. The UI folds it into the bottles' React keys so a fresh board remounts rather than
   * diffing into the old one, which keeps the liquid fill animation to actual pours: a remounted
   * `AnimatePresence` treats its segments as already-present (initial), so they appear instantly
   * instead of animating in (and the outgoing board's segments don't animate out).
   */
  boardNonce: number;
  status: GameStatus;
  /**
   * True while a live (un-baked) level is being generated. Baked levels load synchronously, so this
   * is only set for the plateau tail / endless levels, whose generation can take up to ~1–2s — the
   * UI shows a spinner meanwhile. The CSS spinner is compositor-animated, so it keeps spinning even
   * though generation blocks the main thread.
   */
  loading: boolean;
  /**
   * True after a live board could not be generated. The store has then put the previous board back, as
   * it was. Drives a notice, because the player asked for a different board. Cleared by the next board
   * or restart, and by {@link dismissLoadFailed}.
   */
  loadFailed: boolean;
  /** The player's global campaign position (1-based). */
  level: number;
  /** Difficulty phase label for the current level (derived from the level number). */
  phase: Difficulty;
  /** Board mechanics active this level (empty in chapter 0). */
  mechanics: readonly Mechanic[];
  /** Achievable near-optimal move count for the current level (3★ cutoff) — basis for the star rating. */
  optimal: number;
  /** 2★ ceiling for the current level (adjusted near-optimal band; always `> optimal`). */
  twoStarMax: number;
  /**
   * For a LIVE board (random/endless, daily, un-baked tail) the difficulty metrics the generator
   * measured while choosing it; null for baked boards (their committed provenance is looked up
   * separately, on demand). Powers the inspector's metrics readout on generated boards. See
   * {@link LiveProvenance}.
   */
  liveProvenance: LiveProvenance | null;
  /** The player's best (fewest) moves for the current level, or null if never solved. */
  best: number | null;
  /** The player's best star rating for the current level, or null if never solved. */
  bestStars: Stars | null;
  /**
   * True only on the win overlay when this attempt beat a PRIOR recorded best (campaign mode). A
   * first-ever clear is not a "new best" — there was nothing to beat — so this stays false then.
   * Reset on every fresh board.
   */
  newBest: boolean;
  /** Highest level reached (the unlock frontier) — the level selector lists 1..furthest. */
  furthest: number;
  /** Whether every baked campaign level is cleared — the random mode replaces Continue on Home. */
  campaignComplete: boolean;
  /** Best star rating per reached level, for the level selector. */
  levelStars: Record<number, Stars>;
  /** What kind of board is in play. */
  mode: GameMode;
  /** Consecutive random-board wins in the current endless session (0 in campaign mode). */
  endlessStreak: number;
  /** Longest random-board win streak ever (persisted). */
  endlessBestStreak: number;
  /** The UTC date key of the active daily board (`YYYY-MM-DD`), or null when not in daily mode. */
  dailyKey: string | null;
  /**
   * Whether the player started the daily board in play after its UTC day. Decided at the start, so a board
   * that the player opens before midnight and finishes after it is on time.
   */
  dailyLate: boolean;
  /** All stored daily results by UTC date, for the calendar. */
  dailyResults: Record<string, DailyRecord>;
  /** Today's stored daily result (best stars/moves), or null if today's daily isn't solved yet. */
  dailyResult: DailyRecord | null;
  /** Current daily-challenge streak (consecutive days solved on time, ending today). */
  dailyStreak: number;

  /** Load a level into play and persist it as reached. A saved attempt of that level goes on. */
  loadLevel: (level: number) => void;
  /**
   * "Play" and "Continue" on Home: keep the board if it is the frontier level, else load that level or its
   * saved attempt. A player with no progress gets the guided board first, unless level 1 has an attempt.
   */
  continueCampaign: () => void;
  /** Leave the guided board for level 1. It does not show again. */
  skipGuide: () => void;
  /**
   * Advance: next campaign level, the random mode after the last campaign level, a fresh random board in
   * endless mode, or level 1 after the guided board. Does nothing unless the board is won, so a second tap
   * on the win panel (which still shows while it animates out) cannot skip a level.
   */
  nextLevel: () => void;
  /** Start the post-campaign "Play Random" mode (resets the current streak). */
  playRandom: () => void;
  /** Admin/testing: enter "Play Random" at a SPECIFIC seed, to reproduce a reported random board. */
  loadRandom: (seed: number) => void;
  /** Dismiss the "could not create the board" notice (see {@link loadFailed}). */
  dismissLoadFailed: () => void;
  /**
   * Start the daily challenge of a UTC date (the date-seeded showcase board), or go on with its saved
   * attempt. The default is today.
   */
  playDaily: (key?: string) => void;
  /**
   * Re-read today's stored daily result and streak (UTC). The daily rolls over at 00:00 UTC and an
   * installed PWA can stay resident across that boundary, so these two fields — snapshotted when the
   * store was built — go stale. Cheap and idempotent; call it wherever the daily's state is shown.
   */
  refreshDaily: () => void;
  /** Admin/testing: re-generate the current board (re-rolls in endless; deterministic reload otherwise). */
  reloadBoard: () => void;
  /** Wipe saved progress and begin again as a new player, with the guided board. */
  startOver: () => void;
  /** The code that holds all saved progress (see `store/backup.ts`). */
  backupCode: () => string;
  /**
   * Add a backup to the saved progress (see `Campaign.restore`). The board and the attempt stay. On
   * `dropped`, another tab had started over, and this tab then does the same. A second call works.
   */
  restoreProgress: (backup: Backup) => WriteOutcome;
  /** Read-only aggregate of all saved progress, for the stats screen. Computed on demand. */
  campaignStats: () => CampaignStats;
  /**
   * Admin/testing hatch: raise the unlock frontier so every level up to `level` (clamped to the
   * baked campaign) becomes playable. Never lowers progress, never touches earned stars/best scores.
   */
  unlockUpTo: (level: number) => void;
  /**
   * Handle a tap on bottle `i`. First tap selects a non-empty bottle; a second tap either
   * pours (if legal), reselects, or deselects.
   */
  tapBottle: (i: number) => void;
  undo: () => void;
  restart: () => void;
  /**
   * Surface one next pour toward a win and pulse those two tubes. Computed on demand, or taken from
   * {@link opening} (no solver kept running). Does nothing when the board isn't in play or a request
   * already runs, and on the guided board, which marks the pour itself. A board change cancels a pending
   * request: no pulse, no star cap, no tally.
   */
  requestHint: () => void;
  /** Dismiss the transient "no hint" popover early (the UI also auto-fades it after 2s). */
  dismissHintUnavailable: () => void;
  /**
   * At a dead end, search this attempt for the last board that can still be won, and put it back in play
   * (see `./rescue`). Going back costs the same as the undos, and caps the attempt to 1 star. If the first
   * pour was the mistake, this is a free restart. Without a proof in time, nothing changes.
   */
  goBack: () => void;
  /** End a running {@link goBack} search, for example when the player leaves the screen. */
  cancelGoBack: () => void;
  /** Dismiss the message of the last {@link goBack}. */
  dismissRescueResult: () => void;
  /**
   * Admin/testing (E4): play the board to completion, applying the optimal next move at a fixed
   * interval so the solution is visible move by move. Each move is solved off-thread in the hint
   * worker (with a per-move timeout) so a slow board never freezes the page. The win is recorded
   * normally — NOT counted as a hint (no 1★ cap). A no-op unless the board is in play. Implemented
   * by the auto-solve controller (`./autoSolve`).
   */
  autoSolve: () => void;
  /** Stop an in-progress auto-solve run (the "solving…" spinner's Stop control). */
  cancelAutoSolve: () => void;
}

// Initialize the main-thread wasm instance at boot: the stuck-loop check and the no-worker
// hint fallback call it synchronously, so it must be instantiated ahead of need. `typeof
// Worker` is the real-browser sentinel — jsdom/tests have no Worker and no wasm fetch either;
// they init explicitly via `initCoreWasmSync` (see src/test/setup.ts).
if (typeof Worker !== 'undefined') void initCoreWasm();

const initGame: StateCreator<GameStore> = (set, get, api) => {
  // The persisted campaign — the sole owner of the progress.
  const campaign = createCampaign(({ startedOver }) => onExternalProgress(startedOver));
  // What this tab knows of the saved attempts. Another tab can have saved a newer one.
  const seen: SeenSlots = new Map();

  /** This attempt's score and rating. */
  const attemptResult = () => rateAttempt({ ...get(), moves: get().moves.length });

  /** The campaign's progress as the store's reactive fields. Spread it wherever that progress moved. */
  const progressMirror = () => ({
    furthest: campaign.furthest,
    campaignComplete: campaign.campaignComplete,
    levelStars: campaign.levelStars,
    endlessBestStreak: campaign.randomHardBestStreak,
    dailyResults: campaign.dailyResults,
  });

  /**
   * Commit a new board: set the synchronously-known status, and on a win let the active mode record
   * whatever it keeps (see {@link MODES}). EVERY board change comes through here (a pour, an undo, a
   * restart, a fresh board), so this is where a pending hint or "Go Back" search for the old board is
   * cancelled.
   */
  const commit = (change: Pick<GameStore, 'current'> & Partial<GameStore>) => {
    hintCtl.cancel();
    rescueCtl.cancel();
    const { current, hidden, funnels, ice } = { ...get(), ...change };
    // Record every committed board into the core's visited registry (inserts are idempotent,
    // so undo targets are fine), then derive status — F6: one core call; the stuck check
    // consults the same registry internally.
    wasmStuck.visit(current);
    const status = deriveStatus(current, { hidden, funnels, ice });
    set({ status, rescueResult: null, ...change });

    if (status === 'won') {
      MODES[get().mode].recordWin();
      if (get().mode !== 'guide') askToKeepStorage(); // now there is a record to keep
      // The attempt is over. When the browser refused the record, a reload needs the attempt to win again.
      if (campaign.stored) {
        clearAttempt(get(), campaign.epoch, seen);
        // A reload does not show a won board again. It shows the level that the campaign goes on with.
        if (get().mode !== 'endless') rememberBoard(frontierBoard());
      }
    }
  };

  /** Record which board a reload shows. A tab that missed a "Start Over" has no board of the new run. */
  const rememberBoard = (board: LastBoard) => {
    if (campaign.refresh()) writeLastBoard(board, campaign.epoch);
  };

  const frontierBoard = (): LastBoard => ({
    mode: 'campaign',
    level: campaign.furthest,
    dailyKey: null,
    dailyLate: false,
  });

  /** Play a pour that the core has decided. */
  const applyPour = (pour: Pour) => commit(afterPour(get(), pour));

  /** Tell the core which boards the attempt has seen. Undone pours of a saved attempt are not among them. */
  const resetVisited = ({ history, current }: Pick<GameStore, 'history' | 'current'>) => {
    wasmStuck.reset(history[0] ?? current);
    for (const board of [...history, current]) wasmStuck.visit(board);
  };

  /** Put a board in play, from a load, a restart or a saved attempt: its visited boards, and remounted tubes. */
  const startAttempt = (fields: BoardFields & Partial<GameStore>) => {
    resetVisited(fields);
    commit({ ...fields, boardNonce: get().boardNonce + 1 });
  };

  /** Deal the level again, as a new attempt. */
  const restart = (fields: Partial<GameStore> = {}) => {
    autoSolver.stop();
    clearAttempt(get(), campaign.epoch, seen); // the player gave it up
    startAttempt({ ...boardFields(get(), { shuffle: true }), ...fields });
  };

  // Off-thread solver orchestration lives in its own controllers (H1): auto-solve owns its run
  // generation + timers; hint owns its in-flight guard + spinner; rescue owns the "Go Back" search, which
  // runs only at a dead end, where the other two cannot start. Auto-solve is created first because
  // the hint controller cancels it (a hint and an auto-solve must not fight over the shared worker),
  // and the `autoSolve` action below cancels the hint in turn. Every path that takes over the board ends
  // them: `commit` and `beginLoad` cancel the hint and the rescue, and the takeover paths stop the auto-solve run
  // (`commit` itself must not, because the run commits its own pours).
  const autoSolver = createAutoSolve({ get, set, applyPour });
  const hintCtl = createHint({
    get,
    set,
    recordHint: () => campaign.recordHint(),
    stopAutoSolve: autoSolver.stop,
  });
  const rescueCtl = createRescue({ get, set, commit, restart });

  // Identifies the newest board load. A deferred load holds the value it started with, and a different
  // value means that a newer load (deferred or immediate) replaced it.
  let loadToken = 0;
  // The store as it was before the running load, to return to when the generation fails.
  let beforeLoad: GameStore | null = null;

  /** Replace the board in play, and end what still works on the old one: an auto-solve run or a load. */
  const install = (fields: LevelFields & BoardFields & Partial<GameStore>) => {
    autoSolver.stop(); // a board change ends any auto-solve run
    loadToken++; // a deferred load that still waits is now out of date
    startAttempt({ ...fields, loading: false });
    beforeLoad = null; // only now: a commit that throws still needs it
  };

  /**
   * Install a freshly generated board: start an attempt on it with the caller's `mode`-specific fields.
   * The single skeleton behind `applyLevel`/`applyRandom`/`applyDaily`.
   */
  const installBoard = (generated: LoadedLevel, modeFields: Partial<GameStore>) => {
    const level = levelFields(generated);
    install({ ...level, ...boardFields(level), ...modeFields });
  };

  /**
   * The reset applied the MOMENT a board replacement starts — before the replacement exists. Raises
   * the spinner, ends any auto-solve run, and retires the outgoing attempt: its terminal `status`,
   * its history/moves/undos, and every transient badge.
   *
   * Clearing `status` here is what keeps the win / game-over overlay from sitting on top of the
   * spinner for the whole generation (a live board takes ~1–2s, so "Next Board" otherwise reads as
   * a dead button); clearing the attempt is what stops the toolbar and the live star preview from
   * describing — and acting on — a board that has already been replaced.
   *
   * The BOARD fields themselves deliberately stay put: nothing renders them while `loading` is up,
   * and `installBoard` replaces them wholesale via {@link startAttempt}. Callers pass the
   * mode/header fields the spinner should already show (level, phase, mechanics), and `apply`, the
   * blocking generation. It runs once the spinner has painted (see `deferAfterPaint`), unless a newer
   * load has started since.
   */
  const beginLoad = (pending: Partial<GameStore>, apply: () => void) => {
    autoSolver.stop(); // the outgoing board is gone — don't let a run apply another move to it
    hintCtl.cancel(); // ...or a hint describe it
    rescueCtl.cancel(); // ...or a rescue replace it
    // While a load runs, the store holds no usable board. Keep the snapshot from before the first one.
    if (!get().loading) beforeLoad = get();
    set({ loading: true, status: 'playing', ...clearedAttempt(), ...pending });
    deferLoad(apply);
  };

  const deferLoad = (apply: () => void) => {
    const token = ++loadToken;
    deferAfterPaint(() => {
      if (token !== loadToken) return;
      try {
        apply();
      } catch (err) {
        console.error('[load] board generation failed', err);
        // Put the previous board back with its attempt. The player can play on, or ask again from the
        // same win panel. Nothing was recorded, so nothing is counted twice.
        set({ ...beforeLoad, ...progressMirror(), loading: false, loadFailed: true });
        beforeLoad = null;
      }
    });
  };

  const campaignFields = (level: number) => ({
    mode: 'campaign' as const,
    level,
    ...campaign.recordFor(level),
    ...progressMirror(),
  });

  /** What the spinner shows before a daily board exists. `applyDaily` sets the real phase. */
  const pendingDaily = (key: string, late: boolean) => ({
    mode: 'daily' as const,
    dailyKey: key,
    dailyLate: late,
    phase: 'hard' as const,
    mechanics: mechanicsForLevel(MAX_UNLOCK_LEVEL),
  });

  /** The daily has no per-level best or stars. */
  const dailyFields = (key: string) => ({
    mode: 'daily' as const,
    dailyKey: key,
    best: null,
    bestStars: null,
  });

  /** Synchronously generate/load `level` and commit it as the active board (clears `loading`). */
  const applyLevel = (level: number) => {
    const generated = getLevel(level);
    // Replaying an earlier level must not lower the unlock frontier.
    campaign.reach(level);
    installBoard(generated, campaignFields(level));
  };

  /** Generate and commit a fresh random board (endless mode). */
  const applyRandom = (seed: number) => {
    installBoard(generateRandomLevel(seed), {
      mode: 'endless',
      best: null, // random boards have no per-level best/stars
      bestStars: null,
    });
  };

  /** Generate and commit the date-seeded daily board. */
  const applyDaily = (key: string) => installBoard(generateDailyLevel(key), dailyFields(key));

  const savedLevel = (level: number) =>
    newestAttempt(campaign.epoch, (saved) => saved.mode === 'campaign' && saved.level === level);

  const savedDaily = (key: string) => newestAttempt(campaign.epoch, (saved) => saved.dailyKey === key);

  const resumedFields = ({ saved, fields }: Resumable) => ({
    ...fields,
    ...(saved.dailyKey === null ? campaignFields(saved.level) : dailyFields(saved.dailyKey)),
    dailyLate: saved.late ?? false,
  });

  /** Put a saved attempt back in play. Its slot stays as it is, so two tabs cannot answer each other. */
  const restoreAttempt = (resumable: Resumable) => {
    seen.set(resumable.slot, resumable.raw);
    install(resumedFields(resumable));
  };

  /**
   * Show the attempt that another tab saved on this same board after this tab last read or wrote it. A hint,
   * a rescue or an auto-solve run on the older board ends. Returns whether the board changed.
   */
  const takeOverNewer = (): boolean => {
    if (get().loading) return false; // the board in play is already on its way out
    const newer = unseenAttempt(get(), campaign.epoch, seen);
    if (newer) restoreAttempt(newer);
    return newer !== null;
  };

  /**
   * An action of the player on the board. When the board is out of date, the action only shows the newer one:
   * the player chose it for a board that is gone. This includes Restart, which would delete pours that the
   * player has not seen here. A second tap then restarts.
   */
  const onLatestBoard = (action: () => void) => () => {
    if (!takeOverNewer()) action();
  };

  /** Commit the guided first board. It needs no generation, so it shows at once. */
  const startGuide = () => installBoard(GUIDE_LEVEL, { ...campaignFields(1), mode: 'guide' });

  const needsGuide = () => !useOnboarding.getState().guideDone && isNewPlayer(campaign.stats());

  /**
   * Put the board in play that the campaign goes on with: the frontier level, or the guided board for a
   * player with no progress. A saved attempt of the frontier level comes before the guide.
   */
  const enterFrontier = () => {
    const saved = savedLevel(campaign.furthest);
    if (saved) restoreAttempt(saved);
    else if (needsGuide()) startGuide();
    else loadLevel(campaign.furthest);
  };

  const continueCampaign = () => {
    const { mode, level } = get();
    const onFrontier = mode === 'campaign' && level === campaign.furthest;
    if (onFrontier && isPlayed(get())) {
      takeOverNewer();
      return;
    }
    // The guide with its pours, or the untouched frontier level, gives way only to a saved attempt.
    const inPlace = needsGuide() ? mode === 'guide' : onFrontier;
    if (inPlace && !savedLevel(campaign.furthest)) return;
    enterFrontier();
  };

  /** A fresh 32-bit seed for a random board. */
  const randomSeed = () => (Math.random() * 2 ** 32) >>> 0;

  /**
   * Load a level, or go on with its saved attempt. Baked levels apply instantly; live (un-baked) levels
   * take up to ~1s to generate, so we flip on `loading` (with the new level's header info) and defer the
   * blocking generation until after the spinner has painted (see `deferAfterPaint`).
   */
  const loadLevel = (level: number) => {
    const saved = savedLevel(level);
    if (saved) {
      restoreAttempt(saved);
      return;
    }
    if (hasBakedLevel(level)) {
      applyLevel(level);
      return;
    }
    beginLoad(
      { mode: 'campaign', level, phase: phaseForLevel(level), mechanics: mechanicsForLevel(level) },
      () => applyLevel(level),
    );
  };

  /**
   * Enter the post-campaign "Play Random" mode at a SPECIFIC seed: reset the session streak and generate
   * that exact random board behind the spinner (always live, so always deferred — same pattern as a tail
   * `loadLevel`). `phase` is a provisional spinner-header label; `applyRandom` sets the board's real phase.
   * `playRandom` rolls a fresh seed; the admin hatch uses this directly to reproduce a reported board.
   */
  const loadRandom = (seed: number) => {
    beginLoad(
      {
        mode: 'endless',
        endlessStreak: 0,
        phase: 'hard',
        mechanics: mechanicsForLevel(MAX_UNLOCK_LEVEL),
      },
      () => applyRandom(seed >>> 0),
    );
  };

  /** Enter "Play Random" with a fresh seed. */
  const playRandom = () => loadRandom(randomSeed());

  /**
   * Re-generate and re-commit the CURRENT board (admin/debug). Drops the memoized live boards first so a
   * tail/daily reload truly regenerates (e.g. to re-time generation or pick up a dev code change);
   * endless re-rolls a fresh random board. Baked campaign levels reload instantly (deterministic, no
   * spinner); live ones go behind the spinner like a normal load.
   */
  const reloadBoard = () => {
    resetLiveGenerator();
    MODES[get().mode].reload();
  };

  /**
   * Re-read today's daily record + streak from the campaign. Both are date-derived, but the store is
   * built once and an installed PWA can sit through 00:00 UTC — after which the snapshot describes
   * YESTERDAY: Home keeps showing a ✓ "solved today" for a day the player hasn't touched, and hides
   * the streak flame. No-ops when nothing moved, so it's safe to call on every visibility change.
   */
  const refreshDaily = () => {
    const today = todayKey();
    const dailyResult = campaign.dailyResult(today);
    const dailyStreak = campaign.dailyStreak(today);
    if (get().dailyResult === dailyResult && get().dailyStreak === dailyStreak) return;
    set({ dailyResult, dailyStreak });
  };

  /**
   * Enter the daily challenge of a date. Without a saved attempt of it, flip on the spinner (the daily is
   * always live) and generate the date-seeded board on the next macrotask. The date is in UTC, so the board
   * matches every other device.
   */
  const playDaily = (day?: string) => {
    const today = todayKey();
    const key = day ?? today;
    refreshDaily(); // midnight UTC can have passed since the last look
    const saved = savedDaily(key);
    if (saved) {
      restoreAttempt(saved);
      return;
    }
    // The untouched board in play is in no slot. Keep it, because a new one could be late.
    if (get().mode === 'daily' && get().dailyKey === key && !isPlayed(get())) return;
    beginLoad(pendingDaily(key, key !== today), () => applyDaily(key));
  };

  /**
   * Everything that the STORE does differently between modes, in one table. The components also read
   * `mode`, for example for the header and the win panel, and a new mode needs a look at each of them.
   *
   * In the store the modes diverge in three places — what a win records, what "next" means, and what
   * reloading regenerates — and each of those used to be its own `if (mode === 'endless') … if (mode
   * === 'daily') … else campaign` ladder in a different function. Adding a fourth mode meant finding
   * all three ladders and remembering the shape each one expected. Here a mode is a single entry and
   * the type names the three things it owes; everything the modes SHARE (the spinner reset, the
   * recolor, the commit) stays in the shared path above, which is the point.
   *
   * Declared after the loaders it dispatches to: no entry runs while the store is being built — every
   * one is reached from a user action or a deferred load — so the ordering costs nothing.
   */
  interface ModeBehavior {
    /** Persist the win that just landed. Each mode keeps a different record — or none. */
    recordWin: () => void;
    /** Advance past a finished board. */
    next: () => void;
    /** Re-generate the CURRENT board (admin/debug), the way this mode produced it. */
    reload: () => void;
  }

  const MODES: Record<GameMode, ModeBehavior> = {
    campaign: {
      recordWin: () => {
        const { level, best: prevBest } = get();
        const { score, stars } = attemptResult();
        // `prevBest` is the best held BEFORE this attempt (set at level load, untouched during play).
        // Read it before `campaign.complete`, which overwrites the mirrored `best`.
        const record = campaign.complete(level, score, stars);
        // The win has unlocked the next level, so Home offers it even if the player leaves now.
        // Completing the last baked level flips `campaignComplete`, unlocking the random mode on Home.
        set({
          ...record,
          // Only a genuine improvement over a prior best counts — never the first clear of a level.
          newBest: prevBest !== null && score < prevBest,
          ...progressMirror(),
        });
      },
      next: () => {
        // Past the last baked level the campaign doesn't continue — flow into the random mode.
        if (get().level >= BAKED_LEVEL_COUNT) {
          playRandom();
          return;
        }
        loadLevel(get().level + 1);
      },
      reload: () => {
        const { level } = get();
        if (hasBakedLevel(level)) {
          applyLevel(level); // deterministic + synchronous — no spinner needed
          return;
        }
        beginLoad({}, () => applyLevel(level));
      },
    },

    endless: {
      // Count the win toward the streak and keep the longest seen (no per-level records).
      recordWin: () => {
        const streak = get().endlessStreak + 1;
        set({ endlessStreak: streak, endlessBestStreak: campaign.recordRandomHard(streak) });
      },
      // Keep the streak going (beginLoad leaves `endlessStreak` alone); just re-roll a new board.
      next: () => {
        const seed = randomSeed();
        beginLoad({}, () => applyRandom(seed));
      },
      reload: () => {
        beginLoad({}, () => applyRandom(randomSeed()));
      },
    },

    daily: {
      // Keep the best result for the day of the BOARD, which can be a past day. Then read today's
      // fields again. No per-level/campaign record.
      recordWin: () => {
        const { dailyKey, dailyLate } = get();
        if (!dailyKey) return;
        const { score, stars } = attemptResult();
        campaign.recordDaily(dailyKey, { stars, moves: score, late: dailyLate });
        set(progressMirror());
        refreshDaily();
      },
      // One board per day — there is no "next" (the win overlay offers Share and a way out instead).
      next: () => {},
      reload: () => {
        const key = get().dailyKey ?? todayKey();
        beginLoad({}, () => applyDaily(key));
      },
    },

    guide: {
      // No record of any kind. The guide is only marked as done.
      recordWin: () => useOnboarding.getState().finishGuide(),
      next: () => loadLevel(1),
      reload: startGuide,
    },
  };

  /**
   * Show the wiped progress: default settings and no seen cards (in memory), no daily result, and the guided
   * board. Another tab can have played on since its Start Over. This tab then shows that progress.
   */
  const enterNewRun = () => {
    useSettings.getState().resetAll();
    useOnboarding.getState().reset();
    refreshDaily();
    enterFrontier();
  };

  /**
   * Show progress that did not come from the attempt in play. The board and the attempt stay. Only the
   * guided board goes, because it is not for a player with progress.
   */
  const showProgress = () => {
    if (get().mode === 'guide' && !isNewPlayer(campaign.stats())) loadLevel(campaign.furthest);
    const { mode, level } = get();
    set({ ...progressMirror(), ...(mode === 'campaign' ? campaign.recordFor(level) : {}) });
    refreshDaily();
  };

  /**
   * Another tab changed the progress. Show it here, but leave the board and the attempt alone. After a
   * "Start Over" there, start over here too: this board and these settings belong to the wiped run.
   */
  const onExternalProgress = (startedOver: boolean) => {
    if (startedOver) {
      enterNewRun();
      return;
    }
    showProgress();
  };

  // Save each pour, undo and hint. A board that was only put in play saves no attempt, so a look at a board
  // never replaces an attempt with pours. Neither does a selection, which changes none of these fields.
  api.subscribe((state, prev) => {
    if (state.boardNonce !== prev.boardNonce) {
      rememberBoard(state);
      return;
    }
    const { current, undos, hintUsed } = state;
    if (current === prev.current && undos === prev.undos && hintUsed === prev.hintUsed) return;
    const saved = toSavedAttempt(state, campaign.epoch);
    if (!saved || !campaign.refresh()) return; // another tab can hold a newer attempt, or a new run
    if (unseenAttempt(saved, campaign.epoch, seen)) {
      // A solver answer can change the board without a tap. Not now: the caller still works on this board.
      queueMicrotask(takeOverNewer);
      return;
    }
    writeLastBoard(state, campaign.epoch); // another tab can have shown another board since
    if (saved.mode === 'campaign') {
      writeAttempt(saved.level === campaign.furthest ? 'campaign' : 'replay', saved, seen);
      return;
    }
    const today = todayKey();
    // A tab that is still open on the board of yesterday must not replace the attempt of today.
    if (!saved.late && saved.dailyKey !== today && holdsDaily('daily', today, campaign.epoch)) return;
    writeAttempt(saved.late ? 'archive' : 'daily', saved, seen);
  });

  // Show a newer attempt before the player taps: at once in a tab that is open beside the other one, and on
  // the return to a tab that was frozen. A won board stays, because its panel shows the result.
  const lookForNewer = () => {
    if (get().status !== 'won') takeOverNewer();
  };
  window.addEventListener('storage', ({ key }) => {
    if (key !== null && isSlotKey(key)) lookForNewer();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') lookForNewer();
  });

  // A board can be in play before the game screen shows it, for example the frontier level behind Home.
  window.addEventListener('hashchange', () => {
    if (currentScreen() === 'play' && get().status !== 'won') rememberBoard(get());
  });

  // The board at the start: the one that was last on the screen, with its saved attempt or else fresh. When
  // that board is unknown or random, the newest saved attempt, else the frontier level. A level above the
  // frontier is not from this progress. A daily board counts for its own day, so it can go on later, but not
  // before that day: the clock was then wrong at the save, or is wrong now.
  const isOpen = ({ level, dailyKey }: Pick<GameStore, 'level' | 'dailyKey'>) =>
    dailyKey === null ? level <= campaign.furthest : dailyKey <= todayKey();
  const lastBoard = () => {
    const last = readLastBoard(campaign.epoch);
    if (!last || last.mode === 'endless' || !isOpen(last)) return null;
    return last.mode === 'guide' && !needsGuide() ? null : last;
  };
  const savedCopy = ({ mode, level, dailyKey }: LastBoard) => {
    if (mode === 'campaign') return savedLevel(level);
    return dailyKey === null ? null : savedDaily(dailyKey);
  };
  const known = lastBoard();
  const savedKnown = known && savedCopy(known);
  // An untouched daily board must be generated again, which blocks the page. Only the game screen needs it.
  const last = known?.mode === 'daily' && !savedKnown && currentScreen() !== 'play' ? null : known;
  const resumed = last ? savedKnown : newestAttempt(campaign.epoch, isOpen);
  if (resumed) seen.set(resumed.slot, resumed.raw);
  const startLevel = Math.min(resumed?.saved.level ?? last?.level ?? campaign.furthest, campaign.furthest);
  const showsGuide = last?.mode === 'guide';
  // A fresh board gets new random hues; `initial` stays canonical so Restart re-rolls them. A baked start
  // loads instantly; a tail start shows the spinner and generates on the next macrotask (mirrors `loadLevel`).
  const startsNow = resumed !== null || showsGuide || hasBakedLevel(startLevel);
  const freshStart = () => {
    if (!startsNow) {
      const level = pendingLevelFields(startLevel);
      return { ...level, ...boardFields(level) };
    }
    const level = levelFields(showsGuide ? GUIDE_LEVEL : getLevel(startLevel));
    return { ...level, ...boardFields(level), ...(showsGuide ? { mode: 'guide' as const } : {}) };
  };
  const start = resumed ? resumedFields(resumed) : freshStart();
  resetVisited(start); // seed the core-side visited registry with the boards of the attempt
  if (!startsNow) deferLoad(() => applyLevel(startLevel));

  const startState: GameStore = {
    dailyKey: null,
    dailyLate: false,
    ...campaignFields(startLevel),
    ...start,
    boardNonce: 0,
    status: startsNow ? deriveStatus(start.current, start) : 'playing',
    loading: !startsNow,
    endlessStreak: 0,
    dailyResult: campaign.dailyResult(todayKey()),
    dailyStreak: campaign.dailyStreak(todayKey()),

    loadLevel,
    continueCampaign,
    skipGuide: () => {
      useOnboarding.getState().finishGuide();
      loadLevel(1);
    },
    nextLevel: () => {
      if (get().status !== 'won') return;
      MODES[get().mode].next();
    },
    playRandom,
    loadRandom,
    playDaily,
    dismissLoadFailed: () => set({ loadFailed: false }),
    refreshDaily,
    reloadBoard,
    startOver: () => {
      // Clean slate: reset the progress, drop every other `magic-color:*` key (settings, the "already
      // seen" intros/nudge, the install-banner dismissal), then reset every in-memory store to its
      // factory defaults so the app looks like a first-ever launch. `campaign.reset()` writes a fresh
      // progress blob whose epoch makes the other open tabs drop their copy. It goes FIRST, because it
      // must read the stored epoch to be newer. Nothing from the prior run survives. Scoped to the namespace rather than
      // `localStorage.clear()` on purpose — `base: './'` means this can also be served from a shared
      // origin, and no reset of OUR progress should take a co-tenant's data with it. Every key we
      // write carries the prefix, so it is still total.
      campaign.reset(); // progress → defaults, as a new run
      clearOwnedStorage(PROGRESS_KEY);
      enterNewRun();
    },
    backupCode: () => campaign.backupCode(),
    restoreProgress: (backup) => {
      const outcome = campaign.restore(backup);
      if (outcome !== 'dropped') showProgress();
      return outcome;
    },
    campaignStats: () => campaign.stats(),

    unlockUpTo: (level) => {
      campaign.unlockTo(level, MAX_UNLOCK_LEVEL);
      // Unlocking to the last level also opens "Play Random" — mirror it all so Home reacts.
      set(progressMirror());
    },

    tapBottle: (i) => {
      autoSolver.stop(); // a manual tap takes over from any auto-solve run
      if (get().status === 'playing' && takeOverNewer()) return;
      const { current, selected, status, hidden, funnels, ice } = get();
      if (status !== 'playing') return;

      // Free-pour cheat (E4): bypass the session rules entirely — select any non-empty tube, then force
      // its top run onto any tube with room (ignoring colour / funnel / ice). Still records history,
      // visited, reveals exposed "?"s, and derives the resulting status, so undo and win-detection work.
      if (useSettings.getState().freePour) {
        if (selected === null) {
          if (current.bottles[i]!.length > 0) set({ selected: i, hint: null });
          return;
        }
        if (selected === i) {
          set({ selected: null, hint: null });
          return;
        }
        const fp = wasmForcePour(current, hidden, selected, i);
        if (!fp) {
          set({ selected: current.bottles[i]!.length > 0 ? i : null, hint: null });
          return;
        }
        applyPour(fp);
        feedback('pour', fp.next.bottles[i]!.length / fp.next.capacity);
        return;
      }

      // The pure session loop decides what the tap does; the store only applies the outcome. Any tap
      // also dismisses a showing hint (the pulse shouldn't outlive the move it suggested).
      const plan = planTap(current, { hidden, funnels, ice }, selected, i);
      switch (plan.kind) {
        case 'ignore':
          break;
        case 'select':
          set({ selected: plan.selected, hint: null });
          break;
        case 'deselect': {
          // The core returns `deselect` both for tapping the selected tube again (an ordinary
          // deselect) and for tapping an illegal target while a source is held. Only the latter — a
          // real rejected pour — flashes the shake (U7).
          const illegalTarget = selected !== null && selected !== i;
          set({
            selected: null,
            hint: null,
            ...(illegalTarget ? { rejectedTube: i, rejectedNonce: get().rejectedNonce + 1 } : {}),
          });
          break;
        }
        case 'pour':
          applyPour(plan);
          break;
      }

      // Fire the matching audio/haptic cue off the (now-applied) outcome — a thin adapter over the
      // pure session classification, read against the post-tap status (a pour may have won the board).
      // For a pour, pass the destination's resulting fill so the blip rises as a tube fills up.
      const cue = cueForTap(plan, get().status, selected, i);
      if (cue) {
        const level =
          plan.kind === 'pour' ? plan.next.bottles[plan.move.to]!.length / plan.next.capacity : undefined;
        feedback(cue, level);
      }
    },

    undo: onLatestBoard(() => {
      autoSolver.stop();
      const { history } = get();
      if (history.length === 0) return;
      // Undo rewinds the board but NOT the rating: `undos` keeps climbing (it counts toward the
      // star score), and `visited` stays monotonic so re-treading the same branch still reads as
      // circling. `visited` already holds the board before, so it is never falsely `stuck`.
      commit(rewindTo(get(), history.length - 1));
    }),

    restart: onLatestBoard(() => restart()),

    requestHint: onLatestBoard(() => {
      if (get().mode !== 'guide') hintCtl.request();
    }),

    dismissHintUnavailable: hintCtl.dismissUnavailable,

    goBack: onLatestBoard(rescueCtl.request),
    cancelGoBack: rescueCtl.cancel,
    dismissRescueResult: () => set({ rescueResult: null }),

    autoSolve: onLatestBoard(() => {
      hintCtl.cancel();
      autoSolver.start();
    }),

    cancelAutoSolve: autoSolver.stop,
  };
  // The other screens do not show the board, so they do not make it the last one.
  if (currentScreen() === 'play') rememberBoard(last ?? startState);
  if (resumed || !last?.dailyKey) return startState;
  const { dailyKey, dailyLate } = last;
  beforeLoad = startState; // the board to show when the generation fails
  deferLoad(() => applyDaily(dailyKey));
  return { ...startState, ...pendingDaily(dailyKey, dailyLate), loading: true };
};

/** A store that starts from the saved progress. The app uses only {@link useGameStore}. */
export const createGameStore = () => create<GameStore>()(initGame);

export const useGameStore = createGameStore();
