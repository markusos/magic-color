import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { Progress } from '../../store/progress';
import { useGameStore } from '../../store/gameStore';
import { board } from '../../test/board';
import { flushLoad, playBoard, resetStore } from '../../test/store';
import { DailyCalendar } from './DailyCalendar';

const store = () => useGameStore.getState();
const button = (name: string) => screen.getByRole('button', { name });
const month = () => screen.getByRole('heading', { level: 2 }).textContent;
const click = (name: string) => fireEvent.click(button(name));

/** Give the player these results, as a restored backup does. */
const solve = (daily: Progress['daily']) =>
  store().restoreProgress({
    version: 1,
    current: 1,
    best: {},
    stars: {},
    randomHardBestStreak: 0,
    hintsUsed: 0,
    daily,
  });

function setTime(time: string) {
  vi.setSystemTime(new Date(time));
  resetStore();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  setTime('2026-06-26T12:00:00Z');
});
afterEach(() => {
  vi.useRealTimers();
  window.location.hash = '';
});

describe('the days of a month', () => {
  it('names each day with its state, and closes the days without a board', () => {
    solve({ '2026-06-24': { stars: 3, moves: 20, late: true } });
    render(<DailyCalendar />);
    expect(month()).toBe('June 2026');
    expect(screen.getAllByRole('listitem')).toHaveLength(30);

    expect(button('June 24, 3 of 3 stars')).toBeEnabled();
    expect(button('June 25, not solved')).toBeEnabled();
    expect(button('June 26, today, not solved')).toHaveAttribute('aria-current', 'date');
    for (const closed of ['June 23', 'June 27']) {
      expect(button(closed)).toBeDisabled();
      click(closed);
    }
    expect(window.location.hash).toBe('');
    expect(store().mode).toBe('campaign');
  });

  it('opens a day from before the release when it has a result', () => {
    solve({ '2026-05-30': { stars: 1, moves: 40, late: false } });
    render(<DailyCalendar />);
    click('Previous month');
    expect(month()).toBe('May 2026');
    expect(button('May 30, 1 of 3 stars')).toBeEnabled();
    expect(button('May 29')).toBeDisabled();
    expect(button('Previous month')).toHaveAttribute('aria-disabled', 'true');
  });

  it('shows the streak only when there is one', () => {
    const { unmount } = render(<DailyCalendar />);
    expect(screen.queryByText(/day streak/)).not.toBeInTheDocument();
    expect(screen.getByText('Past days do not change your streak.')).toBeInTheDocument();
    unmount();
    solve({ '2026-06-26': { stars: 1, moves: 40, late: false } });
    render(<DailyCalendar />);
    expect(screen.getByText('1 day streak')).toBeInTheDocument();
  });
});

describe('the month arrows', () => {
  it('go through the year change, and stop at the first and the last month', () => {
    setTime('2027-01-01T12:00:00Z');
    render(<DailyCalendar />);
    expect(month()).toBe('January 2027');
    click('Next month'); // no board yet
    expect(month()).toBe('January 2027');

    click('Previous month');
    expect(month()).toBe('December 2026');
    for (let i = 0; i < 9; i++) click('Previous month');
    expect(month()).toBe('June 2026');

    for (let i = 0; i < 9; i++) click('Next month');
    expect(month()).toBe('January 2027');
  });

  it('keep the focus at the end of the range', () => {
    render(<DailyCalendar />);
    const arrow = button('Previous month');
    arrow.focus();
    fireEvent.click(arrow);
    expect(arrow).toHaveFocus();
  });
});

describe('a day change while the calendar is open', () => {
  it('opens the new day, month and year at midnight UTC', () => {
    setTime('2026-12-31T23:59:00Z');
    solve({ '2026-12-31': { stars: 2, moves: 30, late: false } });
    render(<DailyCalendar />);
    expect(button('December 31, today, 2 of 3 stars')).toBeInTheDocument();

    act(() => void vi.advanceTimersByTime(61_000));
    expect(month()).toBe('January 2027');
    expect(button('January 1, today, not solved')).toBeEnabled();
    expect(screen.getByText('1 day streak')).toBeInTheDocument(); // today is still open
    click('Previous month');
    expect(button('December 31, 2 of 3 stars')).not.toHaveAttribute('aria-current');

    // The timer for the next midnight runs too: the day in between had no result.
    act(() => void vi.advanceTimersByTime(24 * 60 * 60 * 1000));
    expect(month()).toBe('December 2026'); // the month that the player chose
    expect(screen.queryByText(/day streak/)).not.toBeInTheDocument();
    click('Next month');
    expect(button('January 2, today, not solved')).toBeEnabled();
  });

  it('opens the new month also after a past day of the old one', () => {
    setTime('2026-12-31T23:59:00Z');
    useGameStore.setState({ mode: 'daily', dailyKey: '2026-12-05', dailyLate: true });
    render(<DailyCalendar />);
    expect(month()).toBe('December 2026');

    act(() => void vi.advanceTimersByTime(61_000));
    expect(month()).toBe('January 2027');
    expect(button('January 1, today, not solved')).toBeEnabled();
  });

  it('follows when the app comes back to the front', () => {
    render(<DailyCalendar />);
    vi.setSystemTime(new Date('2026-06-28T08:00:00Z')); // no timer ran while the phone slept
    fireEvent(document, new Event('visibilitychange'));
    expect(button('June 28, today, not solved')).toBeEnabled();
    expect(button('June 27, not solved')).toBeEnabled();
  });
});

it('a missed day gets its star, the streak stays, and the calendar returns to its month', async () => {
  setTime('2026-08-02T12:00:00Z');
  solve({ '2026-08-02': { stars: 2, moves: 30, late: false } });
  const { unmount } = render(<DailyCalendar />);
  click('Previous month');
  click('July 31, not solved');
  expect(window.location.hash).toBe('#/play');
  unmount();
  await flushLoad();
  expect(store()).toMatchObject({ loading: false, mode: 'daily', dailyKey: '2026-07-31' });
  playBoard(board([['ruby', 'ruby', 'ruby'], ['ruby'], []], 4), { optimal: 1, twoStarMax: 2 });
  store().tapBottle(1);
  store().tapBottle(0);

  render(<DailyCalendar />);
  expect(month()).toBe('July 2026');
  expect(button('July 31, 3 of 3 stars')).toBeInTheDocument();
  expect(screen.getByText('1 day streak')).toBeInTheDocument();
});
