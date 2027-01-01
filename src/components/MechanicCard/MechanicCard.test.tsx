import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MechanicCard } from './MechanicCard';
import { useGameStore } from '../../store/gameStore';
import { useOnboarding } from '../../store/onboarding';
import { decodeBackup, encodeBackup } from '../../store/backup';
import type { Mechanic } from '../../game/types';
import { board } from '../../test/board';
import { flushLoad, playBoard, resetStore } from '../../test/store';

const store = () => useGameStore.getState();
const seen = () => useOnboarding.getState().seenMechanics;

/** Open `level` as a player who has seen the cards of `known`. */
function open(level: number, known: Mechanic[] = []) {
  useOnboarding.getState().markSeen(known);
  store().loadLevel(level);
  render(<MechanicCard />);
}

/** The mechanics that a card with a list explains, by their names on the card. */
const listed = () =>
  within(screen.getByRole('list'))
    .getAllByRole('heading')
    .map((el) => el.textContent);

/** The card animates out, so wait for its removal. */
const expectCardGone = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

/** Wait until the card accepts a tap. It ignores the second tap of a double tap. */
const waitForTaps = () => act(() => new Promise((resolve) => setTimeout(resolve, 450)));

async function tapGotIt() {
  await waitForTaps();
  await userEvent.click(screen.getByRole('button', { name: 'Got it' }));
}

beforeEach(resetStore);

describe('the card for one mechanic', () => {
  it.each<[number, Mechanic[], string, RegExp]>([
    // A pour ON TOP covers the dark cell. Only a pour out of the tube reveals it (core/src/hidden.rs).
    [61, [], 'Hidden Colors', /pour away the colors above a dark cell/i],
    [122, ['hidden'], 'Color Locks', /locks a tube to that one color/i],
    [181, ['hidden', 'funnel'], 'Deep Freeze', /can't be poured out/i],
  ])('explains what is new on level %i', (level, known, title, blurb) => {
    open(level, known);
    expect(screen.getByText('New mechanic')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toHaveAccessibleName(title);
    expect(screen.getByText(blurb)).toBeInTheDocument();
  });

  // Level 121 lists hidden colors as a mechanic, but its board has none.
  it('explains only what the board really has', () => {
    open(121);
    expect(store().mechanics).toContain('hidden');
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Color Locks');
  });

  // The card blocks the board, so a keyboard player must get in and out of it.
  it('takes focus and closes on Escape', async () => {
    open(61);
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('button', { name: 'Got it' })).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    await expectCardGone();
    expect(seen()).toEqual(['hidden']);
  });

  it('ignores the second tap of a double tap on "Next Level"', async () => {
    open(61);
    const button = screen.getByRole('button', { name: 'Got it' });
    const backdrop = screen.getByRole('dialog').parentElement;
    if (!backdrop) throw new Error('expected a backdrop around the card');
    await userEvent.click(button);
    await userEvent.click(backdrop);
    expect(seen()).toEqual([]);
    expect(button).toHaveFocus();
    await userEvent.keyboard('{Enter}'); // a key works at once
    expect(seen()).toEqual(['hidden']);
  });

  it('stays when a pour reveals the last hidden cell', async () => {
    playBoard(board([['r', 'g'], ['g'], ['r']]), { hidden: [[true, false], [false], [false]] });
    render(<MechanicCard />);
    act(() => [0, 1].forEach((tube) => store().tapBottle(tube)));
    expect(store().hidden.flat()).not.toContain(true);
    await userEvent.keyboard('{Enter}'); // a card that animates out is still on the page, but ignores this
    expect(seen()).toEqual(['hidden']);
  });

  it('stays open after a tap on it, and closes after a tap outside it', async () => {
    open(61);
    const backdrop = screen.getByRole('dialog').parentElement;
    if (!backdrop) throw new Error('expected a backdrop around the card');
    await waitForTaps();
    await userEvent.click(screen.getByText('New mechanic'));
    expect(seen()).toEqual([]);
    await userEvent.click(backdrop);
    expect(seen()).toEqual(['hidden']);
  });

  it('does not come back on a restart or on the next level', async () => {
    open(61);
    await tapGotIt();
    await expectCardGone();
    act(() => store().restart());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    act(() => store().loadLevel(62));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('the card for several mechanics', () => {
  it('explains all of them, and one tap closes it for good', async () => {
    open(181);
    expect(screen.getByRole('dialog')).toHaveAccessibleName('New on this board');
    expect(screen.queryByText('New mechanic')).not.toBeInTheDocument();
    expect(listed()).toEqual(['Hidden Colors', 'Color Locks', 'Deep Freeze']);
    await tapGotIt();
    await expectCardGone();
    expect(seen()).toEqual(['hidden', 'funnel', 'ice']);
  });

  it('leaves out a mechanic that the player knows', () => {
    open(181, ['hidden']);
    expect(listed()).toEqual(['Color Locks', 'Deep Freeze']);
  });
});

describe('the live modes', () => {
  // The daily depends on the date. The board of this day has all three mechanics. The clock goes on, because
  // jsdom takes the time of a tap from it.
  beforeEach(() =>
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-07-01T12:00:00Z'), shouldAdvanceTime: true }),
  );
  afterEach(() => vi.useRealTimers());

  it('explains the daily to a new player with one card, when the board is ready', async () => {
    store().loadLevel(61); // the board that stays in the store while the daily loads
    store().playDaily();
    render(<MechanicCard />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await act(flushLoad);
    expect(listed()).toEqual(['Hidden Colors', 'Color Locks', 'Deep Freeze']);
    await tapGotIt();
    await expectCardGone();
  });

  it('explains a random board', async () => {
    render(<MechanicCard />);
    act(() => store().loadRandom(1));
    await act(flushLoad);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});

describe('no card', () => {
  it('on a board with no mechanic', () => {
    open(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('when the attempt is over', () => {
    open(61);
    act(() => useGameStore.setState({ status: 'won' }));
    return expectCardGone();
  });

  it('for what a restored backup proves that the player knows', () => {
    const stars = Object.fromEntries(Array.from({ length: 180 }, (_, i) => [i + 1, 2 as const]));
    const code = encodeBackup({
      version: 1,
      current: 181,
      best: {},
      stars,
      randomHardBestStreak: 0,
      hintsUsed: 0,
      daily: {},
      epoch: 0,
    });
    const decoded = decodeBackup(code);
    if (decoded.kind !== 'ok') throw new Error(`expected a usable code, got ${decoded.kind}`);
    store().restoreProgress(decoded.backup);
    open(181);
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Deep Freeze');
  });
});

describe('the record of seen cards', () => {
  it('does not change when a restart or a load happens behind the card', async () => {
    open(61);
    act(() => store().restart());
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Hidden Colors');
    act(() => store().loadLevel(1));
    await expectCardGone();
    expect(seen()).toEqual([]);
    act(() => store().loadLevel(61));
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Hidden Colors');
  });

  it('is empty again after Start Over', async () => {
    open(61);
    await tapGotIt();
    await expectCardGone();
    act(() => store().startOver());
    act(() => store().loadLevel(61));
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Hidden Colors');
  });
});
