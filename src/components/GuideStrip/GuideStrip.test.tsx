import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GameScreen } from '../GameScreen/GameScreen';
import { useGameStore } from '../../store/gameStore';
import { board } from '../../test/board';
import { playBoard, resetStore } from '../../test/store';
import { passDoubleTap, stopTapClock } from '../../test/taps';

const store = () => useGameStore.getState();
const tube = (n: number) => screen.getByRole('button', { name: new RegExp(`^bottle ${n},`) });
const text = () => screen.getByRole('status').textContent;
/** The numbers of the marked tubes: the source, and the target once the source is in hand. */
const marked = () =>
  screen
    .getAllByRole('button')
    .flatMap((el) => /^bottle (\d).*hint: pour/.exec(el.getAttribute('aria-label') ?? '')?.[1] ?? [])
    .map(Number);

beforeEach(() => {
  stopTapClock();
  // jsdom has no layout to observe.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  resetStore();
  store().continueCampaign();
  render(<GameScreen />);
});
afterEach(() => vi.unstubAllGlobals());

it('leads a new player through three pours to level 1', async () => {
  expect(screen.getByText('How to play')).toBeInTheDocument();
  expect(text()).toBe('Tap the marked tube to pick up its top color. Bottle 1.');
  expect(marked()).toEqual([1]);
  await userEvent.click(tube(1));
  expect(text()).toBe('Now tap the empty tube to pour. Bottle 3.');
  expect(marked()).toEqual([1, 3]);
  await userEvent.click(tube(3));

  for (let pour = 2; pour <= 3; pour++) {
    const [from = 0, ...others] = marked();
    expect(others).toEqual([]);
    expect(text()).toBe(`Good. Tap the next marked tube. Bottle ${from}.`);
    await userEvent.click(tube(from));
    const to = marked().find((n) => n !== from) ?? 0;
    expect(text()).toBe(`Tap the other marked tube. The colors match. Bottle ${to}.`);
    await userEvent.click(tube(to));
  }

  const panel = screen.getByRole('dialog', { name: 'You got it!' });
  expect(panel).toHaveTextContent('Fill each tube with one color to win. Fewer pours earn more stars.');
  expect(screen.queryByRole('img', { name: /stars/ })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Start Level 1' }));
  expect(screen.getByText('Level 1')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Skip' })).not.toBeInTheDocument();
});

it('explains the gold rings after a tap on another tube', async () => {
  await userEvent.click(tube(2));
  expect(text()).toBe('You can pour into each tube with a gold ring.');
  expect(marked()).toEqual([]);
  expect(tube(3)).toHaveAccessibleName(/valid target/);
});

it('gives the general rule, and marks the way back, when the chosen tube has no gold ring', async () => {
  await userEvent.click(tube(1));
  await userEvent.click(tube(3));
  const [next = 0] = marked();
  await userEvent.click(tube(next === 1 ? 2 : 1));
  expect(text()).toBe('Pour a color onto the same color, or into an empty tube.');
  expect(marked()).toEqual([next]);
});

it('gives the general rule when there is no pour to mark', () => {
  act(() =>
    playBoard(
      board(
        [
          ['r', 'g'],
          ['g', 'r'],
        ],
        2,
      ),
    ),
  );
  expect(text()).toBe('Pour a color onto the same color, or into an empty tube.');
  expect(marked()).toEqual([]);
});

it('Skip goes to level 1, focuses its board, and ignores the second tap of a double tap', async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Skip' }));
  expect(screen.getByText('Level 1')).toBeInTheDocument();
  await userEvent.click(tube(1));
  expect(tube(1)).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByRole('group', { name: 'Board' })).toHaveFocus();
  passDoubleTap();
  await userEvent.click(tube(1));
  expect(tube(1)).toHaveAttribute('aria-pressed', 'true');
});

it('offers Undo and Restart, but no Hint', async () => {
  const button = (name: string) => screen.getByRole('button', { name });
  expect(button('Hint')).toBeDisabled();
  await userEvent.click(tube(1));
  await userEvent.click(tube(3));
  await userEvent.click(button('Undo'));
  expect(marked()).toEqual([1]);
  await userEvent.click(button('Restart'));
  expect(store().mode).toBe('guide');
  expect(marked()).toHaveLength(1);
});
