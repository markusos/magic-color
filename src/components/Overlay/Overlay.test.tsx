import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Overlay } from './Overlay';
import { useGameStore } from '../../store/gameStore';

/**
 * The end-of-attempt modal. `score = moves.length + undos`, so these specs drive the rating by
 * setting `moves: []` and using `undos` as the score dial (keeps fixtures free of Move shapes).
 */
function setState(overrides: Partial<Parameters<typeof useGameStore.setState>[0]> = {}) {
  useGameStore.setState({
    status: 'won',
    moves: [],
    undos: 0,
    optimal: 16,
    twoStarMax: 18,
    hintUsed: false,
    mode: 'campaign',
    endlessStreak: 0,
    dailyKey: null,
    dailyStreak: 0,
    nextLevel: vi.fn(),
    restart: vi.fn(),
    ...overrides,
  });
}

beforeEach(() => setState());

afterEach(() => {
  vi.restoreAllMocks();
  window.location.hash = '';
});

describe('Overlay visibility', () => {
  it('is hidden while the game is still playing', () => {
    setState({ status: 'playing' });
    render(<Overlay />);
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  // The panel used to be a plain div over a backdrop: visually modal, but focus stayed on the board
  // behind it, Tab walked straight out, and a screen-reader player was never told the attempt ended.
  it('is a real dialog: named by its heading, and it takes focus', () => {
    render(<Overlay />);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleName('Perfect!');
    // Focus lands on the action the player is meant to take, not behind the backdrop.
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /Next Level/ }));
  });

  it('keeps Tab inside the panel', async () => {
    setState({ status: 'deadlocked' });
    render(<Overlay />);
    const restart = screen.getByRole('button', { name: /Restart Level/ });
    expect(document.activeElement).toBe(restart);
    await userEvent.tab();
    expect(document.activeElement).toBe(restart); // the sole control — Tab cycles back to it
  });

  // No Escape here on purpose: the attempt is over and the panel exists to make the player choose.
  it('does not close on Escape', async () => {
    render(<Overlay />);
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('shows on win, deadlock and stuck', () => {
    for (const status of ['won', 'deadlocked', 'stuck'] as const) {
      setState({ status });
      const { unmount } = render(<Overlay />);
      expect(screen.getByRole('heading')).toBeInTheDocument();
      unmount();
    }
  });
});

describe('win — star rating and praise', () => {
  it('a perfect (optimal) solve reads 3 stars / "Perfect!"', () => {
    setState({ undos: 0 }); // score 0 ≤ optimal 16
    render(<Overlay />);
    expect(screen.getByText('Perfect!')).toBeInTheDocument();
  });

  it('a near-optimal solve reads 2 stars / "Nicely done!"', () => {
    setState({ undos: 17 }); // 16 < 17 ≤ 18
    render(<Overlay />);
    expect(screen.getByText('Nicely done!')).toBeInTheDocument();
  });

  it('a loose solve reads 1 star / "Level Complete!"', () => {
    setState({ undos: 25 }); // > twoStarMax 18
    render(<Overlay />);
    expect(screen.getByText('Level Complete!')).toBeInTheDocument();
  });

  it('a hinted solve is capped to 1 star regardless of score', () => {
    setState({ undos: 0, hintUsed: true }); // would be 3★ on score alone
    render(<Overlay />);
    expect(screen.getByText('Level Complete!')).toBeInTheDocument();
  });

  it('"Next Level" advances via the store action', async () => {
    const nextLevel = vi.fn();
    setState({ nextLevel });
    render(<Overlay />);
    await userEvent.click(screen.getByRole('button', { name: 'Next Level' }));
    expect(nextLevel).toHaveBeenCalledOnce();
  });
});

// The panel stays on the page for its exit animation. A second tap used to skip a level.
describe('exit animation', () => {
  it('a second tap on "Next Level" does nothing while the panel leaves', () => {
    const nextLevel = vi.fn(() => useGameStore.setState({ status: 'playing' }));
    setState({ nextLevel });
    render(<Overlay />);
    const button = screen.getByRole('button', { name: 'Next Level' });
    fireEvent.click(button);
    expect(button).toBeInTheDocument(); // still on the page: the exit animation runs
    fireEvent.click(button);
    expect(nextLevel).toHaveBeenCalledOnce();
  });

  it('a second tap on "Restart Level" does nothing while the panel leaves', () => {
    const restart = vi.fn(() => useGameStore.setState({ status: 'playing' }));
    setState({ status: 'deadlocked', restart });
    render(<Overlay />);
    const button = screen.getByRole('button', { name: 'Restart Level' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(restart).toHaveBeenCalledOnce();
  });
});

describe('win — endless mode', () => {
  it('shows the streak and a "Next Board" button', () => {
    setState({ mode: 'endless', endlessStreak: 7 });
    render(<Overlay />);
    expect(screen.getByText('Streak 7!')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next Board' })).toBeInTheDocument();
  });
});

describe('win — daily mode', () => {
  beforeEach(() => {
    if (!navigator.clipboard) {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: () => Promise.resolve() },
        configurable: true,
      });
    }
  });

  it('copies a shareable result and flips the button to "Copied!"', async () => {
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    setState({ mode: 'daily', dailyKey: '2026-07-13', dailyStreak: 3 });
    render(<Overlay />);

    expect(screen.getByText('3 days in a row')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Share Result' }));

    expect(write).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Copied!' })).toBeInTheDocument();
  });

  it('the Home button routes home', async () => {
    setState({ mode: 'daily', dailyKey: '2026-07-13' });
    render(<Overlay />);
    await userEvent.click(screen.getByRole('button', { name: 'Home' }));
    expect(window.location.hash).toBe('#/');
  });
});

describe('game over', () => {
  it('deadlock shows "No moves left" and Restart calls the store', async () => {
    const restart = vi.fn();
    setState({ status: 'deadlocked', restart });
    render(<Overlay />);
    expect(screen.getByText('No moves left')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Restart Level' }));
    expect(restart).toHaveBeenCalledOnce();
  });

  it('a stuck loop shows "No way forward" (and no Undo affordance)', () => {
    setState({ status: 'stuck' });
    render(<Overlay />);
    expect(screen.getByText('No way forward')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /undo/i })).not.toBeInTheDocument();
  });
});
