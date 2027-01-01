import { useEffect } from 'react';
import { useGameStore } from '../../store/gameStore';
import styles from './GameScreen.module.css';

/** Long enough to read one sentence twice. */
const NOTICE_MS = 5000;

/**
 * Tells the player that a new board could not be made. The store has already put the previous board
 * back, so without this a tap on "Daily Challenge" would show an old board with no reason.
 */
export function LoadFailedNotice() {
  const loadFailed = useGameStore((s) => s.loadFailed);
  const dismissLoadFailed = useGameStore((s) => s.dismissLoadFailed);

  useEffect(() => {
    if (!loadFailed) return;
    const timer = setTimeout(dismissLoadFailed, NOTICE_MS);
    return () => clearTimeout(timer);
  }, [loadFailed, dismissLoadFailed]);

  if (!loadFailed) return null;
  return (
    <div className={`${styles.autoSolve} ${styles.autoSolveNotice}`} role="status">
      <span>Could not create the board. Try again.</span>
    </div>
  );
}
