/** Fixtures for specs that play on the real game store. */
import { createGameStore, useGameStore, type GameStore } from '../store/gameStore';
import { storageKey } from '../storage';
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

/**
 * Start the app from stored data: write `saved` to storage, and build a store from all that is there. A
 * key is a name without the app's prefix, for example `v1` for the progress. A string is stored as it is,
 * so that a spec can store damaged data. With no argument, this is a reload.
 */
export function bootStore(saved: Record<string, unknown> = {}) {
  for (const [name, value] of Object.entries(saved)) {
    localStorage.setItem(storageKey(name), typeof value === 'string' ? value : JSON.stringify(value));
  }
  return createGameStore();
}

/** Start a spec as a new player: no saved progress, default settings, and level 1 in play. */
export function resetStore(): void {
  localStorage.clear();
  sessionStorage.clear();
  useGameStore.getState().startOver();
  useGameStore.getState().loadLevel(1); // Start Over shows the guided board first
}
