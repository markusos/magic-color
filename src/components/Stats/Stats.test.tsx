import { beforeEach, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Stats } from './Stats';
import { useGameStore } from '../../store/gameStore';

// No moves yet, so only a hint can take stars away.
beforeEach(() =>
  useGameStore.setState({ moves: [], undos: 0, optimal: 10, twoStarMax: 13, hintUsed: false }),
);

it('starts at three stars', () => {
  render(<Stats />);
  expect(screen.getByLabelText('3 of 3 stars')).toBeInTheDocument();
});

it('shows one star at most after a hint', () => {
  useGameStore.setState({ hintUsed: true });
  render(<Stats />);
  expect(screen.getByLabelText('1 of 3 stars')).toBeInTheDocument();
});
