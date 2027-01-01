import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GameScreen } from './GameScreen';
import { useGameStore } from '../../store/gameStore';
import { useSettings } from '../../store/settings';
import { board, color } from '../../test/board';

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
  const tap = (...tubes: number[]) => act(() => tubes.forEach((t) => useGameStore.getState().tapBottle(t)));

  /** Install a board and return a reader for the polite live region. */
  function play(bottles: string[][], overlays: Partial<Parameters<typeof setState>[0]> = {}) {
    const current = board(bottles, 4);
    setState({
      current,
      status: 'playing',
      selected: null,
      rejectedTube: null,
      rejectedNonce: 0,
      history: [],
      hiddenHistory: [],
      hidden: current.bottles.map((b) => b.map(() => false)),
      funnels: current.bottles.map(() => null),
      ice: current.bottles.map((b) => b.map(() => null)),
      ...overlays,
    });
    const { container } = render(<GameScreen />);
    return () => container.querySelector('[aria-live="polite"][aria-atomic="true"]')?.textContent;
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

  it('speaks a reveal only after the pour uncovers the cell', () => {
    const spoken = play([['r', 'g'], ['g'], ['r', 'b']], { hidden: [[true, false], [false], [true, false]] });
    tap(0, 1);
    expect(spoken()).toBe('Poured 1 emerald from bottle 1 into bottle 2, revealed ruby.');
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
