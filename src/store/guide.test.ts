import { emptyOverlays } from '../game/mechanics';
import { GUIDE_LEVEL } from '../game/guideBoard';
import { toColor, type GameState } from '../game/types';
import { board } from '../test/board';
import { isWonState, reachableClosure } from '../test/core';
import { guideStep } from './guide';
import { planTap, viewOf } from './session';

const START = GUIDE_LEVEL.state;
const positions = reachableClosure(START, JSON.stringify);
const open = positions.filter((state) => !isWonState(state));

const step = (current: GameState, selected: number | null = null, poured = true) =>
  guideStep({ current, ...emptyOverlays(current), selected, poured });

/** Tap the marked tube, and then the other marked tube. */
function followMarks(state: GameState): GameState {
  const { from } = step(state).marks ?? {};
  if (from === undefined) throw new Error('expected a marked tube');
  const { to } = step(state, from).marks ?? {};
  if (to == null) throw new Error('expected a second marked tube');
  const plan = planTap(state, emptyOverlays(state), from, to);
  if (plan.kind !== 'pour') throw new Error('expected the marks to be a legal pour');
  return plan.next;
}

// An undo, a restart or another pour can only lead to one of these positions.
it('leads to a win from each board that the player can reach', () => {
  expect(open.length).toBeGreaterThan(1);
  for (const start of open) {
    let state = start;
    for (let pours = 0; !isWonState(state); pours++) {
      expect(pours).toBeLessThan(4);
      state = followMarks(state);
    }
  }
});

it('marks one tube at a time, so "the marked tube" is clear', () => {
  expect(step(START, null, false)).toEqual({ kind: 'pick-first', marks: { from: 0, to: null } });
  expect(step(START, 0, false)).toEqual({ kind: 'pour-empty', marks: { from: 0, to: 2 } });
});

it('names a target that has the color, and a later pour', () => {
  const state = board([
    ['r', 'r'],
    ['g', 'g', 'r', 'r'],
    ['g', 'g'],
  ]);
  const { kind, marks } = step(state);
  expect(kind).toBe('pick-next');
  expect(step(state, marks?.from ?? null).kind).toBe('pour-match');
});

// The source mark is gold too, so it must not show while the text calls a gold ring a legal target.
it('points at the gold rings, and not at the marks, after the player picked another tube', () => {
  expect(step(START, 1, false)).toEqual({ kind: 'pour-rings', marks: null });
});

it('speaks of gold rings only when there are some, and then shows the way back', () => {
  for (const state of open) {
    state.bottles.forEach((bottle, selected) => {
      const { kind, marks } = step(state, selected);
      const hasRing = viewOf(state, emptyOverlays(state), selected).pourTargets.includes(true);
      if (kind === 'pour-rings') expect(hasRing).toBe(true);
      if (!hasRing && bottle.length > 0) expect(marks).not.toBeNull();
    });
  }
});

it('shows no marks when the core gives no pour', () => {
  expect(
    step(
      board(
        [
          ['r', 'g'],
          ['g', 'r'],
        ],
        2,
      ),
    ),
  ).toEqual({ kind: 'general', marks: null });
  const unknown = { capacity: 4, bottles: [[toColor('no-such-color')], []] };
  expect(step(unknown)).toEqual({ kind: 'general', marks: null });
});
