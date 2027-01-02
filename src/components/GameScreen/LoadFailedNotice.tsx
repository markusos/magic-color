import { useGameStore } from '../../store/gameStore';
import { Notice } from '../Notice/Notice';

/**
 * Tells the player that a new board could not be made. The store has already put the previous board
 * back, so without this a tap on "Daily Challenge" would show an old board with no reason.
 */
export function LoadFailedNotice() {
  const loadFailed = useGameStore((s) => s.loadFailed);
  const dismissLoadFailed = useGameStore((s) => s.dismissLoadFailed);

  if (!loadFailed) return null;
  return (
    <Notice tone="problem" onDone={dismissLoadFailed}>
      Could not create the board. Try again.
    </Notice>
  );
}
