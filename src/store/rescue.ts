/**
 * The "Go Back" controller: at a dead end, find a board of this attempt that the player can still win,
 * and put it back in play. It is shaped like the hint controller (`./hint.ts`). The store exposes
 * `request` / `cancel` as its `goBack` / `cancelGoBack` actions, and also calls `cancel` from each path
 * that changes the board.
 */
import { rewindTo, type Rewound } from './attempt';
import type { GameStore } from './gameStore';
import { HINT_NODE_BUDGET } from './hint';
import { solveMove, type SolveOutcome } from './solverWorker';

/** What a search says about one position. `unknown`: it stopped early, so the position proves nothing. */
export type Verdict = 'winnable' | 'lost' | 'unknown';

export type WayBack =
  /** This position, counted in pours, is proven winnable. */
  | { kind: 'position'; index: number }
  /** The first pour is proven to be the mistake, so only the opening board can be won. */
  | { kind: 'restart' }
  /** Neither has a proof. */
  | { kind: 'timeout' };

/**
 * Find the last position that can be won. Position `i` is the board after `i` pours. Position 0 can always
 * be won and position `pours` is lost, and no pour makes a lost position winnable.
 *
 * It looks back from the end in steps that double, because a board near the end is small and a player can
 * notice a mistake soon. From the first winnable position, a binary search looks for the last one. An
 * `unknown` position only moves the search to an earlier one. The answer can thus be earlier than the
 * true last position, but it always has a proof.
 */
export async function findWayBack(
  pours: number,
  probe: (index: number) => Promise<Verdict>,
): Promise<WayBack> {
  let winnable = 0;
  let bound = pours;
  let step = 1;
  let firstPourLost = false;
  while (bound - winnable > 1) {
    const index = winnable === 0 && bound > step ? bound - step : Math.floor((winnable + bound) / 2);
    step *= 2;
    const verdict = await probe(index);
    if (verdict === 'winnable') {
      winnable = index;
    } else {
      bound = index;
      firstPourLost = index === 1 && verdict === 'lost';
    }
  }
  if (winnable > 0) return { kind: 'position', index: winnable };
  return { kind: firstPourLost ? 'restart' : 'timeout' };
}

/** How long the whole search runs at most. The same limit as for a hint. */
const RESCUE_TIMEOUT_MS = 10_000;

/** What the last "Go Back" gave: a winnable board, a free restart, or no proof in time. */
export type RescueResult = 'found' | 'restarted' | 'timeout';

const VERDICTS: Record<Exclude<SolveOutcome['kind'], 'superseded'>, Verdict> = {
  move: 'winnable',
  none: 'lost',
  timeout: 'unknown',
};

type RescueState = Pick<
  GameStore,
  | 'status'
  | 'current'
  | 'hidden'
  | 'funnels'
  | 'ice'
  | 'history'
  | 'hiddenHistory'
  | 'moves'
  | 'undos'
  | 'rescuing'
  | 'rescueResult'
>;

type RescueFields = Pick<GameStore, 'rescuing' | 'rescueResult'>;

export interface RescueDeps {
  get: () => RescueState;
  set: (partial: Partial<RescueFields>) => void;
  /** Put an earlier board of this attempt in play. */
  commit: (change: Rewound & Pick<GameStore, 'hintUsed' | 'rescueResult'>) => void;
  /** The ordinary restart, which costs nothing. */
  restart: (fields: Pick<GameStore, 'rescueResult'>) => void;
}

export interface RescueController {
  /** Start the search. Does nothing unless the attempt is at a dead end after two or more pours. */
  request: () => void;
  /** End the search with no change and no message. */
  cancel: () => void;
}

export function createRescue({ get, set, commit, restart }: RescueDeps): RescueController {
  // Ends the running search, or null when none runs.
  let stopSearch: (() => void) | null = null;

  const cancel = () => {
    if (!stopSearch) return;
    stopSearch();
    stopSearch = null;
    set({ rescuing: false });
  };

  const apply = (way: WayBack) => {
    switch (way.kind) {
      case 'position':
        // The price is that of the same undos, and the limit of 1 star that a hint also sets.
        commit({ ...rewindTo(get(), way.index), hintUsed: true, rescueResult: 'found' });
        break;
      case 'restart':
        restart({ rescueResult: 'restarted' });
        break;
      case 'timeout':
        set({ rescueResult: 'timeout' });
        break;
    }
  };

  const request = () => {
    const { status, current, history, hiddenHistory, funnels, ice } = get();
    // After one pour, Restart gives the same board for free.
    if (stopSearch || (status !== 'deadlocked' && status !== 'stuck') || history.length < 2) return;

    const deadline = performance.now() + RESCUE_TIMEOUT_MS;
    let stopProbe = () => {};
    // A promise of a stopped search stays open, so nothing after it runs.
    const probe = (index: number) =>
      new Promise<Verdict>((resolve) => {
        const ask = () => {
          const state = history[index];
          const hidden = hiddenHistory[index];
          const timeLeft = deadline - performance.now();
          if (!state || !hidden || timeLeft <= 0) {
            resolve('unknown');
            return;
          }
          stopProbe = solveMove(
            { state, overlays: { hidden, funnels, ice }, maxNodes: HINT_NODE_BUDGET },
            timeLeft,
            (outcome) => {
              if (outcome.kind === 'superseded') cancel();
              else resolve(VERDICTS[outcome.kind]);
            },
          );
        };
        // Without a worker, a solve blocks the page. The timer lets it draw and take a tap in between.
        const timer = setTimeout(ask, 0);
        stopProbe = () => clearTimeout(timer);
      });

    const stopThis = () => stopProbe();
    stopSearch = stopThis;
    set({ rescuing: true, rescueResult: null });

    void findWayBack(history.length, probe).then((way) => {
      // The search was cancelled after its last answer.
      if (stopSearch !== stopThis) return;
      cancel();
      // Each path that changes the board calls `cancel`. This check covers a path that forgets it.
      if (get().current === current) apply(way);
    });
  };

  return { request, cancel };
}
