import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CAMPAIGN_LENGTH, CHAPTER_LEN } from '../../game/progression';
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

/** Win `level` with one pour for `stars`, while the overlay is on the page. */
function winLevel(level: number, stars: 2 | 3 = 3) {
  act(() => {
    store().loadLevel(level);
    playBoard(board([['r', 'r', 'r'], ['r'], []]), { optimal: stars === 3 ? 1 : 0, twoStarMax: 2 });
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

describe('the end of a chapter', () => {
  it.each([1, 2, 3])('sums up chapter %i, with the stars of this win', (chapter) => {
    const last = chapter * CHAPTER_LEN;
    solve(1, last - 1, 2);
    winLevel(last);
    expect(screen.getByRole('dialog')).toHaveAccessibleName(`Chapter ${chapter} complete`);
    expect(screen.getByText('121 of 180 stars · 1 level with 3 stars')).toBeInTheDocument();
    expect(screen.getByText('Perfect!')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next Level' })).toHaveFocus();
  });

  it('shows the summary again on a replay, and keeps the better stars', () => {
    solve(1, 200, 3);
    winLevel(CHAPTER_LEN, 2);
    expect(screen.getByText('Nicely done!')).toBeInTheDocument();
    expect(screen.getByText('180 of 180 stars · 60 levels with 3 stars')).toBeInTheDocument();
  });

  it('shows the normal win panel when one level of the chapter has no star', () => {
    solve(2, CHAPTER_LEN - 1, 3);
    winLevel(CHAPTER_LEN);
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Perfect!');
    expect(screen.queryByText(/Chapter 1/)).not.toBeInTheDocument();
  });

  it('ignores a gap in another chapter', () => {
    solve(CHAPTER_LEN + 1, 2 * CHAPTER_LEN - 1, 3);
    winLevel(2 * CHAPTER_LEN);
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Chapter 2 complete');
  });

  it('shows nothing extra on the level before the last one', () => {
    solve(1, CHAPTER_LEN, 3);
    winLevel(CHAPTER_LEN - 1);
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Perfect!');
  });

  it('keeps the summary off a random board', () => {
    solve(1, CHAPTER_LEN, 3);
    winLevel(CHAPTER_LEN);
    act(() => useGameStore.setState({ mode: 'endless' }));
    expect(screen.queryByText('Chapter 1 complete')).not.toBeInTheDocument();
  });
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

  it('shows no finale on a level past the campaign', () => {
    solve(1, CAMPAIGN_LENGTH, 2);
    winLevel(CAMPAIGN_LENGTH + 1);
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Perfect!');
    expect(screen.getByRole('button', { name: 'Play Random' })).toBeInTheDocument();
  });
});

describe('while the panel leaves', () => {
  it.each([
    { level: CAMPAIGN_LENGTH - 1, first: 1, button: 'Next Level' },
    { level: CAMPAIGN_LENGTH, first: 1, button: 'Play Random' },
    { level: CAMPAIGN_LENGTH, first: 2, button: 'Play Random' },
  ])('keeps its text on level $level, solved from $first', ({ level, first, button }) => {
    solve(first, level - 1, 2);
    winLevel(level);
    const { textContent } = screen.getByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: button }));
    expect(screen.getByRole('dialog')).toHaveTextContent(textContent ?? '', { normalizeWhitespace: false });
  });
});
