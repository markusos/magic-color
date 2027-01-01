import { describe, it, expect, beforeEach, afterEach, vi, type MockInstance } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Home } from './Home';
import { useGameStore } from '../../store/gameStore';
import { shareOrCopy } from '../../share';
import { ONE_DAILY_WIN, statsOf } from '../../test/progress';
import { resetStore } from '../../test/store';

// The share helper hits navigator APIs; stub it so specs assert Home's reaction, not the platform.
vi.mock('../../share', () => ({ shareOrCopy: vi.fn().mockResolvedValue('copied') }));

function setState(overrides: Partial<Parameters<typeof useGameStore.setState>[0]> = {}) {
  useGameStore.setState({
    level: 1,
    mode: 'campaign',
    furthest: 1,
    campaignStats: () => statsOf(),
    dailyStreak: 0,
    dailyResult: null,
    campaignComplete: false,
    playRandom: vi.fn(),
    playDaily: vi.fn(),
    refreshDaily: vi.fn(),
    ...overrides,
  });
}

beforeEach(() => setState());

afterEach(() => {
  vi.clearAllMocks();
  window.location.hash = '';
});

describe('primary action', () => {
  it('a fresh player sees "Play" and no Levels/Stats shortcuts', () => {
    setState({ furthest: 1 });
    render(<Home />);
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Levels' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Stats' })).not.toBeInTheDocument();
  });

  it('a returning player sees "Continue · Level N" plus Levels/Stats', () => {
    setState({ furthest: 12, campaignStats: () => statsOf({ current: 12 }) });
    render(<Home />);
    expect(screen.getByRole('button', { name: 'Continue · Level 12' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Levels' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stats' })).toBeInTheDocument();
  });

  // Only level 1 is open, so a list of levels would say nothing. The daily wins are in Stats.
  it('a player with only daily wins sees "Play" and Stats, and no Levels', () => {
    setState({ campaignStats: () => statsOf(ONE_DAILY_WIN) });
    render(<Home />);
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stats' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Levels' })).not.toBeInTheDocument();
  });

  it('a cleared campaign swaps the primary action for "Play Random"', async () => {
    const playRandom = vi.fn();
    setState({ furthest: 60, campaignComplete: true, playRandom });
    render(<Home />);
    await userEvent.click(screen.getByRole('button', { name: 'Play Random' }));
    expect(playRandom).toHaveBeenCalledOnce();
    expect(window.location.hash).toBe('#/play');
  });
});

describe('continue reloads only when needed', () => {
  beforeEach(() => {
    useGameStore.setState(useGameStore.getInitialState());
    resetStore();
    useGameStore.getState().unlockUpTo(12);
  });

  it('reloads the frontier board when arriving from another mode', async () => {
    useGameStore.setState({ mode: 'daily', level: 12 });
    render(<Home />);
    await userEvent.click(screen.getByRole('button', { name: 'Continue · Level 12' }));
    expect(useGameStore.getState()).toMatchObject({ mode: 'campaign', level: 12 });
    expect(window.location.hash).toBe('#/play');
  });

  it('keeps the in-progress board when already on the frontier level', async () => {
    useGameStore.getState().loadLevel(12);
    const { current } = useGameStore.getState();
    render(<Home />);
    await userEvent.click(screen.getByRole('button', { name: 'Continue · Level 12' }));
    expect(useGameStore.getState().current).toBe(current);
    expect(window.location.hash).toBe('#/play');
  });
});

describe('daily challenge', () => {
  it('starts the daily and routes to play', async () => {
    const playDaily = vi.fn();
    setState({ playDaily });
    render(<Home />);
    await userEvent.click(screen.getByRole('button', { name: /Daily Challenge/ }));
    expect(playDaily).toHaveBeenCalledOnce();
    expect(window.location.hash).toBe('#/play');
  });

  it('marks today solved once the daily result is recorded', () => {
    setState({ dailyResult: { stars: 3 } as never });
    render(<Home />);
    expect(screen.getByLabelText('Solved today')).toBeInTheDocument();
  });

  it('opens the calendar, which carries the streak', async () => {
    setState({ dailyStreak: 4 });
    render(<Home />);
    const calendar = screen.getByRole('button', { name: 'Daily calendar, 4 day streak' });
    expect(calendar).toHaveTextContent('4');
    await userEvent.click(calendar);
    expect(window.location.hash).toBe('#/daily');
  });

  it('names the calendar without a streak', () => {
    render(<Home />);
    expect(screen.getByRole('button', { name: 'Daily calendar' })).toHaveTextContent('');
  });
});

describe('the restore link', () => {
  let display: MockInstance<typeof window.matchMedia>;
  const standalone = () =>
    display.mockImplementation((query) => {
      return { matches: query === '(display-mode: standalone)', media: query } as MediaQueryList;
    });
  const link = () => screen.queryByRole('button', { name: 'Restore progress' });

  beforeEach(() => {
    display = vi.spyOn(window, 'matchMedia');
    useGameStore.setState(useGameStore.getInitialState());
    resetStore();
  });
  // Only this spy: a restore of all mocks would also undo the one for the share helper.
  afterEach(() => display.mockRestore());

  it('opens the restore field from an installed app with no progress', async () => {
    standalone();
    render(<Home />);
    await userEvent.click(screen.getByRole('button', { name: 'Restore progress' }));
    expect(window.location.hash).toBe('#/settings/restore');
  });

  it('does not show in a browser tab, or once there is progress', () => {
    const { unmount } = render(<Home />);
    expect(link()).not.toBeInTheDocument();
    unmount();

    standalone();
    useGameStore.getState().unlockUpTo(2);
    render(<Home />);
    expect(link()).not.toBeInTheDocument();
  });
});

describe('secondary navigation', () => {
  it('Settings routes to the settings screen', async () => {
    render(<Home />);
    await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(window.location.hash).toBe('#/settings');
  });

  it.each([
    ['shared', ''],
    ['copied', 'Copied!'],
    ['cancelled', ''],
    ['failed', 'Could not share. Try again.'],
  ] as const)('Share: the result "%s" shows "%s"', async (outcome, text) => {
    vi.mocked(shareOrCopy).mockResolvedValueOnce(outcome);
    render(<Home />);
    await userEvent.click(screen.getByRole('button', { name: 'Share Magic Color' }));
    expect(shareOrCopy).toHaveBeenCalledOnce();
    expect(screen.getByRole('status').textContent).toBe(text);
  });
});
