import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GameScreen } from './GameScreen';
import { useGameStore } from '../../store/gameStore';
import { useSettings } from '../../store/settings';
import { board, color } from '../../test/board';
import { playBoard } from '../../test/store';

/**
 * These specs keep the board in its `loading` state so the header, the loader/auto-solve chips and
 * navigation are exercised WITHOUT mounting GameBoard (which needs real layout geometry — that path
 * belongs to the E2E layer). The header still renders InfoButton + Stats, so their state is set too.
 */
function setState(overrides: Partial<Parameters<typeof useGameStore.setState>[0]> = {}) {
  useSettings.setState({ inspector: false, inspectorOpen: false });
  useGameStore.setState({
    level: 5,
    phase: 'easy',
    loading: true,
    mode: 'campaign',
    endlessStreak: 0,
    dailyKey: null,
    dailyLate: false,
    mechanics: [],
    optimal: 16,
    twoStarMax: 18,
    moves: [],
    undos: 0,
    hintUsed: false,
    current: board([['r', 'g'], []], 4),
    autoSolving: false,
    autoSolveNotice: null,
    loadFailed: false,
    cancelAutoSolve: vi.fn(),
    ...overrides,
  });
}

beforeEach(() => setState());

afterEach(() => {
  vi.restoreAllMocks();
  window.location.hash = '';
});

describe('header by mode', () => {
  it('campaign shows the level number and phase', () => {
    render(<GameScreen />);
    expect(screen.getByText('Level 5')).toBeInTheDocument();
    expect(screen.getByText('Easy')).toBeInTheDocument();
  });

  it('daily shows "Daily" and the daily key', () => {
    setState({ mode: 'daily', dailyKey: '2026-07-13' });
    render(<GameScreen />);
    expect(screen.getByText('Daily')).toBeInTheDocument();
    expect(screen.getByText('2026-07-13')).toBeInTheDocument();
  });

  it('a past daily shows its date', () => {
    setState({ mode: 'daily', dailyKey: '2026-06-24', dailyLate: true });
    render(<GameScreen />);
    expect(screen.getByText('Daily · Jun 24')).toBeInTheDocument();
    expect(screen.getByText('Easy')).toBeInTheDocument();
  });

  it('endless shows "Random" and the current streak', () => {
    setState({ mode: 'endless', endlessStreak: 3 });
    render(<GameScreen />);
    expect(screen.getByText('Random')).toBeInTheDocument();
    expect(screen.getByText('Streak 3')).toBeInTheDocument();
  });
});

describe('board area', () => {
  it('shows the loader while a level is generating', () => {
    render(<GameScreen />);
    expect(screen.getByText('Generating level…')).toBeInTheDocument();
  });
});

describe('auto-solve (debug)', () => {
  it('shows the "Solving…" chip and Stop cancels it', async () => {
    const cancelAutoSolve = vi.fn();
    setState({ autoSolving: true, cancelAutoSolve });
    render(<GameScreen />);
    expect(screen.getByText('Solving…')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(cancelAutoSolve).toHaveBeenCalledOnce();
  });

  it('shows a transient notice when solving has stopped', () => {
    setState({ autoSolving: false, autoSolveNotice: 'No solution found' });
    render(<GameScreen />);
    expect(screen.getByText('No solution found')).toBeInTheDocument();
  });
});

/** The store rules run in the real core, so these specs tap tubes and read the spoken sentence. */
describe('move announcements', () => {
  // These specs need `loading: false`, so the board mounts. jsdom has no layout to observe.
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  const tap = (...tubes: number[]) => act(() => tubes.forEach((t) => useGameStore.getState().tapBottle(t)));

  /** Install a board and return a reader for the polite live region. */
  function play(bottles: string[][], overlays: Parameters<typeof playBoard>[1] = {}) {
    playBoard(board(bottles, 4), overlays);
    const { container } = render(<GameScreen />);
    const region = () => container.querySelector('[aria-live="polite"][aria-atomic="true"]');
    return Object.assign(() => region()?.textContent, { node: () => region()?.firstChild });
  }

  it('speaks a pour, and stays silent for a selection', () => {
    const spoken = play([['r', 'g', 'g'], ['b', 'g'], ['r']]);
    tap(0);
    expect(spoken()).toBe('');
    tap(1);
    expect(spoken()).toBe('Poured 2 emerald from bottle 1 into bottle 2.');
  });

  it('speaks a refused pour', () => {
    const spoken = play([['r', 'g'], ['b', 'b', 'b', 'b'], ['r']]);
    tap(0, 1);
    expect(spoken()).toBe('Bottle 2 cannot take that pour.');
  });

  // A screen reader speaks a live region when its content changes, so equal text needs a new node.
  it('speaks the same refusal again', () => {
    const spoken = play([['r', 'g'], ['b', 'b', 'b', 'b'], ['r']]);
    tap(0, 1);
    const first = spoken.node();
    tap(0, 1);
    expect(spoken()).toBe('Bottle 2 cannot take that pour.');
    expect(spoken.node()).not.toBe(first);
  });

  it('clears a refusal on restart', () => {
    const spoken = play([['r', 'g'], ['b', 'b', 'b', 'b'], ['r']]);
    tap(0, 1);
    act(() => useGameStore.getState().restart());
    expect(spoken()).toBe('');
  });

  // A failed load puts the old board back with its moves. That is not a new pour.
  it('does not repeat the last pour when a board load fails', () => {
    const spoken = play([['r', 'g'], ['g'], ['r']]);
    tap(0, 1);
    const before = useGameStore.getState();
    act(() => useGameStore.setState({ loading: true, moves: [], history: [], hiddenHistory: [] }));
    act(() => useGameStore.setState({ ...before, loading: false, loadFailed: true }));
    expect(spoken()).toBe('');
  });

  it('speaks a reveal only after the pour uncovers the cell', () => {
    const spoken = play([['r', 'g'], ['g'], ['r', 'b']], { hidden: [[true, false], [false], [true, false]] });
    tap(0, 1);
    expect(spoken()).toBe('Poured 1 emerald from bottle 1 into bottle 2, revealed ruby.');
  });

  it('does not speak a reveal when the cell below was already visible', () => {
    const spoken = play([['r', 'b', 'g'], ['g'], ['r', 'b']], {
      hidden: [[true, false, false], [false], [false, false]],
    });
    tap(0, 1);
    expect(spoken()).toBe('Poured 1 emerald from bottle 1 into bottle 2.');
  });

  it('speaks a completed tube and the tube that it thaws', () => {
    const r = color('r');
    const spoken = play([['g', 'r'], ['r', 'r', 'r'], ['b', 'g'], ['b']], {
      ice: [[null, null], [null, null, null], [r, null], [null]],
    });
    tap(0, 1);
    expect(spoken()).toBe('Poured 1 ruby from bottle 1 into bottle 2, completed bottle 2, thawed bottle 3.');
  });

  it('clears the sentence on undo', () => {
    const spoken = play([['r', 'g'], ['g'], ['r']]);
    tap(0, 1);
    expect(spoken()).not.toBe('');
    act(() => useGameStore.getState().undo());
    expect(spoken()).toBe('');
  });
});

describe('focus after the end panel', () => {
  // A restart or a new level replaces each tube, so the tube that had focus is gone. Focus used to
  // fall to <body>, and a keyboard player had to start again from the top of the page.
  it('goes to the board when the tube that had it is gone', () => {
    render(<GameScreen />);
    const oldTube = document.body.appendChild(document.createElement('button'));
    oldTube.focus();
    act(() => useGameStore.setState({ status: 'deadlocked' }));
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
    oldTube.remove();
    act(() => useGameStore.setState({ status: 'playing' }));
    expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Board' }));
  });
});

describe('the mechanic card after a win', () => {
  // Both dialogs use one z-index, so the later one in the page is on top.
  it('covers the win panel that is still fading out', () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    setState({ level: 60, status: 'won' });
    render(<GameScreen />);
    const win = screen.getByRole('dialog');
    // A hidden cell on the opening board calls for the card.
    act(() =>
      useGameStore.setState({
        level: 61,
        status: 'playing',
        loading: false,
        initialHidden: [[true, false], []],
      }),
    );
    const card = screen.getByRole('dialog', { name: 'Hidden Colors' });
    expect(win).toBeInTheDocument();
    expect(win.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    vi.unstubAllGlobals();
  });
});

describe('navigation', () => {
  it('the Home button routes back home', async () => {
    render(<GameScreen />);
    await userEvent.click(screen.getByRole('button', { name: 'Home' }));
    expect(window.location.hash).toBe('#/');
  });
});

describe('failed board load', () => {
  it('tells the player, then clears the notice', () => {
    vi.useFakeTimers();
    try {
      setState({ loadFailed: true });
      render(<GameScreen />);
      expect(screen.getByText(/could not create the board/i)).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(5000);
      });
      expect(screen.queryByText(/could not create the board/i)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('after "Go Back"', () => {
  it('does not repeat the notice when the player leaves the screen and returns', () => {
    setState({ rescueResult: 'found' });
    const { unmount } = render(<GameScreen />);
    expect(screen.getByText('You can win from here.')).toBeInTheDocument();
    unmount();
    render(<GameScreen />);
    expect(screen.queryByText('You can win from here.')).not.toBeInTheDocument();
  });

  it.each([
    ['found', 'You can win from here.'],
    ['restarted', 'The first pour had no way forward. The board starts again.'],
  ] as const)('says what happened (%s), then clears the notice', (rescueResult, text) => {
    vi.useFakeTimers();
    try {
      setState({ rescueResult });
      render(<GameScreen />);
      expect(screen.getByText(text)).toHaveAttribute('role', 'status');
      act(() => {
        vi.advanceTimersByTime(5000);
      });
      expect(screen.queryByText(text)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
