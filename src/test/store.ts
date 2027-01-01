/** Fixtures for specs that play on the real game store. */
import { useGameStore, type GameStore } from '../store/gameStore';
import { wasmStuck } from '../game/coreWasm';
import { emptyOverlays } from '../game/mechanics';
import type { GameState } from '../game/types';

/**
 * Put a hand-made board in play as a new attempt, in the current mode. The board has no mechanics
 * unless `overrides` adds them. An overlay in `overrides` also becomes the one that Restart restores.
 */
export function playBoard(state: GameState, overrides: Partial<GameStore> = {}): void {
  // Restart is the store's own way to clear an attempt, so a new attempt field needs no change here.
  useGameStore.getState().restart();
  wasmStuck.reset(state);
  const { hidden, funnels, ice } = { ...emptyOverlays(state), ...overrides };
  useGameStore.setState({
    current: state,
    initial: state,
    hidden,
    initialHidden: hidden,
    funnels,
    initialFunnels: funnels,
    ice,
    initialIce: ice,
    status: 'playing',
    loading: false,
    ...overrides,
  });
}

/** Wait until a deferred board load has run. It waits for the same two frames as `deferAfterPaint`. */
export const flushLoad = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

/** Start a spec as a new player: no saved progress, default settings, and level 1 in play. */
export function resetStore(): void {
  localStorage.clear();
  useGameStore.getState().startOver();
}
