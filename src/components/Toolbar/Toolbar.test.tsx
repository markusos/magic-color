import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Toolbar } from './Toolbar';
import { useGameStore } from '../../store/gameStore';

function setState(overrides: Partial<Parameters<typeof useGameStore.setState>[0]> = {}) {
  useGameStore.setState({
    undo: vi.fn(),
    restart: vi.fn(),
    requestHint: vi.fn(),
    dismissHintUnavailable: vi.fn(),
    moves: [],
    status: 'playing',
    loading: false,
    hintLoading: false,
    hintUnavailable: false,
    hintUnavailableReason: null,
    ...overrides,
  });
}

beforeEach(() => setState());
afterEach(() => vi.restoreAllMocks());

describe('Toolbar controls', () => {
  it('Undo is disabled with no moves and enabled once a move exists', () => {
    const { rerender } = render(<Toolbar />);
    expect(screen.getByRole('button', { name: /undo/i })).toBeDisabled();

    act(() => setState({ moves: [{ from: 0, to: 1 }] as never }));
    rerender(<Toolbar />);
    expect(screen.getByRole('button', { name: /undo/i })).toBeEnabled();
  });

  it('Undo / Restart / Hint dispatch their store actions', async () => {
    const undo = vi.fn();
    const restart = vi.fn();
    const requestHint = vi.fn();
    setState({ undo, restart, requestHint, moves: [{ from: 0, to: 1 }] as never });
    render(<Toolbar />);

    await userEvent.click(screen.getByRole('button', { name: /undo/i }));
    await userEvent.click(screen.getByRole('button', { name: /restart/i }));
    await userEvent.click(screen.getByRole('button', { name: /hint/i }));

    expect(undo).toHaveBeenCalledOnce();
    expect(restart).toHaveBeenCalledOnce();
    expect(requestHint).toHaveBeenCalledOnce();
  });

  it('Hint is disabled while a hint is loading or the game is not in play', () => {
    setState({ hintLoading: true });
    const { rerender } = render(<Toolbar />);
    expect(screen.getByRole('button', { name: /hint/i })).toBeDisabled();

    act(() => setState({ hintLoading: false, status: 'won' }));
    rerender(<Toolbar />);
    expect(screen.getByRole('button', { name: /hint/i })).toBeDisabled();
  });

  // While a live board generates, the bar sits under the spinner with no board to act on — every
  // control would target the level that has already been replaced.
  it('disables every control while a board is generating', () => {
    setState({ loading: true, moves: [{ from: 0, to: 1 }] as never });
    render(<Toolbar />);
    expect(screen.getByRole('button', { name: /undo/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /hint/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /restart/i })).toBeDisabled();
  });
});

describe('"No hint available" popover', () => {
  it('renders when hintUnavailable and auto-dismisses after 2s', () => {
    vi.useFakeTimers();
    try {
      const dismissHintUnavailable = vi.fn();
      setState({ hintUnavailable: true, dismissHintUnavailable });
      render(<Toolbar />);
      expect(screen.getByText('No hint available')).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(2000);
      });
      expect(dismissHintUnavailable).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('says that the search ran out of time, which is not the same as no hint', () => {
    setState({ hintUnavailable: true, hintUnavailableReason: 'timeout' });
    render(<Toolbar />);
    expect(screen.getByRole('status')).toHaveTextContent('No hint found in time');
  });

  it('is absent when a hint is available', () => {
    render(<Toolbar />);
    expect(screen.queryByText('No hint available')).not.toBeInTheDocument();
  });
});
