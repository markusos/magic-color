import type { GameStore } from '../../store/gameStore';
import { viewOf } from '../../store/session';

/** The store fields that describe one board and the last thing the player did to it. */
type BoardSnapshot = Pick<
  GameStore,
  | 'current'
  | 'hidden'
  | 'funnels'
  | 'ice'
  | 'moves'
  | 'boardNonce'
  | 'loading'
  | 'rejectedTube'
  | 'rejectedNonce'
>;

/** "bottle 2" or "bottles 2, 5" from 0-based tube indices. */
const bottles = (tubes: number[]): string =>
  `${tubes.length === 1 ? 'bottle' : 'bottles'} ${tubes.map((t) => t + 1).join(', ')}`;

/**
 * The sentence a screen reader speaks for one store update. It returns `null` when the update is not
 * a move, and an empty string when the last sentence no longer applies (an undo or a new board).
 *
 * The core supplies the frozen and finished flags, so this file holds no game rule. It names a
 * concealed color only after the pour revealed it.
 */
export function moveAnnouncement(prev: BoardSnapshot, next: BoardSnapshot): string | null {
  // A failed load restores the old board with its moves and its nonce. That is not a new pour.
  if (prev.loading) return '';
  if (next.boardNonce !== prev.boardNonce || next.moves.length < prev.moves.length) return '';

  if (next.rejectedNonce > prev.rejectedNonce && next.rejectedTube !== null) {
    return `Bottle ${next.rejectedTube + 1} cannot take that pour.`;
  }

  const move = next.moves.length > prev.moves.length ? next.moves[next.moves.length - 1] : undefined;
  if (!move) return null;

  const before = viewOf(prev.current, prev, null);
  const after = viewOf(next.current, next, null);
  const tubes = next.current.bottles.map((_, t) => t);
  const isFrozen = (view: typeof after, t: number) => view.frozen[t]?.includes(true) ?? false;

  const parts = [
    `Poured ${move.count} ${move.color} from bottle ${move.from + 1} into bottle ${move.to + 1}`,
  ];

  const source = next.current.bottles[move.from] ?? [];
  const top = source.length - 1;
  if (prev.hidden[move.from]?.[top] && !next.hidden[move.from]?.[top]) {
    parts.push(`revealed ${source[top]}`);
  }
  const completed = tubes.filter((t) => after.capped[t] && !before.capped[t]);
  if (completed.length > 0) parts.push(`completed ${bottles(completed)}`);
  const thawed = tubes.filter((t) => isFrozen(before, t) && !isFrozen(after, t));
  if (thawed.length > 0) parts.push(`thawed ${bottles(thawed)}`);

  return `${parts.join(', ')}.`;
}
