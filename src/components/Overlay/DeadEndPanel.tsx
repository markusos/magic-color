/**
 * The dead-end panel's contents — the terminal alert for both ways an attempt can end without a win:
 * a hard wall (`deadlocked`, no legal move at all) and a `stuck` loop (moves remain, but every
 * reachable board has already been seen this attempt).
 *
 * "Go Back" returns to an earlier board that can still be won. That shows the position before the
 * mistake, so three limits keep it fair:
 *
 *   - it has a price, like a hint, which also shows what the solver knows: 1 star at most;
 *   - Restart stays the first button, has the focus, is free and shows nothing;
 *   - only a dead end offers it. The app never says earlier that a board is lost, and never says how
 *     many pours it took back.
 *
 * A step-by-step Undo stays out on purpose: it would show exactly where the player went wrong, for free.
 */
import { useEffect, useId } from 'react';
import { History, RotateCcw } from 'lucide-react';
import { useGameStore } from '../../store/gameStore';
import modal from '../Modal.module.css';
import styles from './Overlay.module.css';

/**
 * The attempt arrives as props. `Overlay` stops passing new ones when the panel closes, so the panel
 * does not change its text or size while it fades out.
 */
export function DeadEndPanel({
  stuck,
  canGoBack,
  starsCapped,
  searching,
  timedOut,
  titleId,
}: {
  stuck: boolean;
  /** False when Restart gives the same board for free. */
  canGoBack: boolean;
  /** The attempt already earns 1 star at most, so going back has no more price. */
  starsCapped: boolean;
  searching: boolean;
  timedOut: boolean;
  titleId: string;
}) {
  const restart = useGameStore((s) => s.restart);
  const goBack = useGameStore((s) => s.goBack);
  const cancelGoBack = useGameStore((s) => s.cancelGoBack);
  const priceId = useId();

  // A search must not change the board after the player left the screen.
  useEffect(() => cancelGoBack, [cancelGoBack]);

  return (
    <>
      <h2 className={styles.fail} id={titleId}>
        {stuck ? 'No way forward' : 'No moves left'}
      </h2>
      <p className={styles.sub}>{stuck ? 'Every move just loops back.' : 'This board is stuck.'}</p>
      <div className={`${styles.actions} ${styles.deadEnd}`}>
        <button className={modal.primary} onClick={restart}>
          <RotateCcw size={18} strokeWidth={2} aria-hidden />
          Restart Level
        </button>
        {canGoBack && (
          <>
            {/* `aria-disabled` and not `disabled`, which would drop the focus of the player who
                pressed it. The store ignores a second press. */}
            <button
              className={styles.secondary}
              onClick={goBack}
              aria-disabled={searching}
              aria-describedby={priceId}
            >
              {searching ? (
                <span className={`spinner-ring ${styles.spinner}`} aria-hidden />
              ) : (
                <History size={18} strokeWidth={2} aria-hidden />
              )}
              Go Back
            </button>
            <p className={styles.note} id={priceId}>
              Return to a board that you can still win.
              {!starsCapped && ' This attempt then earns 1 star at most.'}
            </p>
            <p className={styles.searchStatus} role="status">
              {searching ? 'Looking for a way back…' : timedOut ? 'No way back was found in time.' : ''}
            </p>
          </>
        )}
      </div>
    </>
  );
}
