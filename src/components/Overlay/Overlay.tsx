import { useId, type RefObject } from 'react';
import { useGameStore } from '../../store/gameStore';
import { starsFor } from '../../game/stars';
import { Modal } from '../Modal';
import { WinPanel } from './WinPanel';
import { DeadEndPanel } from './DeadEndPanel';

/**
 * The end-of-attempt modal: when it is up, and the attempt's final score. The two outcomes render
 * their own contents ({@link WinPanel} / {@link DeadEndPanel}); they have almost nothing in common
 * beyond sitting in this frame.
 */
export function Overlay({ boardRef }: { boardRef?: RefObject<HTMLElement | null> }) {
  const status = useGameStore((s) => s.status);
  const moves = useGameStore((s) => s.moves);
  const undos = useGameStore((s) => s.undos);
  const optimal = useGameStore((s) => s.optimal);
  const twoStarMax = useGameStore((s) => s.twoStarMax);
  const hintUsed = useGameStore((s) => s.hintUsed);
  const titleId = useId();
  // The score (and thus the rating) counts undos used; a hinted solve is capped to 1 star — both
  // mirror the live Stats preview and the recorded result.
  const score = moves.length + undos;
  const stars = hintUsed ? 1 : starsFor(score, optimal, twoStarMax);

  // No `onDismiss`: the attempt is over and the panel exists to make the player choose what happens
  // next (Next Level / Restart / Share), so there is nothing sensible for Escape to do.
  return (
    <Modal open={status !== 'playing'} titleId={titleId} fallbackFocusRef={boardRef}>
      {status === 'won' ? (
        <WinPanel stars={stars} score={score} titleId={titleId} />
      ) : (
        <DeadEndPanel stuck={status === 'stuck'} titleId={titleId} />
      )}
    </Modal>
  );
}
