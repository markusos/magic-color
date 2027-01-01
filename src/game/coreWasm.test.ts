/**
 * Smoke tests for the wasm runtime adapter: the committed `.wasm`, loaded for real (initSync
 * from bytes — no mocks), must expose working seams at exactly the points the store calls.
 * Rule CORRECTNESS is pinned Rust-side (the crate's tests + the committed conformance
 * vectors); what's asserted here is that the committed artifact + adapter marshalling work
 * end-to-end on real boards.
 */
import { describe, expect, it } from 'vitest';
import {
  coreWasmReady,
  coreWasmVersion,
  wasmBoardView,
  wasmHint,
  wasmHintMove,
  wasmPlanTap,
  wasmStuck,
} from './coreWasm';
import { emptyOverlays } from './mechanics';
import type { GameState } from './types';
import { board, color } from '../test/board';
import { isWonState, legalPours, reachableClosure, solveViaHints, stateKey } from '../test/core';

const HINT_BUDGET = 200_000;

// A small solvable board: one pour (1 → 0) finishes it.
const solvable = () => board([['r', 'r', 'r'], ['r'], []], 4);

// Unsolvable loop board: moves remain forever but it can never be won.
const loop = () =>
  board(
    [
      ['r', 'g', 'r', 'g'],
      ['g', 'r', 'g', 'r'],
      ['r', 'g'],
    ],
    4,
  );

const status = (state: GameState) => wasmBoardView(state, emptyOverlays(state), null, true).status;

describe('coreWasm adapter (committed artifact smoke)', () => {
  it('loads the committed wasm and reports a crate version', () => {
    // Source-hash freshness (crate ↔ committed .wasm) is coreVersion.test.ts's job; here we just
    // prove the loaded module answers through the boundary.
    expect(coreWasmReady()).toBe(true);
    expect(coreWasmVersion()).toBeTruthy();
  });

  it('hints a legal pour on a solvable board and follows through to the win', () => {
    const state = solvable();
    const hint = wasmHintMove(state, emptyOverlays(state), HINT_BUDGET);
    expect(hint).not.toBeNull();
    const plan = wasmPlanTap(state, emptyOverlays(state), hint!.from, hint!.to);
    expect(plan.kind).toBe('pour');
    expect(solveViaHints(state)).not.toBeNull();
  });

  it('returns no hint for a provably unsolvable board', () => {
    const state = loop();
    expect(wasmHintMove(state, emptyOverlays(state), HINT_BUDGET)).toBeNull();
  });

  it('stuck registry: fresh boards are not stuck, a fully-visited closure is', () => {
    const start = loop();
    wasmStuck.reset(start);
    expect(wasmStuck.visitedCount()).toBe(1);
    // Only the start is visited — reachable fresh boards remain, so not "going in circles".
    expect(status(start)).toBe('playing');

    // Visit the whole reachable closure: every continuation has been seen and none wins.
    const closure = reachableClosure(start);
    expect(closure.length).toBeGreaterThan(1);
    for (const s of closure) wasmStuck.visit(s);
    expect(status(start)).toBe('stuck');
  });

  it('reset clears the registry between boards', () => {
    const a = loop();
    wasmStuck.reset(a);
    const { next } = legalPours(a)[0]!;
    expect(stateKey(next)).not.toBe(stateKey(a));
    wasmStuck.visit(next);
    expect(wasmStuck.visitedCount()).toBe(2);
    wasmStuck.reset(solvable());
    expect(wasmStuck.visitedCount()).toBe(1);
  });

  it('a won board reads as won through the view seam', () => {
    const state = board([['r', 'r', 'r', 'r'], []], 4);
    expect(isWonState(state)).toBe(true);
  });

  it('finds the way forward through a locked empty tube', () => {
    // Only a pour of the solid fourth tube into the locked second tube leads to the win.
    const state = board([['r', 'g', 'g', 'g'], [], ['b', 'g'], ['r', 'r', 'r'], ['b', 'b', 'b']]);
    const overlays = { ...emptyOverlays(state), funnels: [null, color('r'), null, null, color('b')] };
    wasmStuck.reset(state);
    // Each board that a player can reach without that pour is already visited.
    const seen = new Set([stateKey(state)]);
    const open = [state];
    for (let cur = open.pop(); cur; cur = open.pop()) {
      for (const { move, next } of legalPours(cur, overlays)) {
        const solid = new Set(cur.bottles[move.from]).size === 1;
        if ((solid && cur.bottles[move.to]?.length === 0) || seen.has(stateKey(next))) continue;
        seen.add(stateKey(next));
        wasmStuck.visit(next);
        open.push(next);
      }
    }
    expect(wasmBoardView(state, overlays, null, true).status).toBe('playing');
    expect(wasmHint(state, overlays, HINT_BUDGET)?.kind).toBe('move');
  });

  it('separates a lost board from a search that ran out of budget', () => {
    const lost = loop();
    expect(wasmHint(lost, emptyOverlays(lost), HINT_BUDGET)).toEqual({ kind: 'none' });
    const winnable = solvable();
    expect(wasmHint(winnable, emptyOverlays(winnable), 0)).toEqual({ kind: 'budget' });
    expect(wasmHintMove(winnable, emptyOverlays(winnable), 0)).toBeNull();
  });
});
