import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';
import { useGameStore } from './gameStore';
import { useOnboarding } from './onboarding';
import { useSettings } from './settings';
import { BAKED_LEVEL_COUNT, getLevel } from '../game/levelLoader';
import { wasmStuck } from '../game/coreWasm';
import { emptyGrid } from '../game/hidden';
import { board, color } from '../test/board';
import { legalPours, reachableClosure, solveViaHints } from '../test/core';
import { flushLoad, playBoard, resetStore } from '../test/store';
import { todayKey } from '../game/daily';

const store = () => useGameStore.getState();

// The store loads levels through `getLevel`, so the reference board comes from there too (a baked
// board for level 1, not a fresh generation). Baked levels carry no stored solution, so we derive a
// winning line by following the core's own hints; the moves are tube indices, so the line replays
// cleanly on the store's recolored copy of the same layout. The displayed colors are randomized per
// load (see recolor.ts), so board comparisons go through `sameLayout`, which checks equality up to a
// consistent color renaming rather than exact ids.
const LEVEL = 1;
const reference = getLevel(LEVEL);
const referenceSolution = solveViaHints(reference.state)!;
if (referenceSolution == null) throw new Error('expected the level-1 board to be hint-solvable');

// Live (un-baked) levels past the campaign: generated on demand, so they carry a stored solution and
// drive the loading spinner. The plateau clamps to the last chapter, whose SIGNATURE mechanic is ice —
// hidden is only seasoned in there (light density), so not every tail board carries it. We therefore
// scan for live levels that actually conceal something rather than assuming a fixed offset does. (Scan
// is cheap: `getLevel` is memoized and most boards still conceal at least one cell.)
function liveLevelsWithHidden(count: number): number[] {
  const found: number[] = [];
  for (let level = BAKED_LEVEL_COUNT + 1; found.length < count && level <= BAKED_LEVEL_COUNT + 400; level++) {
    if (getLevel(level).hidden.some((col) => col.some(Boolean))) found.push(level);
  }
  return found;
}
const liveHidden = liveLevelsWithHidden(2);
if (liveHidden.length < 2) throw new Error('expected at least two live levels that conceal a cell');
const [LIVE_HIDDEN, LIVE_HIDDEN_2] = liveHidden as [number, number];

/** Whether two boards are identical up to a consistent 1:1 color renaming (what recolor does). */
function sameLayout(a: string[][], b: string[][]): boolean {
  if (a.length !== b.length) return false;
  const fwd = new Map<string, string>();
  const rev = new Map<string, string>();
  for (let i = 0; i < a.length; i++) {
    if (a[i]!.length !== b[i]!.length) return false;
    for (let j = 0; j < a[i]!.length; j++) {
      const x = a[i]![j]!;
      const y = b[i]![j]!;
      if ((fwd.has(x) && fwd.get(x) !== y) || (rev.has(y) && rev.get(y) !== x)) return false;
      fwd.set(x, y);
      rev.set(y, x);
    }
  }
  return true;
}

beforeEach(resetStore);

/** Three rubies and a loose one: pour tube 1 onto tube 0 to win in one move. */
const onePourFromWin = () => board([['ruby', 'ruby', 'ruby'], ['ruby'], []], 4);

/** Drive a list of engine moves through the tap interface (select source, tap target). */
function playSolution() {
  for (const move of referenceSolution) {
    store().tapBottle(move.from);
    store().tapBottle(move.to);
  }
}

describe('loadLevel', () => {
  it('starts in the playing state with the level and its optimal reference', () => {
    const s = store();
    expect(s.status).toBe('playing');
    expect(s.level).toBe(LEVEL);
    expect(s.optimal).toBe(reference.optimal);
    // `initial` keeps the canonical colors; the displayed board is a recoloring of the same layout.
    expect(s.initial.bottles).toEqual(reference.state.bottles);
    expect(sameLayout(s.current.bottles, reference.state.bottles)).toBe(true);
    expect(s.history).toHaveLength(0);
    expect(s.selected).toBeNull();
  });
});

describe('progression', () => {
  it('records a best score on win and advances with nextLevel', () => {
    for (const move of referenceSolution) {
      store().tapBottle(move.from);
      store().tapBottle(move.to);
    }
    expect(store().status).toBe('won');
    expect(store().best).toBe(referenceSolution.length);

    store().nextLevel();
    expect(store().level).toBe(LEVEL + 1);
    expect(store().status).toBe('playing');
    expect(store().moves).toHaveLength(0);
  });

  it('startOver wipes progress and returns to level 1', () => {
    store().loadLevel(5);
    expect(store().level).toBe(5);
    store().startOver();
    expect(store().level).toBe(1);
  });

  it('startOver is a clean-slate reset — wipes ALL storage and resets every in-memory store', () => {
    // Seed a thoroughly played-through, customized state across every storage key.
    store().loadLevel(5);
    useSettings.setState({ seenChapters: [1] });
    useOnboarding.getState().markSeen(['hidden']);
    useSettings.getState().dismissPatternsNudge();
    useSettings.getState().setSoundVolume(0.2);
    useSettings.getState().setMusicVolume(0.5);
    localStorage.setItem('magic-color:install-dismissed:v1', '5');
    // A key belonging to somebody else on the same origin — the app is built with `base: './'`, so it
    // can be served from a shared origin, and resetting OUR progress must not take a co-tenant's
    // data with it.
    localStorage.setItem('some-other-key', 'x');

    store().startOver();

    // Back at the very beginning...
    expect(store().level).toBe(1);
    expect(store().furthest).toBe(1);
    // ...with only a fresh default progress blob left in our namespace (re-persisted as level 1
    // loads); every other key we own — settings, install dismissal — is gone, while the foreign key
    // is untouched.
    expect(localStorage.getItem('magic-color:settings:v1')).toBeNull();
    expect(localStorage.getItem('magic-color:onboarding:v1')).toBeNull();
    expect(localStorage.getItem('magic-color:install-dismissed:v1')).toBeNull();
    expect(localStorage.getItem('some-other-key')).toBe('x');
    const progress = JSON.parse(localStorage.getItem('magic-color:v1') ?? '{}') as {
      current: number;
      best: Record<number, number>;
    };
    expect(progress.current).toBe(1);
    expect(progress.best).toEqual({});
    // ...and every in-memory setting is back to its factory default, preferences included.
    const s = useSettings.getState();
    expect(s.seenChapters).toEqual([]);
    expect(useOnboarding.getState().seenMechanics).toEqual([]);
    expect(s.patternsNudged).toBe(false);
    expect(s.soundVolume).toBeCloseTo(0.8);
    expect(s.musicVolume).toBe(0);
    expect(s.patterns).toBe(false);
  });
});

describe('illegal-tap shake signal (U7)', () => {
  // tube 0 tops ruby; tube 1 is a CAPPED full tube of sapphire (can't receive a pour and can't be
  // picked up as a source); tube 2 is empty. Pouring 0 → 1 is illegal AND tube 1 isn't selectable, so
  // the core returns the "invalid" deselect. 0 → 2 is legal; tapping 0 again just deselects.
  const full = ['sapphire', 'sapphire', 'sapphire', 'sapphire'];
  const setup = () => playBoard(board([['ruby', 'ruby'], full, []], 4));

  it('flags the rejected tube and bumps the nonce on an illegal pour', () => {
    setup();
    store().tapBottle(0); // select the ruby source
    store().tapBottle(1); // illegal: pour ruby onto sapphire
    expect(store().selected).toBeNull(); // the illegal tap deselects
    expect(store().rejectedTube).toBe(1);
    expect(store().rejectedNonce).toBe(1);
  });

  it('re-triggers (bumps the nonce again) when the same tube is rejected twice', () => {
    setup();
    store().tapBottle(0);
    store().tapBottle(1);
    store().tapBottle(0);
    store().tapBottle(1);
    expect(store().rejectedTube).toBe(1);
    expect(store().rejectedNonce).toBe(2);
  });

  it('does not flag a plain deselect (re-tapping the selected tube)', () => {
    setup();
    store().tapBottle(0); // select
    store().tapBottle(0); // deselect — not a rejection
    expect(store().selected).toBeNull();
    expect(store().rejectedTube).toBeNull();
    expect(store().rejectedNonce).toBe(0);
  });

  it('does not flag a legal pour', () => {
    setup();
    store().tapBottle(0); // select ruby
    store().tapBottle(2); // legal pour into the empty tube
    expect(store().rejectedNonce).toBe(0);
  });
});

describe('win: new-best flag (U2)', () => {
  // Put the store one pour from a win in campaign mode, with a given prior best mirrored in. The
  // winning pour scores 1 move; `prevBest` is read from the mirrored `best` field before the record.
  const oneFromWin = (best: number | null) =>
    playBoard(onePourFromWin(), { best, optimal: 1, twoStarMax: 2 });

  it('flags newBest when the run beats a prior (suboptimal) best', () => {
    oneFromWin(5);
    store().tapBottle(1);
    store().tapBottle(0);
    expect(store().status).toBe('won');
    expect(store().newBest).toBe(true);
  });

  it('does not flag newBest on a first-ever clear (nothing to beat)', () => {
    oneFromWin(null);
    store().tapBottle(1);
    store().tapBottle(0);
    expect(store().status).toBe('won');
    expect(store().newBest).toBe(false);
  });

  it('does not flag newBest when the run only ties the prior best', () => {
    oneFromWin(1);
    store().tapBottle(1);
    store().tapBottle(0);
    expect(store().status).toBe('won');
    expect(store().newBest).toBe(false);
  });

  it('clears newBest on the next board load', () => {
    oneFromWin(5);
    store().tapBottle(1);
    store().tapBottle(0);
    expect(store().newBest).toBe(true);
    store().loadLevel(1);
    expect(store().newBest).toBe(false);
  });
});

describe('live-level loading state (drives the spinner)', () => {
  it('loads baked levels synchronously with no loading flash', () => {
    store().loadLevel(1); // baked
    expect(store().loading).toBe(false);
  });

  it('flags loading synchronously for a live level, then clears it after generation', async () => {
    store().loadLevel(LIVE_HIDDEN); // live tail — deferred generation
    // Header info updates immediately so the spinner screen shows the right level…
    expect(store().loading).toBe(true);
    expect(store().level).toBe(LIVE_HIDDEN);
    // …and the board arrives once generation finishes.
    await flushLoad();
    expect(store().loading).toBe(false);
    expect(store().current.bottles.length).toBeGreaterThan(0);
  });

  // The overlay is driven by `status` alone, so a terminal status surviving into the spinner window
  // leaves the win / game-over panel sitting on top of the spinner for the whole ~1–2s generation —
  // "Next Board" then reads as a dead button. The attempt fields have to go with it: the toolbar and
  // the live star preview would otherwise describe (and act on) the board that was just replaced.
  it('retires the outgoing attempt the moment a live load starts', () => {
    useGameStore.setState({
      status: 'won',
      moves: [{ from: 0, to: 1 }] as never,
      undos: 2,
      history: [store().current],
      hiddenHistory: [store().hidden],
      hintUsed: true,
      hintUnavailable: true,
      newBest: true,
      rejectedTube: 1,
      rejectedNonce: 4,
    });
    store().loadLevel(LIVE_HIDDEN);

    expect(store().loading).toBe(true);
    expect(store().status).toBe('playing'); // no stale overlay over the spinner
    expect(store().moves).toEqual([]);
    expect(store().undos).toBe(0);
    expect(store().history).toEqual([]);
    expect(store().hiddenHistory).toEqual([]);
    expect(store().hintUsed).toBe(false);
    expect(store().hintUnavailable).toBe(false);
    expect(store().newBest).toBe(false);
    expect(store().rejectedTube).toBeNull();
    expect(store().rejectedNonce).toBe(0);
  });

  it('clears a won status when the endless mode re-rolls, without dropping the streak', async () => {
    useGameStore.setState({ mode: 'endless', endlessStreak: 3, status: 'won' });
    store().nextLevel();
    expect(store().loading).toBe(true);
    expect(store().status).toBe('playing');
    expect(store().endlessStreak).toBe(3); // the streak survives the re-roll
    await flushLoad();
    expect(store().loading).toBe(false);
  });

  it('clears a won status when the daily starts behind the spinner', () => {
    useGameStore.setState({ status: 'won' });
    store().playDaily();
    expect(store().loading).toBe(true);
    expect(store().status).toBe('playing');
  });

  // Every path that raises the spinner must retire the status with it — one missed path is one
  // route back to a win panel stranded over the loader.
  it.each([
    ['playRandom', () => store().playRandom()],
    ['loadRandom', () => store().loadRandom(7)],
    ['reloadBoard (live)', () => store().reloadBoard()],
  ])('%s clears a terminal status behind the spinner', (_label, act) => {
    store().loadLevel(LIVE_HIDDEN); // put a LIVE board in play so reloadBoard takes the spinner path
    useGameStore.setState({ status: 'deadlocked', loading: false });
    act();
    expect(store().loading).toBe(true);
    expect(store().status).toBe('playing');
  });
});

describe('post-campaign "Play Random" mode', () => {
  it('enters endless mode (deferred, spinner) and generates a board', async () => {
    store().playRandom();
    expect(store().mode).toBe('endless');
    expect(store().loading).toBe(true);
    expect(store().endlessStreak).toBe(0);
    await flushLoad();
    expect(store().loading).toBe(false);
    expect(store().current.bottles.length).toBeGreaterThan(0);
  });

  it('counts an endless win toward the streak and persists the best', () => {
    // Put the store in endless mode one pour from a win (a plain, fully-revealed board).
    playBoard(onePourFromWin(), {
      mode: 'endless',
      endlessStreak: 2,
      endlessBestStreak: 2,
      optimal: 1,
    });
    store().tapBottle(1); // pour the lone ruby onto the stack → completes the board
    store().tapBottle(0);
    expect(store().status).toBe('won');
    expect(store().endlessStreak).toBe(3);
    expect(store().endlessBestStreak).toBeGreaterThanOrEqual(3);
  });

  it('returns to campaign mode when a level is loaded', async () => {
    store().playRandom();
    await flushLoad(); // let the deferred endless board finish (no dangling timer)
    expect(store().mode).toBe('endless');
    store().loadLevel(1); // baked — synchronous
    expect(store().mode).toBe('campaign');
  });
});

describe('daily challenge mode', () => {
  it("enters daily mode (deferred, spinner) and generates today's board", async () => {
    store().playDaily();
    expect(store().mode).toBe('daily');
    expect(store().loading).toBe(true);
    expect(store().dailyKey).toBe(todayKey());
    await flushLoad();
    expect(store().loading).toBe(false);
    expect(store().current.bottles.length).toBeGreaterThan(0);
  });

  it('records a daily win (result + streak) and does not touch campaign records', () => {
    playBoard(onePourFromWin(), { mode: 'daily', dailyKey: todayKey(), optimal: 1, twoStarMax: 3 });
    store().tapBottle(1); // pour the lone ruby onto the stack → completes the board in 1 move
    store().tapBottle(0);
    expect(store().status).toBe('won');
    expect(store().dailyResult).toEqual({ stars: 3, moves: 1, late: false });
    expect(store().dailyStreak).toBe(1);
  });

  // `dailyResult`/`dailyStreak` are date-derived but the store is built once, and an installed PWA
  // can sit through 00:00 UTC — after which the snapshot describes YESTERDAY, so Home keeps showing
  // a ✓ "solved today" for a day the player hasn't touched.
  it('refreshDaily re-reads the record after a UTC rollover', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2025-03-14T12:00:00Z'));
      const solvedKey = todayKey();
      playBoard(onePourFromWin(), { mode: 'daily', dailyKey: solvedKey, optimal: 1, twoStarMax: 3 });
      store().tapBottle(1);
      store().tapBottle(0);
      expect(store().dailyResult).toEqual({ stars: 3, moves: 1, late: false }); // solved on the 27th

      // Midnight UTC passes with the app still open: the 15th's daily is untouched.
      vi.setSystemTime(new Date('2025-03-15T00:30:00Z'));
      expect(todayKey()).not.toBe(solvedKey);
      store().refreshDaily();
      expect(store().dailyResult).toBeNull(); // no ✓ for a day that hasn't been played
      expect(store().dailyStreak).toBe(1); // …but yesterday still carries the streak
    } finally {
      vi.useRealTimers();
    }
  });

  it("a win on yesterday's board after the UTC rollover does not count as solved today", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2025-03-15T00:30:00Z'));
      playBoard(onePourFromWin(), { mode: 'daily', dailyKey: '2025-03-14', optimal: 1, twoStarMax: 3 });
      store().tapBottle(1);
      store().tapBottle(0);
      expect(store().status).toBe('won');
      expect(store().dailyResult).toBeNull();
      expect(store().dailyStreak).toBe(1); // the win still counts for the day of its board
    } finally {
      vi.useRealTimers();
    }
  });

  describe('a board of a past day', () => {
    const today = '2026-07-10';
    const yesterday = '2026-07-09';

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(`${today}T12:00:00Z`));
    });
    afterEach(() => vi.useRealTimers());

    /** Open the daily of `key`, or today's as the Home button does. */
    const open = async (key?: string) => {
      store().playDaily(key);
      await flushLoad();
      expect(store()).toMatchObject({ loading: false, mode: 'daily' });
    };
    /** Win the open daily with a score of `moves`. */
    const win = (moves = 1) => {
      playBoard(onePourFromWin(), { optimal: 1, twoStarMax: 3, undos: moves - 1 });
      store().tapBottle(1);
      store().tapBottle(0);
      expect(store().status).toBe('won');
    };

    it('records the win for its own day, and leaves today and the streak alone', async () => {
      await open();
      win();
      expect(store().dailyStreak).toBe(1);

      await open(yesterday);
      expect(store()).toMatchObject({ dailyKey: yesterday, dailyLate: true });
      win(2);
      expect(store()).toMatchObject({
        dailyStreak: 1,
        dailyResult: { stars: 3, moves: 1, late: false },
        dailyResults: {
          [today]: { stars: 3, moves: 1, late: false },
          [yesterday]: { stars: 2, moves: 2, late: true },
        },
      });
    });

    it('is on time when it started before midnight UTC and ends after it', async () => {
      vi.setSystemTime(new Date(`${yesterday}T23:58:00Z`));
      await open();
      vi.setSystemTime(new Date(`${today}T00:03:00Z`));
      store().restart(); // the same board, so still the same start
      win();
      expect(store().dailyResults).toEqual({ [yesterday]: { stars: 3, moves: 1, late: false } });
      expect(store()).toMatchObject({ dailyStreak: 1, dailyResult: null });
    });

    it('stays on time when the player taps its day after midnight UTC without a pour before', async () => {
      vi.setSystemTime(new Date(`${yesterday}T23:58:00Z`));
      await open();
      const { current } = store();
      vi.setSystemTime(new Date(`${today}T00:03:00Z`));
      await open(yesterday);
      expect(store()).toMatchObject({ dailyKey: yesterday, dailyLate: false });
      expect(store().current).toBe(current);
      await open(); // "Daily Challenge" still opens the board of today
      expect(store()).toMatchObject({ dailyKey: today, dailyLate: false });
    });

    it('is late when the tap comes after midnight UTC, also from a calendar that is out of date', async () => {
      vi.setSystemTime(new Date(`${today}T00:00:00Z`));
      await open(yesterday);
      win();
      expect(store()).toMatchObject({ dailyStreak: 0, dailyResults: { [yesterday]: { late: true } } });
    });

    it('a replay improves an on-time result, and the day stays on time', async () => {
      vi.setSystemTime(new Date(`${yesterday}T12:00:00Z`));
      await open();
      win(3);
      vi.setSystemTime(new Date(`${today}T12:00:00Z`));
      await open(yesterday);
      win(4); // worse
      expect(store().dailyResults[yesterday]).toEqual({ stars: 2, moves: 3, late: false });
      await open(yesterday);
      win(1);
      expect(store().dailyResults[yesterday]).toEqual({ stars: 3, moves: 1, late: false });
      expect(store().dailyStreak).toBe(1);
    });

    it("does not make today's board late after it", async () => {
      await open(yesterday);
      await open();
      win();
      expect(store()).toMatchObject({ dailyKey: today, dailyStreak: 1 });
    });
  });

  it('nextLevel is a no-op in daily mode (the win overlay offers Share/Home instead)', () => {
    store().loadLevel(1); // back to a known baked board
    useGameStore.setState({ mode: 'daily', dailyKey: todayKey() });
    const before = store().current;
    store().nextLevel();
    expect(store().current).toBe(before);
    expect(store().mode).toBe('daily');
  });

  it('flows into the random mode (not a campaign level 61) after the last baked level', async () => {
    // Land on the final baked level and clear it the cheap way: set a trivially-winnable board.
    store().loadLevel(BAKED_LEVEL_COUNT);
    playBoard(onePourFromWin(), { optimal: 1 });
    store().tapBottle(1);
    store().tapBottle(0);
    expect(store().status).toBe('won');
    expect(store().campaignComplete).toBe(true);
    // The frontier never advances past the baked campaign.
    expect(store().furthest).toBe(BAKED_LEVEL_COUNT);

    store().nextLevel();
    expect(store().mode).toBe('endless');
    expect(store().level).toBe(BAKED_LEVEL_COUNT); // not a phantom 61
    await flushLoad();
    expect(store().loading).toBe(false);
    expect(store().current.bottles.length).toBeGreaterThan(0);
  });
});

describe('cap-aware deadlock detection', () => {
  const commitBoard = (bottles: string[][]) => {
    playBoard(board(bottles, 2));
    store().restart(); // commits `initial` and recomputes status
  };

  it('flags deadlock when only capped tubes could "move" (no real player move)', () => {
    // ruby tube is capped; the other two are full, mismatched, and there is no empty — so the
    // player is stuck even though a naive check might count the capped tube as movable.
    commitBoard([
      ['ruby', 'ruby'], // capped
      ['amber', 'teal'],
      ['teal', 'amber'],
    ]);
    expect(store().status).toBe('deadlocked');
  });

  it('stays playing when a non-capped tube can still pour (capped tube ignored, not counted)', () => {
    commitBoard([['ruby', 'ruby'], ['emerald', 'sapphire'], ['sapphire', 'emerald'], []]);
    expect(store().status).toBe('playing');
  });
});

describe('capped (finished) tubes', () => {
  it('cannot be selected, poured out of, or poured into', () => {
    playBoard(
      board(
        [
          ['ruby', 'ruby', 'ruby', 'ruby'], // full single color -> capped
          ['amber', 'amber'],
        ],
        4,
      ),
    );

    // Tapping the capped tube selects nothing.
    store().tapBottle(0);
    expect(store().selected).toBeNull();

    // Selecting the other tube then tapping the capped one neither pours nor reselects it.
    store().tapBottle(1);
    expect(store().selected).toBe(1);
    store().tapBottle(0);
    expect(store().selected).toBeNull();
    expect(store().moves).toHaveLength(0); // no pour into the capped tube
  });
});

describe('frozen tubes (chapter 3)', () => {
  it('a frozen tube cannot be poured from, and thaws when its trigger color is capped', () => {
    // Tube 0 is full ruby but frozen with trigger teal; teal is not yet capped, so tube 0 is inert.
    // Capping teal (pouring the two loose teal cells together) thaws tube 0 and completes the board.
    const ice = [[color('teal'), color('teal')], [null], [null]];
    playBoard(board([['ruby', 'ruby'], ['teal'], ['teal']], 2), { ice, optimal: 1 });

    // The frozen tube has nothing pourable → tapping it selects nothing.
    store().tapBottle(0);
    expect(store().selected).toBeNull();

    // Cap teal by stacking the two loose teal cells → tube 0 thaws and the board is won.
    store().tapBottle(2);
    store().tapBottle(1);
    expect(store().status).toBe('won');
  });

  it('does not count a board with frozen ice as won, even if structurally sorted', () => {
    // Both tubes are structurally complete, but tube 0 holds ice whose trigger color ('amber')
    // appears nowhere on the board, so it can never cap — the board is NOT won (a genuine
    // deadlock, nothing thaws it). Status is recomputed through `undo` rather than `restart`:
    // undo commits the prior board verbatim (no recolor), so the trigger's absence is stable.
    // (Pre-F6 this used a fake non-palette trigger to survive restart's re-roll; the wasm
    // boundary only encodes palette ids, and undo makes the trick unnecessary.)
    const frozen = board(
      [
        ['ruby', 'ruby'],
        ['teal', 'teal'],
      ],
      2,
    );
    const ice = [
      [color('amber'), color('amber')],
      [null, null],
    ];
    playBoard(frozen, {
      ice,
      history: [frozen], // undo target: the same sorted-but-frozen board
      hiddenHistory: [emptyGrid(frozen)],
      moves: [{ from: 0, to: 1, count: 1, color: color('ruby') }],
      optimal: 1,
    });
    store().undo(); // recomputes status from the committed board, without recoloring
    expect(store().status).not.toBe('won');
  });
});

describe('hidden colors (chapter 1)', () => {
  const anyHidden = (g: boolean[][]) => g.some((col) => col.some(Boolean));

  it('chapter-0 levels conceal nothing; chapter-1 levels do', async () => {
    store().loadLevel(1); // baked — synchronous
    expect(anyHidden(store().hidden)).toBe(false);
    store().loadLevel(LIVE_HIDDEN); // live tail — deferred
    await flushLoad();
    expect(anyHidden(store().hidden)).toBe(true);
  });

  // The key guarantee: even though pours are capped to the visible run, a hidden level is
  // still beatable. We drive the full-info solution as repeated capped pours — each concealed
  // cell in a run is the same color, so it reveals and pours on the next tap.
  it.each([LIVE_HIDDEN, LIVE_HIDDEN_2])(
    'hidden level %i is solvable through the capped tap interface',
    async (level) => {
      store().loadLevel(level);
      await flushLoad();
      expect(anyHidden(store().hidden)).toBe(true);

      // The store loads this level via `getLevel`, so drive that exact board's solution.
      for (const move of getLevel(level).solution) {
        for (let k = 0; k < move.count; k++) {
          const before = store().moves.length;
          store().tapBottle(move.from);
          store().tapBottle(move.to);
          if (store().moves.length === before) break; // visible run exhausted for this move
        }
        const sel = store().selected;
        if (sel !== null) store().tapBottle(sel); // clear any dangling selection
      }

      expect(store().status).toBe('won');
      expect(anyHidden(store().hidden)).toBe(false); // everything revealed by the end
    },
  );

  it('a pour snapshots concealment and undo restores it; restart re-conceals', async () => {
    store().loadLevel(LIVE_HIDDEN);
    await flushLoad();
    const initialHidden = store().hidden;
    const concealedCount = (g: boolean[][]) => g.reduce((n, col) => n + col.filter(Boolean).length, 0);
    const startConcealed = concealedCount(initialHidden);
    const first = getLevel(LIVE_HIDDEN).solution[0]!;

    store().tapBottle(first.from);
    store().tapBottle(first.to);
    expect(store().hiddenHistory).toHaveLength(1);

    store().undo();
    expect(store().hiddenHistory).toHaveLength(0);
    expect(store().hidden).toEqual(initialHidden); // undo restores the grid exactly (no reshuffle)

    // Reveal something, then restart should bring concealment back to the start.
    store().tapBottle(first.from);
    store().tapBottle(first.to);
    store().restart();
    // Restart reshuffles tube order, so the grid isn't identical — but it re-conceals every cell,
    // restoring the starting count of concealed cells.
    expect(concealedCount(store().hidden)).toBe(startConcealed);
    expect(store().hiddenHistory).toHaveLength(0);
  });
});

describe('tapBottle selection', () => {
  it('selects a non-empty bottle, ignores empty bottles', () => {
    const emptyIndex = store().current.bottles.findIndex((b) => b.length === 0);
    store().tapBottle(emptyIndex);
    expect(store().selected).toBeNull();

    const fullIndex = store().current.bottles.findIndex((b) => b.length > 0);
    store().tapBottle(fullIndex);
    expect(store().selected).toBe(fullIndex);
  });

  it('deselects when the same bottle is tapped twice', () => {
    const i = store().current.bottles.findIndex((b) => b.length > 0);
    store().tapBottle(i);
    store().tapBottle(i);
    expect(store().selected).toBeNull();
  });
});

describe('pour via taps', () => {
  it('records history and a move when a legal pour is tapped', () => {
    const first = referenceSolution[0]!;
    store().tapBottle(first.from);
    store().tapBottle(first.to);
    expect(store().history).toHaveLength(1);
    expect(store().moves).toHaveLength(1);
    expect(store().selected).toBeNull();
  });

  it('playing the stored solution reaches the won state', () => {
    playSolution();
    expect(store().status).toBe('won');
  });
});

describe('undo / restart', () => {
  it('undo reverts the last pour', () => {
    const before = store().current.bottles;
    const first = referenceSolution[0]!;
    store().tapBottle(first.from);
    store().tapBottle(first.to);
    store().undo();
    expect(store().current.bottles).toEqual(before);
    expect(store().history).toHaveLength(0);
    expect(store().moves).toHaveLength(0);
  });

  it('undo is a no-op with empty history', () => {
    store().undo();
    expect(store().history).toHaveLength(0);
  });

  it('restart returns to the same puzzle (re-rolling colors and tube order)', () => {
    playSolution();
    store().restart();
    expect(store().status).toBe('playing');
    expect(store().history).toHaveLength(0);
    // The board is recolored AND its tubes reordered, so positions/ids differ — but it's the same
    // puzzle and stays winnable (recolor is a color bijection and shuffle a tube permutation —
    // structure preservation is pinned by recolor.test/shuffle.test; the store's `optimal`
    // metadata is untouched by restart, asserted above via loadLevel).
    expect(solveViaHints(store().current, store())).not.toBeNull();
  });

  it('restart forgets the boards that the last attempt visited', () => {
    const first = referenceSolution[0]!;
    store().tapBottle(first.from);
    store().tapBottle(first.to);
    expect(wasmStuck.visitedCount()).toBe(2);
    store().restart();
    expect(wasmStuck.visitedCount()).toBe(1); // only the new start board
  });

  it('restart moves the tubes', () => {
    const r = 'ruby';
    playBoard(board([[r], [r, r], [r, r, r], ['teal', r], []], 4));
    vi.spyOn(Math, 'random').mockReturnValue(0); // the shuffle then moves the first tube to the end
    try {
      store().restart();
      expect(store().current.bottles.map((b) => b.length)).toEqual([2, 3, 2, 0, 1]);
    } finally {
      vi.restoreAllMocks();
    }
  });

  // Restart bumps `boardNonce`, which remounts every tube — and a tube mounts shaking if it's still
  // holding a non-zero reject token, so a rejection left over from the previous attempt would make a
  // random tube twitch on the fresh board.
  it('restart disarms a pending reject shake', () => {
    useGameStore.setState({ rejectedTube: 2, rejectedNonce: 3 });
    const nonceBefore = store().boardNonce;
    store().restart();
    expect(store().boardNonce).toBe(nonceBefore + 1); // the tubes really do remount
    expect(store().rejectedTube).toBeNull();
    expect(store().rejectedNonce).toBe(0);
  });
});

describe('hint', () => {
  it('surfaces a hint that pulses two distinct tubes and marks the attempt', () => {
    store().requestHint();
    const h = store().hint;
    expect(h).not.toBeNull();
    expect(h!.from).not.toBe(h!.to);
    expect(store().hintUsed).toBe(true);
  });

  it('dismisses the pulse on the next tap but keeps the penalty for the attempt', () => {
    store().requestHint();
    const h = store().hint!;
    // The hinted pour, then an undo: dismisses the pulse and rewinds the board…
    store().tapBottle(h.from);
    store().tapBottle(h.to);
    expect(store().hint).toBeNull();
    store().undo();
    expect(store().moves).toHaveLength(0);
    // …but the 1-star penalty can't be laundered by undoing.
    expect(store().hintUsed).toBe(true);
  });

  it('caps a hinted solve to 1 star', () => {
    store().requestHint();
    playSolution();
    expect(store().status).toBe('won');
    expect(store().bestStars).toBe(1);
  });

  it('resets the penalty on restart', () => {
    store().requestHint();
    expect(store().hintUsed).toBe(true);
    store().restart();
    expect(store().hintUsed).toBe(false);
  });
});

describe('deadlock detection (genuine walls only)', () => {
  const seed = (bottles: string[][], capacity: number) => {
    playBoard(board(bottles, capacity));
    store().restart(); // commits the seeded board and recomputes status
  };

  it('does NOT end the game when the board is unwinnable but moves remain', () => {
    // 5 reds + 5 greens interleaved — unwinnable, yet bottle 0 can still pour into bottle 2.
    // An earlier mistake must not auto-end the game; the player keeps their moves and can undo.
    seed(
      [
        ['ruby', 'emerald', 'ruby', 'emerald'],
        ['emerald', 'ruby', 'emerald', 'ruby'],
        ['ruby', 'emerald'],
      ],
      4,
    );
    expect(store().status).toBe('playing');
  });

  it('declares deadlock only when there is genuinely no legal move', () => {
    // Two full, mismatched tubes and no empty — nothing can be poured anywhere.
    seed(
      [
        ['ruby', 'emerald'],
        ['emerald', 'ruby'],
      ],
      2,
    );
    expect(store().status).toBe('deadlocked');
  });
});

describe('"going in circles" detection (soft loop)', () => {
  /** Seed the CORE-SIDE visited registry (where the stuck check lives since F5) with a closure. */
  const visitAll = (states: ReturnType<typeof board>[]) => {
    wasmStuck.reset(states[0]!);
    for (const s of states) wasmStuck.visit(s);
  };

  // Unsolvable loop board: moves remain forever but it can never be won.
  const loop = () =>
    board(
      [
        ['ruby', 'emerald', 'ruby', 'emerald'],
        ['emerald', 'ruby', 'emerald', 'ruby'],
        ['ruby', 'emerald'],
      ],
      4,
    );

  it('stays playing while fresh boards are still reachable (a mistake does not end the game)', () => {
    // Only the start has been seen, so the player still has somewhere new to go.
    playBoard(loop());
    store().restart(); // recomputes status with a fresh single-entry visited set
    expect(store().status).toBe('playing');
  });

  it('flags "stuck" once every reachable board has already been visited', () => {
    const A = loop();
    const first = legalPours(A)[0]!;
    const B = first.next;
    const move = first.move;
    // Sit on B with A as the prior board and the WHOLE closure already in the core-side
    // registry; undoing back to A recomputes status — every board reachable from A has been
    // visited and none wins → going in circles.
    playBoard(B, { initial: A, history: [A], hiddenHistory: [emptyGrid(A)], moves: [move] });
    visitAll(reachableClosure(A));
    store().undo();
    expect(store().status).toBe('stuck');
  });
});

describe('undos count toward the star rating', () => {
  it('an undo increments `undos` while rewinding the move', () => {
    const first = referenceSolution[0]!;
    store().tapBottle(first.from);
    store().tapBottle(first.to);
    expect(store().moves).toHaveLength(1);
    expect(store().undos).toBe(0);

    store().undo();
    expect(store().moves).toHaveLength(0);
    expect(store().undos).toBe(1);
  });

  it('records best = real moves + undos used (undoing costs rating)', () => {
    // A throwaway pour then undo (undos = 1), then a clean optimal solve.
    const t = referenceSolution[0]!;
    store().tapBottle(t.from);
    store().tapBottle(t.to);
    store().undo();
    playSolution();

    expect(store().status).toBe('won');
    expect(store().undos).toBe(1);
    expect(store().best).toBe(referenceSolution.length + 1);
  });
});

describe('color-locked funnels (chapter 2)', () => {
  // Past the baked campaign, play plateaus in the final defined chapter — which carries the funnel
  // mechanic — so these live (plateau) boards exercise the funnel wiring without depending on a
  // specific committed board. Live levels generate on a deferred macrotask, hence the flush.
  it('loads a funneled board whose tints ride the SAME recolor bijection as the liquid', async () => {
    // Find a plateau level that actually got funnels (deterministic per level number).
    let funneled = false;
    for (let k = 1; k <= 12 && !funneled; k++) {
      store().loadLevel(BAKED_LEVEL_COUNT + k);
      await flushLoad();
      funneled = store().funnels.some((t) => t != null);
    }
    const s = store();
    expect(s.mechanics).toContain('funnel');
    expect(funneled).toBe(true); // the chapter actually applied at least one funnel
    expect(s.funnels.length).toBe(s.current.bottles.length); // one entry per tube

    // The recolor subtlety: every funnel tint must be a color that actually appears on the recolored
    // board. If funnels were remapped with a different bijection than the liquid, the tint would be an
    // orphan hue absent from the board — this asserts they share one map.
    const boardColors = new Set<string>(s.current.bottles.flat());
    for (const tint of s.funnels) {
      if (tint != null) expect(boardColors.has(tint)).toBe(true);
    }
  });

  it('a funnel tube accepts its own color and rejects every other one', () => {
    playBoard(board([['ruby', 'emerald'], [], ['emerald', 'ruby']], 4), {
      funnels: [null, color('ruby'), null],
    });
    store().tapBottle(0); // emerald on top
    store().tapBottle(1);
    expect(store().moves).toHaveLength(0);
    expect(store().rejectedTube).toBe(1);

    store().tapBottle(2); // ruby on top
    store().tapBottle(1);
    expect(store().moves).toHaveLength(1);
    expect(store().current.bottles[1]).toEqual([color('ruby')]);
  });
});

describe('admin navigation seams', () => {
  it('loadRandom is deterministic for a given seed (same board up to recolor)', async () => {
    store().loadRandom(4242);
    expect(store().mode).toBe('endless');
    await flushLoad();
    const a = store().current.bottles.map((b) => [...b]);

    store().loadRandom(4242);
    await flushLoad();
    const b = store().current.bottles.map((b) => [...b]);

    expect(sameLayout(a, b)).toBe(true);
  });

  it('loadRandom yields a different board for a different seed', async () => {
    store().loadRandom(1);
    await flushLoad();
    const a = store().current.bottles.map((b) => [...b]);

    store().loadRandom(999);
    await flushLoad();
    const b = store().current.bottles.map((b) => [...b]);

    expect(sameLayout(a, b)).toBe(false);
  });

  it('reloadBoard reloads a baked campaign level synchronously (deterministic, no spinner)', () => {
    store().loadLevel(1); // baked
    store().reloadBoard();
    expect(store().mode).toBe('campaign');
    expect(store().level).toBe(1);
    expect(store().loading).toBe(false);
  });

  it('reloadBoard re-rolls a fresh board behind the spinner in endless mode', async () => {
    store().loadRandom(7);
    await flushLoad();
    store().reloadBoard();
    expect(store().mode).toBe('endless');
    expect(store().loading).toBe(true);
    await flushLoad();
    expect(store().loading).toBe(false);
  });

  it('loadLevel past the baked range loads a live board into campaign mode', async () => {
    store().loadLevel(LIVE_HIDDEN);
    expect(store().loading).toBe(true);
    await flushLoad();
    expect(store().mode).toBe('campaign');
    expect(store().level).toBe(LIVE_HIDDEN);
    expect(store().loading).toBe(false);
    expect(store().current.bottles.length).toBeGreaterThan(0);
  });
});

describe('debug cheats (E4)', () => {
  it('free pour moves a mismatched colour onto any tube with room', () => {
    useSettings.setState({ freePour: true });
    playBoard(board([['r', 'r'], ['g']], 4));

    store().tapBottle(0); // select the red tube
    store().tapBottle(1); // normally illegal (red onto green), but free pour allows it

    expect(store().moves.length).toBe(1);
    expect(store().current.bottles[0]).toEqual([]);
    expect(store().current.bottles[1]).toEqual([color('g'), color('r'), color('r')]);

    // Undo still works (free pour records history).
    store().undo();
    expect(store().current.bottles[1]).toEqual([color('g')]);

    useSettings.setState({ freePour: false });
  });

  it('auto-solve steps a solvable board to a win — visibly, and NOT counted as a hint', () => {
    vi.useFakeTimers();
    try {
      store().loadLevel(1); // baked, solvable
      expect(store().status).toBe('playing');
      store().autoSolve();
      // The run is active and has applied its first move (jsdom has no Worker → synchronous solve).
      expect(store().autoSolving).toBe(true);
      expect(store().moves.length).toBeGreaterThan(0);
      // Drive the stepped solve (a setTimeout chain) to completion.
      vi.runAllTimers();
      expect(store().status).toBe('won');
      expect(store().autoSolving).toBe(false);
      // Watching the solve is NOT a hint — no 1★ cap.
      expect(store().hintUsed).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a manual tap cancels an in-progress auto-solve', () => {
    vi.useFakeTimers();
    try {
      store().loadLevel(1);
      store().autoSolve();
      expect(store().autoSolving).toBe(true);
      store().tapBottle(0); // manual interaction takes over
      expect(store().autoSolving).toBe(false);
      // No further auto moves are applied after cancelling.
      const moves = store().moves.length;
      vi.runAllTimers();
      expect(store().moves.length).toBe(moves);
    } finally {
      vi.useRealTimers();
    }
  });

  it('auto-solve is a no-op when the board is not in play', () => {
    store().loadLevel(1);
    useGameStore.setState({ status: 'won' });
    const movesBefore = store().moves.length;
    store().autoSolve();
    expect(store().autoSolving).toBe(false);
    expect(store().moves.length).toBe(movesBefore);
  });
});
