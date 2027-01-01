/**
 * The in-game hint controller (H1 extraction from the game store). Owns the on-demand hint flow:
 * kick the shared off-thread solver, drive the button's delayed spinner, then either pulse the
 * suggested pour (and mark the attempt as hinted) or pop the transient "no hint" notice.
 *
 * The store exposes `request`/`dismissUnavailable` as its `requestHint` / `dismissHintUnavailable`
 * actions, and calls `cancel` from every path that changes the board. All the mutable orchestration
 * state (the pending solve, the spinner timer) lives here rather than in the store closure.
 */
import { feedback } from '../audio/feedback';
import type { HintMove } from '../game/coreWasm';
import { solveMove, type SolveOutcome } from './solverWorker';
import type { GameStore } from './gameStore';

/**
 * Node budget for the on-demand hint A*, and for each position that "Go Back" tests. It bounds the MEMORY
 * of the search: 15-tube boards used 63 to 75 MB for this many nodes, and a phone ends a page that uses
 * too much. A computer needed up to 4.4 s for them, so {@link HINT_TIMEOUT_MS} bounds the wait on a slower device.
 */
export const HINT_NODE_BUDGET = 200_000;

/**
 * How long a player waits for a hint at most. Around ten seconds is the usual limit for holding
 * attention on one task, and a phone that computes for longer gets hot for an answer that the player
 * no longer waits for. Auto-solve keeps its own, longer limit, because an admin watches it on purpose.
 */
const HINT_TIMEOUT_MS = 10_000;

/** Wait this long before showing the hint spinner — a fast solve resolves first and never flashes it. */
const HINT_SPINNER_DELAY_MS = 500;

/**
 * Why the last hint request gave no move. `timeout`: the search stopped at its time or node limit, so a
 * hint may still exist. `no-move`: the core proved that no pour from here leads to a win.
 */
export type HintUnavailableReason = 'no-move' | 'timeout';

export interface HintDeps {
  get: () => GameStore;
  set: (partial: Partial<GameStore>) => void;
  /** Tally one hint taken into the persisted lifetime count (campaign.recordHint). */
  recordHint: () => void;
  /** Cancel any in-progress auto-solve — a hint and an auto-solve must not fight over the worker. */
  stopAutoSolve: () => void;
}

export interface HintController {
  /**
   * Surface one next pour toward a win and pulse those two tubes. The opening board of a baked level has
   * a committed answer. Each other board is solved on demand (no solver kept running). Does nothing when
   * the board isn't in play or a request already runs.
   */
  request: () => void;
  /**
   * Drop the pending request: no pulse, no penalty, no tally, no notice. The store calls this whenever
   * the board changes, because the answer would describe a board that is gone.
   */
  cancel: () => void;
  /** Dismiss the transient "no hint" popover early (the UI also auto-fades it after 2s). */
  dismissUnavailable: () => void;
}

export function createHint({ get, set, recordHint, stopAutoSolve }: HintDeps): HintController {
  // Ends the running solve, or null when none runs. Also the guard against a double tap, which would
  // otherwise start a second solve (and a duplicate `recordHint`) before the first answers.
  let cancelSolve: (() => void) | null = null;
  let spinnerTimer: ReturnType<typeof setTimeout> | null = null;

  /** Forget the running request and take its spinner down. */
  const standDown = () => {
    cancelSolve = null;
    if (spinnerTimer !== null) {
      clearTimeout(spinnerTimer);
      spinnerTimer = null;
    }
    if (get().hintLoading) set({ hintLoading: false });
  };

  const cancel = () => {
    if (!cancelSolve) return;
    cancelSolve();
    standDown();
  };

  const showUnavailable = (reason: HintUnavailableReason) => {
    set({ hintUnavailable: true, hintUnavailableReason: reason });
    feedback('invalid');
  };

  const showMove = (hint: HintMove) => {
    // Taking a hint caps this attempt's rating to 1 star (see `hintUsed`) and adds to the
    // persisted lifetime hint tally surfaced on the stats screen.
    recordHint();
    set({ hint, selected: null, hintUsed: true });
    feedback('select');
  };

  const request = () => {
    stopAutoSolve(); // don't let a hint and an auto-solve run fight over the shared worker
    const { current, hidden, funnels, ice, status, opening } = get();
    // Ignore re-taps while a hint is already in flight, and only hint a live board.
    if (status !== 'playing' || cancelSolve) return;
    // Clear any lingering "no hint" popover from a previous press.
    set({ hintUnavailable: false, hintUnavailableReason: null });

    // 34 of the 240 opening boards need more nodes than the budget allows.
    if (opening?.board === current) {
      showMove(opening.move);
      return;
    }

    // Show the spinner only if the solve is slow. The timer can fire because the heavy work runs
    // off-thread in the worker. A fast hint resolves first and cancels it, so the button never
    // flickers a spinner for the common instant case.
    spinnerTimer = setTimeout(() => {
      spinnerTimer = null;
      set({ hintLoading: true });
    }, HINT_SPINNER_DELAY_MS);

    let settled = false;
    const finish = (outcome: SolveOutcome) => {
      settled = true;
      standDown();
      // The move is optimal for the board that was sent, and wrong for any other. `cancel` covers the
      // known paths, and this check covers a path that forgets to call it.
      if (get().current !== current) return;
      switch (outcome.kind) {
        case 'move':
          showMove(outcome.move);
          break;
        case 'none':
          showUnavailable('no-move');
          break;
        case 'timeout':
          showUnavailable('timeout');
          break;
        case 'superseded':
          break; // another solve took the worker: there is no verdict to report
      }
    };

    const cancelThis = solveMove(
      { state: current, overlays: { hidden, funnels, ice }, maxNodes: HINT_NODE_BUDGET },
      HINT_TIMEOUT_MS,
      finish,
    );
    // Without a worker, `finish` has already run.
    if (!settled) cancelSolve = cancelThis;
  };

  const dismissUnavailable = () => {
    if (get().hintUnavailable) set({ hintUnavailable: false, hintUnavailableReason: null });
  };

  return { request, cancel, dismissUnavailable };
}
