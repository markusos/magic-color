import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import { shareOrCopy } from '../share';
import { resetStore } from '../test/store';
import { passDoubleTap, stopTapClock } from '../test/taps';

vi.mock('../share', () => ({ shareOrCopy: vi.fn().mockResolvedValue('shared') }));

beforeEach(() => {
  vi.mocked(shareOrCopy).mockClear();
  stopTapClock();
  // jsdom has no `scrollTo`, which the level list calls, and no ResizeObserver, which the board needs.
  if (!Element.prototype.scrollTo) Element.prototype.scrollTo = vi.fn();
  vi.stubGlobal(
    'ResizeObserver',
    vi.fn(() => ({ observe: vi.fn(), disconnect: vi.fn() })),
  );
  resetStore();
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.location.hash = '';
});

// Home has its Share button where each of these screens has the way back.
it.each([
  ['play', 'Home'],
  ['daily', 'Back'],
  ['settings', 'Back'],
  ['levels', 'Back'],
  ['stats', 'Back'],
])('a double tap on the way back from "%s" does not share', async (from, back) => {
  window.location.hash = `#/${from}`;
  render(<App />);
  await userEvent.click(screen.getByRole('button', { name: back }));
  expect(window.location.hash).toBe('#/');
  await userEvent.click(screen.getByRole('button', { name: 'Share Magic Color' }));
  expect(shareOrCopy).not.toHaveBeenCalled();

  passDoubleTap();
  await userEvent.click(screen.getByRole('button', { name: 'Share Magic Color' }));
  expect(shareOrCopy).toHaveBeenCalledOnce();
});
