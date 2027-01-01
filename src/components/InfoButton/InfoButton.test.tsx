import { describe, expect, it, beforeEach, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { InfoButton } from './InfoButton';
import { useSettings } from '../../store/settings';
import { useGameStore } from '../../store/gameStore';
import { board } from '../../test/board';
import { playBoard, resetStore } from '../../test/store';

describe('InfoButton dialog behaviour', () => {
  // Both popovers sit over a full-screen backdrop, so they need the keyboard equivalent of tapping
  // that backdrop: Escape closes, and focus goes into the popover rather than staying on the board.
  it('the how-to popover takes focus and closes on Escape', async () => {
    render(<InfoButton />);
    await userEvent.click(screen.getByRole('button', { name: 'How to play' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleName('How to play');
    expect(dialog.contains(document.activeElement)).toBe(true);

    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    // Focus returns to the button that opened it, so the keyboard doesn't lose its place.
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'How to play' }));
  });
});

describe('InfoButton focus', () => {
  // A tap on the backdrop moves focus to <body> before the popover closes.
  it('returns to the button when nothing holds it at the close', async () => {
    render(<InfoButton />);
    const info = screen.getByRole('button', { name: 'How to play' });
    await userEvent.click(info);
    (document.activeElement as HTMLElement).blur();
    expect(document.activeElement).toBe(document.body);
    await userEvent.keyboard('{Escape}');
    expect(document.activeElement).toBe(info);
  });
});

describe('the mechanics in the help', () => {
  beforeEach(() => {
    useSettings.setState({ inspector: false });
    resetStore();
  });

  /** Open the help, and read the names of the mechanics in it. */
  async function helpNames() {
    render(<InfoButton />);
    await userEvent.click(screen.getByRole('button', { name: 'How to play' }));
    const items = within(screen.getByRole('dialog')).queryAllByRole('listitem');
    return items.map((item) => item.querySelector('strong')?.textContent);
  }

  it('are the ones on the board, and not all that the level lists', async () => {
    useGameStore.getState().loadLevel(121);
    expect(useGameStore.getState().mechanics).toContain('hidden');
    expect(await helpNames()).toEqual(['Color Locks']);
  });

  it('stay when a pour shows the last hidden cell', async () => {
    playBoard(board([['r', 'g'], ['g'], ['r']]), { hidden: [[true, false], [false], [false]] });
    act(() => [0, 1].forEach((tube) => useGameStore.getState().tapBottle(tube)));
    expect(useGameStore.getState().hidden.flat()).not.toContain(true);
    expect(await helpNames()).toEqual(['Hidden Colors']);
  });

  it('do not describe the previous board while a new one loads', async () => {
    useGameStore.getState().loadLevel(61);
    useGameStore.setState({ loading: true });
    expect(await helpNames()).toEqual([]);
  });
});

describe('InfoButton', () => {
  beforeEach(() => {
    useSettings.setState({ inspector: false, inspectorOpen: false });
    useGameStore.setState({
      level: 1,
      phase: 'easy',
      mode: 'campaign',
      mechanics: [],
      optimal: 16,
      twoStarMax: 18,
      current: board([['r', 'g'], []], 4),
    });
  });

  it('opens the how-to-play popover when the inspector is disabled', async () => {
    render(<InfoButton />);
    expect(screen.getByLabelText('How to play')).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('How to play'));
    expect(screen.getByText('How to play', { selector: 'h2' })).toBeInTheDocument();
  });

  it('has a visible close control', async () => {
    render(<InfoButton />);
    await userEvent.click(screen.getByLabelText('How to play'));
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('opens the inspector popover (not how-to) when the inspector is enabled', async () => {
    useSettings.setState({ inspector: true, inspectorOpen: false });
    render(<InfoButton />);
    // Starts closed, like how-to-play.
    expect(screen.getByLabelText('Show level inspector')).toBeInTheDocument();
    expect(screen.queryByLabelText('Level inspector')).not.toBeInTheDocument();

    await userEvent.click(screen.getByLabelText('Show level inspector'));
    expect(useSettings.getState().inspectorOpen).toBe(true);
    // The inspector readout shows, and no how-to-play popover appears.
    expect(screen.getByLabelText('Level inspector')).toBeInTheDocument();
    expect(screen.getByText('Inspector · L1')).toBeInTheDocument();
    expect(screen.queryByText('How to play', { selector: 'h2' })).not.toBeInTheDocument();
    // The button now offers to hide it.
    expect(screen.getByLabelText('Hide level inspector')).toBeInTheDocument();
  });

  it('closes the inspector popover when the button is tapped again', async () => {
    useSettings.setState({ inspector: true, inspectorOpen: true });
    render(<InfoButton />);
    expect(screen.getByLabelText('Level inspector')).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Hide level inspector'));
    expect(useSettings.getState().inspectorOpen).toBe(false);
  });

  // The popover stays on screen for its exit animation, so the second tap of a double tap reaches it.
  it.each([
    ['the auto-solve button', () => screen.getByRole('button', { name: 'auto-solve' })],
    ['the backdrop', () => screen.getByRole('dialog').previousElementSibling!],
  ])('a double tap on %s closes the inspector and leaves it closed', async (_label, target) => {
    useSettings.setState({ inspector: true, inspectorOpen: true });
    useGameStore.setState({ autoSolve: vi.fn() });
    render(<InfoButton />);
    await userEvent.dblClick(target());
    expect(useSettings.getState().inspectorOpen).toBe(false);
  });
});
