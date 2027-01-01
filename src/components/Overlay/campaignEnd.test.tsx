import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CAMPAIGN_LENGTH } from '../../game/progression';
import type { Stars } from '../../game/stars';
import { useGameStore } from '../../store/gameStore';
import { board } from '../../test/board';
import { flushLoad, playBoard, resetStore } from '../../test/store';
import { Overlay } from './Overlay';

const store = () => useGameStore.getState();

/** Give each level from `first` to `last` the same result. */
function solve(first: number, last: number, stars: Stars) {
  const levels = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  store().restoreProgress({
    version: 1,
    current: last,
    best: Object.fromEntries(levels.map((level) => [level, 90])),
    stars: Object.fromEntries(levels.map((level) => [level, stars])),
    randomHardBestStreak: 0,
    hintsUsed: 0,
    daily: {},
  });
}

/** Win `level` with one pour for 3 stars, while the overlay is on the page. */
function winLevel(level: number) {
  act(() => {
    store().loadLevel(level);
    playBoard(board([['r', 'r', 'r'], ['r'], []]), { optimal: 1, twoStarMax: 2 });
  });
  render(<Overlay />);
  act(() => {
    store().tapBottle(1);
    store().tapBottle(0);
  });
}

beforeEach(resetStore);

afterEach(() => {
  window.location.hash = '';
});

describe('the end of the campaign', () => {
  it('shows the finale, with the stars of this win', () => {
    solve(1, CAMPAIGN_LENGTH - 1, 2);
    winLevel(CAMPAIGN_LENGTH);
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Campaign complete!');
    expect(screen.getByText('All 240 levels solved · 481 of 720 stars')).toBeInTheDocument();
    expect(screen.getByText('Perfect!')).toBeInTheDocument();
  });

  it('shows the finale again on a replay, with the better stars', () => {
    solve(1, CAMPAIGN_LENGTH, 2);
    winLevel(CAMPAIGN_LENGTH);
    expect(screen.getByText('All 240 levels solved · 481 of 720 stars')).toBeInTheDocument();
  });

  it('starts a random board with "Play Random"', async () => {
    solve(1, CAMPAIGN_LENGTH - 1, 2);
    winLevel(CAMPAIGN_LENGTH);
    const random = screen.getByRole('button', { name: 'Play Random' });
    expect(random).toHaveFocus();
    await userEvent.click(random);
    await act(flushLoad);
    expect(store().mode).toBe('endless');
    expect(store().status).toBe('playing');
  });

  it('goes to the start screen with "Home"', async () => {
    window.location.hash = '#/play';
    solve(1, CAMPAIGN_LENGTH - 1, 2);
    winLevel(CAMPAIGN_LENGTH);
    await userEvent.click(screen.getByRole('button', { name: 'Home' }));
    expect(window.location.hash).toBe('#/');
  });

  it('shows the normal result and "Play Random" when an unlock left a gap', () => {
    solve(2, CAMPAIGN_LENGTH - 1, 3);
    winLevel(CAMPAIGN_LENGTH);
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Perfect!');
    expect(screen.getByRole('button', { name: 'Play Random' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Home' })).not.toBeInTheDocument();
  });
});
