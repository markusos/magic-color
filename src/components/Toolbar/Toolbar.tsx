import { useEffect } from 'react';
import { Undo2, RotateCcw, Lightbulb } from 'lucide-react';
import { useGameStore } from '../../store/gameStore';
import styles from './Toolbar.module.css';

/** Bottom bar: the Undo / Hint / Restart controls. */
export function Toolbar() {
  const undo = useGameStore((s) => s.undo);
  const restart = useGameStore((s) => s.restart);
  const requestHint = useGameStore((s) => s.requestHint);
  const moves = useGameStore((s) => s.moves);
  const status = useGameStore((s) => s.status);
  // While a live board generates, the bar sits under the spinner with no board to act on — every
  // control would target the level that's already been replaced. Disable the lot until it lands.
  const loading = useGameStore((s) => s.loading);
  // The guided board marks the next pour itself.
  const guided = useGameStore((s) => s.mode === 'guide');
  const hintLoading = useGameStore((s) => s.hintLoading);
  const hintUnavailable = useGameStore((s) => s.hintUnavailable);
  const hintTimedOut = useGameStore((s) => s.hintUnavailableReason === 'timeout');
  const dismissHintUnavailable = useGameStore((s) => s.dismissHintUnavailable);

  // Auto-fade the "no hint" popover after 2s (re-armed on each new occurrence).
  useEffect(() => {
    if (!hintUnavailable) return;
    const t = setTimeout(dismissHintUnavailable, 2000);
    return () => clearTimeout(t);
  }, [hintUnavailable, dismissHintUnavailable]);

  return (
    <div className={styles.toolbar}>
      <button onClick={undo} disabled={loading || moves.length === 0} title="Undo">
        <Undo2 size={18} strokeWidth={2} aria-hidden />
        Undo
      </button>
      <div className={styles.hintCell}>
        {hintUnavailable && (
          <div className={styles.popover} role="status" aria-live="polite">
            {hintTimedOut ? 'No hint found in time' : 'No hint available'}
          </div>
        )}
        <button
          onClick={requestHint}
          disabled={loading || status !== 'playing' || hintLoading || guided}
          title="Show a hint"
        >
          {hintLoading ? (
            <span className={`spinner-ring ${styles.spinner}`} aria-hidden />
          ) : (
            <Lightbulb size={18} strokeWidth={2} aria-hidden />
          )}
          Hint
        </button>
      </div>
      <button onClick={restart} disabled={loading} title="Restart this level">
        <RotateCcw size={18} strokeWidth={2} aria-hidden />
        Restart
      </button>
    </div>
  );
}
