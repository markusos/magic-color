import { useId, type ComponentProps, type ComponentType, type RefObject } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { type GameMode, useGameStore } from '../../store/gameStore';
import { rateAttempt } from '../../game/stars';
import { Modal } from '../Modal';
import { campaignEnd } from './campaignEnd';
import { GuideWinPanel } from './GuideWinPanel';
import { WinPanel } from './WinPanel';
import { DeadEndPanel } from './DeadEndPanel';

const WIN_PANELS: Record<GameMode, ComponentType<ComponentProps<typeof WinPanel>>> = {
  campaign: WinPanel,
  endless: WinPanel,
  daily: WinPanel,
  guide: GuideWinPanel,
};

/**
 * The end-of-attempt modal: when it is up, and the attempt's final score. The two outcomes render
 * their own contents ({@link WinPanel} / {@link DeadEndPanel}); they have almost nothing in common
 * beyond sitting in this frame.
 */
export function Overlay({ boardRef }: { boardRef?: RefObject<HTMLElement | null> }) {
  const status = useGameStore((s) => s.status);
  const WinContents = WIN_PANELS[useGameStore((s) => s.mode)];
  const moves = useGameStore((s) => s.moves.length);
  const undos = useGameStore((s) => s.undos);
  const optimal = useGameStore((s) => s.optimal);
  const twoStarMax = useGameStore((s) => s.twoStarMax);
  const hintUsed = useGameStore((s) => s.hintUsed);
  const rescuing = useGameStore((s) => s.rescuing);
  const rescueTimedOut = useGameStore((s) => s.rescueResult === 'timeout');
  // A prop keeps its value during the exit animation. The store then already holds the next board.
  const ending = useGameStore(useShallow(campaignEnd));
  const titleId = useId();
  const { score, stars } = rateAttempt({ moves, undos, hintUsed, optimal, twoStarMax });

  // No `onDismiss`: the attempt is over and the panel exists to make the player choose what happens
  // next (Next Level / Restart / Go Back / Share), so there is nothing sensible for Escape to do.
  return (
    <Modal open={status !== 'playing'} titleId={titleId} fallbackFocusRef={boardRef}>
      {status === 'won' ? (
        <WinContents stars={stars} score={score} ending={ending} titleId={titleId} />
      ) : (
        <DeadEndPanel
          stuck={status === 'stuck'}
          canGoBack={moves >= 2}
          starsCapped={hintUsed}
          searching={rescuing}
          timedOut={rescueTimedOut}
          titleId={titleId}
        />
      )}
    </Modal>
  );
}
