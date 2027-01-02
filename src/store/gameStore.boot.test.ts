/** The store that a player gets at the start of the app: built from what the browser has saved. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createCampaign } from './campaign';
import { createGameStore } from './gameStore';
import { getLevel } from '../game/levelLoader';

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

it('starts a new player on level 1', () => {
  const s = createGameStore().getState();
  expect(s).toMatchObject({ level: 1, mode: 'campaign', status: 'playing', loading: false, furthest: 1 });
  expect(s.current.bottles).toHaveLength(getLevel(1).state.bottles.length);
  expect(s.campaignStats().hintsUsed).toBe(0);
});

it('continues at the saved level, with its board, limits and instant first hint', () => {
  createCampaign().reach(200);
  const store = createGameStore();
  const { current, hidden, funnels, ice, ...s } = store.getState();
  const saved = getLevel(200);
  expect(s).toMatchObject({
    level: 200,
    furthest: 200,
    phase: saved.phase,
    mechanics: saved.mechanics,
    optimal: saved.optimal,
    twoStarMax: saved.twoStarMax,
    moves: [],
  });
  expect(current.bottles.map((b) => b.length)).toEqual(saved.state.bottles.map((b) => b.length));
  expect(hidden).toEqual(saved.hidden);
  expect(funnels.map((f) => f !== null)).toEqual(saved.funnels.map((f) => f !== null));
  expect(ice.map((col) => col.map((c) => c !== null))).toEqual(
    saved.ice.map((col) => col.map((c) => c !== null)),
  );

  // Level 200 spends the whole hint budget, so only the committed first pour can answer.
  store.getState().requestHint();
  expect(store.getState().hint).toEqual(saved.firstMove);
});

it('gives each store its own state', () => {
  const first = createGameStore();
  first.getState().requestHint();
  expect(first.getState()).toMatchObject({ hintUsed: true });
  localStorage.clear(); // else the second store resumes the attempt of the first
  expect(createGameStore().getState()).toMatchObject({ hintUsed: false });
});
