/**
 * What the guided first board tells the player. The marked pour comes from the core hint for the board
 * in play, so it stays right after an undo, a restart or a different pour.
 */
import { type HintMove, wasmHint } from '../game/coreWasm';
import type { OverlaySet } from '../game/mechanics';
import type { GameState } from '../game/types';
import { viewOf } from './session';

/** The tubes to mark. `to` stays null until the player holds the source: one tube at a time. */
export interface GuideMarks {
  from: number;
  to: number | null;
}

/**
 * The moments with their own text: pick up the source (the `first` time, or the `next`), pour it into
 * an `empty` tube or onto a `match`, use the gold `rings` of a tube that the player chose, and the
 * `general` rule.
 */
export type GuideStepKind =
  'pick-first' | 'pick-next' | 'pour-empty' | 'pour-match' | 'pour-rings' | 'general';

export interface GuideStep {
  kind: GuideStepKind;
  marks: GuideMarks | null;
}

interface GuideInput extends OverlaySet {
  current: GameState;
  selected: number | null;
  /** Whether the attempt has a pour. */
  poured: boolean;
}

/** The guided board has 8 positions, so the search is instant and can run on the main thread. */
const NODE_BUDGET = 1_000;

export function guideStep({ current, selected, poured, ...overlays }: GuideInput): GuideStep {
  const hint = wasmHint(current, overlays, NODE_BUDGET);
  if (hint?.kind !== 'move') return { kind: 'general', marks: null };
  const { from, to }: HintMove = hint.move;
  if (selected === null) return { kind: poured ? 'pick-next' : 'pick-first', marks: { from, to: null } };
  if (selected === from) {
    return { kind: current.bottles[to]?.length === 0 ? 'pour-empty' : 'pour-match', marks: { from, to } };
  }
  // The player chose another tube. The mark on the source is gold too, so only the rings may show.
  if (viewOf(current, overlays, selected).pourTargets.includes(true)) {
    return { kind: 'pour-rings', marks: null };
  }
  return { kind: 'general', marks: { from, to: null } }; // no ring: show the way back
}
