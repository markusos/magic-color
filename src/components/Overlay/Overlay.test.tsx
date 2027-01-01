import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../../App';
import { Overlay } from './Overlay';
import { useGameStore } from '../../store/gameStore';
import { color } from '../../test/board';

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
    rescuing: false,
    rescueResult: null,
    mode: 'campaign',
    endlessStreak: 0,
    dailyKey: null,
    dailyLate: false,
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

  const FAILED = 'Could not share. Try again.';
  const TEXT = 'Magic Color · 2026-07-13 · ⭐⭐⭐ · 5 moves\nhttps://magic-color.ostberg.dev/';

  /** Fakes the share sheet. `undefined` is a browser without one. */
  function setShare(share: (() => Promise<void>) | undefined) {
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
  }

  async function shareResult() {
    setState({ mode: 'daily', dailyKey: '2026-07-13', dailyStreak: 3, undos: 5 });
    render(<Overlay />);
    await userEvent.click(screen.getByRole('button', { name: 'Share Result' }));
  }

  afterEach(() => {
    delete (navigator as { share?: unknown }).share;
  });

  it('opens the share sheet with the result, and shows no text after it', async () => {
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    const share = vi.fn().mockResolvedValue(undefined);
    setShare(share);
    await shareResult();

    // No url of its own: the text has the address, and a second one would show it twice.
    expect(share).toHaveBeenCalledWith({ title: 'Magic Color', text: TEXT });
    expect(write).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Share Result' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it.each([
    ['is missing', undefined],
    ['fails', () => Promise.reject(new Error('boom'))],
  ])('copies the result when the share sheet %s', async (_, share) => {
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    setShare(share);
    await shareResult();

    expect(write).toHaveBeenCalledWith(TEXT);
    expect(screen.getByRole('button', { name: 'Copied!' })).toBeInTheDocument();
    expect(screen.getByText('3 days in a row')).toBeInTheDocument();
  });

  it('shows and copies nothing when the player closes the share sheet', async () => {
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    setShare(() => Promise.reject(new DOMException('closed', 'AbortError')));
    await shareResult();

    expect(write).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Share Result' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('asks the player to try again when the share and the copy both fail', async () => {
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('denied'));
    setShare(undefined);
    await shareResult();
    expect(screen.getByRole('status')).toHaveTextContent(FAILED);

    write.mockResolvedValue();
    await userEvent.click(screen.getByRole('button', { name: 'Share Result' }));
    expect(screen.getByRole('button', { name: 'Copied!' })).toBeInTheDocument();
    expect(screen.queryByText(FAILED)).not.toBeInTheDocument();
  });

  it('takes the failure text away as soon as the player tries again', async () => {
    vi.spyOn(navigator.clipboard, 'writeText')
      .mockRejectedValueOnce(new Error('denied'))
      .mockReturnValue(new Promise(() => {})); // the second try has no result yet
    setShare(undefined);
    await shareResult();
    expect(screen.getByRole('status')).toHaveTextContent(FAILED);

    await userEvent.click(screen.getByRole('button', { name: 'Share Result' }));
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });
});

describe('leaving the win panel for another screen', () => {
  const waitForTaps = () => act(() => new Promise((resolve) => setTimeout(resolve, 450)));
  // jsdom has no ResizeObserver, and the board behind the panel measures itself with one.
  beforeEach(() =>
    vi.stubGlobal(
      'ResizeObserver',
      vi.fn(() => ({ observe: vi.fn(), disconnect: vi.fn() })),
    ),
  );
  afterEach(async () => {
    vi.unstubAllGlobals();
    await waitForTaps(); // the next spec taps too
  });

  // The panel goes away at once, so the second tap of a double tap lands on a button of the next screen.
  it.each([
    ['Home', false, 'Settings', '#/', '#/settings'],
    ['Calendar', true, 'Back', '#/daily', '#/'],
  ])('a double tap on "%s" presses nothing there', async (leave, dailyLate, next, at, after) => {
    window.location.hash = '#/play';
    setState({ mode: 'daily', dailyKey: '2026-07-13', dailyLate });
    render(<App />);
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: leave }));
    await userEvent.click(screen.getByRole('button', { name: next }));
    expect(window.location.hash).toBe(at);
    await waitForTaps();
    await userEvent.click(screen.getByRole('button', { name: next }));
    expect(window.location.hash).toBe(after);
  });

  it('the Home button routes home', async () => {
    setState({ mode: 'daily', dailyKey: '2026-07-13' });
    render(<Overlay />);
    await userEvent.click(screen.getByRole('button', { name: 'Home' }));
    expect(window.location.hash).toBe('#/');
  });

  it('after a past day, goes back to the calendar and shows no streak', async () => {
    setState({ mode: 'daily', dailyKey: '2026-07-13', dailyLate: true, dailyStreak: 3 });
    render(<Overlay />);
    expect(screen.getByText('Daily Complete!')).toBeInTheDocument();
    expect(screen.queryByText(/in a row/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Home' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Calendar' }));
    expect(window.location.hash).toBe('#/daily');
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
    expect(screen.getByText('Every move just loops back.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /undo/i })).not.toBeInTheDocument();
  });
});

describe('going back from a dead end', () => {
  const pour = { from: 0, to: 1, count: 1, color: color('r') };
  const deadEnd = (overrides: Parameters<typeof setState>[0] = {}) =>
    setState({
      status: 'deadlocked',
      moves: [pour, pour],
      goBack: vi.fn(),
      cancelGoBack: vi.fn(),
      ...overrides,
    });

  const goBackButton = () => screen.getByRole('button', { name: 'Go Back' });

  it.each(['deadlocked', 'stuck'] as const)(
    'is the second choice when %s, with its price',
    async (status) => {
      const goBack = vi.fn();
      deadEnd({ status, goBack });
      render(<Overlay />);
      expect(screen.getByRole('button', { name: 'Restart Level' })).toHaveFocus();
      expect(goBackButton()).toHaveAccessibleDescription(
        'Return to a board that you can still win. This attempt then earns 1 star at most.',
      );
      await userEvent.tab();
      expect(goBackButton()).toHaveFocus();
      await userEvent.keyboard('{Enter}');
      expect(goBack).toHaveBeenCalledOnce();
    },
  );

  it('names no price when the attempt already earns 1 star at most', () => {
    deadEnd({ hintUsed: true });
    render(<Overlay />);
    expect(goBackButton()).toHaveAccessibleDescription('Return to a board that you can still win.');
  });

  it('is not offered after one pour', () => {
    deadEnd({ moves: [pour] });
    render(<Overlay />);
    expect(screen.queryByRole('button', { name: 'Go Back' })).not.toBeInTheDocument();
  });

  it('says that it searches, and then that it found nothing in time', () => {
    deadEnd();
    render(<Overlay />);
    act(() => useGameStore.setState({ rescuing: true }));
    expect(screen.getByRole('status')).toHaveTextContent('Looking for a way back…');
    expect(goBackButton()).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'Restart Level' })).toBeEnabled();

    act(() => useGameStore.setState({ rescuing: false, rescueResult: 'timeout' }));
    expect(screen.getByRole('status')).toHaveTextContent('No way back was found in time.');
    expect(goBackButton()).toHaveAttribute('aria-disabled', 'false');
  });

  it('keeps the focus while it searches', async () => {
    deadEnd({ goBack: () => useGameStore.setState({ rescuing: true }) });
    render(<Overlay />);
    await userEvent.click(goBackButton());
    expect(goBackButton()).toHaveFocus();
  });

  it('ends the search when the player leaves the screen', () => {
    const cancelGoBack = vi.fn();
    deadEnd({ rescuing: true, cancelGoBack });
    const { unmount } = render(<Overlay />);
    expect(cancelGoBack).not.toHaveBeenCalled();
    unmount();
    expect(cancelGoBack).toHaveBeenCalledOnce();
  });
});
