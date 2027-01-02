/** The backup group on the real store: what the player reads, and what the device keeps. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BackupSettings } from './BackupSettings';
import { InstallInstructions } from '../InstallBanner/InstallInstructions';
import { createCampaign } from '../../store/campaign';
import { useGameStore } from '../../store/gameStore';
import { encodeBackup } from '../../store/backup';
import { resetStore } from '../../test/store';

const CODE = encodeBackup({
  version: 1,
  current: 84,
  best: { 1: 18, 83: 41 },
  stars: { 1: 3, 83: 1 },
  randomHardBestStreak: 0,
  hintsUsed: 0,
  daily: { '2026-07-01': { stars: 2, moves: 31, late: false } },
  epoch: 0,
});

const store = () => useGameStore.getState();
const button = (name: string) => screen.getByRole('button', { name });
const field = () => screen.getByRole('textbox', { name: 'Backup code' });

beforeEach(resetStore);
afterEach(() => vi.restoreAllMocks());

/** Open the restore field and insert `text` in one step, as a paste does. */
async function insert(text: string) {
  const user = userEvent.setup();
  await user.click(button('Restore from a code'));
  expect(field()).toHaveFocus();
  await user.paste(text);
  return user;
}

describe('copy', () => {
  it('has nothing to copy for a new player', () => {
    render(<BackupSettings restoreOpen={false} />);
    expect(button('Copy backup code')).toBeDisabled();
    expect(screen.getByText('Nothing to back up yet.')).toBeInTheDocument();
  });

  it('puts a code on the clipboard that restores this progress', async () => {
    store().unlockUpTo(20);
    const user = userEvent.setup();
    render(<BackupSettings restoreOpen={false} />);
    await user.click(button('Copy backup code'));
    expect(await screen.findByText('Backup code copied.')).toHaveAttribute('role', 'status');
    const code = await navigator.clipboard.readText();

    act(resetStore);
    await user.click(button('Restore from a code'));
    await user.click(field());
    await user.paste(code);
    await user.click(button('Restore'));
    expect(store().furthest).toBe(20);
  });

  it('shows the code, selected, when the browser denies the clipboard', async () => {
    store().unlockUpTo(20);
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new DOMException('no', 'NotAllowedError'));
    render(<BackupSettings restoreOpen={false} />);
    await user.click(button('Copy backup code'));
    const shown = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Your backup code' });
    expect(screen.getByText('Copy the code below.')).toBeInTheDocument();
    expect(shown).toHaveValue(store().backupCode());
    expect(shown).toHaveFocus();
    expect(shown.selectionEnd - shown.selectionStart).toBe(shown.value.length);
  });
});

describe('restore', () => {
  it('compares the code with this device first, and then adds it', async () => {
    store().unlockUpTo(3);
    render(<BackupSettings restoreOpen={false} />);
    const user = await insert(CODE);
    expect(screen.getByText(/Code: level 84, 4 stars, 1 daily board\./)).toHaveTextContent(
      'This device: level 3, 0 stars, 0 daily boards.',
    );
    expect(store().furthest).toBe(3);

    await user.click(button('Restore'));
    expect(screen.getByText('Progress restored.')).toHaveAttribute('role', 'status');
    expect(screen.getByText(/This device: level 84, 4 stars, 1 daily board\./)).toBeInTheDocument();
    expect(createCampaign().furthest).toBe(84);
  });

  it.each([
    ['hello', 'This is not a Magic Color backup code.'],
    [CODE.slice(0, -3), 'This code is not complete. Copy it again.'],
    ['MC2.abc.def', 'This code comes from a newer version. Update the app and try again.'],
  ])('explains why it cannot use %s', async (text, message) => {
    render(<BackupSettings restoreOpen={false} />);
    await insert(text);
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(field()).toHaveAccessibleDescription(message);
    expect(field()).toBeInvalid();
    expect(screen.queryByRole('button', { name: 'Restore' })).not.toBeInTheDocument();
  });

  it('works on the second tap after a Start Over in another tab', async () => {
    store().unlockUpTo(3);
    render(<BackupSettings restoreOpen={false} />);
    const user = await insert(CODE);
    createCampaign().reset();

    await user.click(button('Restore'));
    expect(screen.getByRole('alert')).toHaveTextContent('Progress was reset in another tab. Try again.');
    expect(field()).toHaveValue(CODE);

    await user.click(button('Restore'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('Progress restored.')).toBeInTheDocument();
    expect(createCampaign().furthest).toBe(84);
  });

  it('says when the browser could not save the result', async () => {
    render(<BackupSettings restoreOpen={false} />);
    const user = await insert(CODE);
    vi.spyOn(Object.getPrototypeOf(localStorage) as Storage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    await user.click(button('Restore'));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Restored for now, but this browser could not save it.',
    );
    expect(store().furthest).toBe(84);
  });

  it('opens the field from a link without the keyboard', () => {
    render(<BackupSettings restoreOpen />);
    expect(field()).not.toHaveFocus();
    expect(screen.getByRole('region', { name: 'Progress backup' })).toHaveFocus();
  });
});

describe('the install steps', () => {
  const STEP = /The Home Screen app may not see this progress\./;
  const install = () => Promise.resolve(false);

  it('add a backup step on iOS only when there is progress to move', () => {
    const { rerender } = render(<InstallInstructions platform="ios" install={install} />);
    expect(screen.queryByText(STEP)).not.toBeInTheDocument();
    act(() => store().unlockUpTo(5));
    expect(screen.getByText(STEP)).toBeInTheDocument();
    expect(button('Copy backup code')).toBeEnabled();
    rerender(<InstallInstructions platform="android" install={install} />);
    expect(screen.queryByText(STEP)).not.toBeInTheDocument();
  });
});
