import type { RefObject } from 'react';
import { useGameStore } from '../../store/gameStore';
import type { GuideStepKind } from '../../store/guide';
import { useGuide } from './useGuide';
import styles from './GuideStrip.module.css';

const TEXT: Record<GuideStepKind, string> = {
  'pick-first': 'Tap the marked tube to pick up its top color.',
  'pick-next': 'Good. Tap the next marked tube.',
  'pour-empty': 'Now tap the empty tube to pour.',
  'pour-match': 'Tap the other marked tube. The colors match.',
  'pour-rings': 'You can pour into each tube with a gold ring.',
  general: 'Pour a color onto the same color, or into an empty tube.',
};

/** One sentence between the header and the guided board: what to tap now. It always has the same height. */
export function GuideStrip({ boardRef }: { boardRef?: RefObject<HTMLElement | null> }) {
  const guide = useGuide();
  const skipGuide = useGameStore((s) => s.skipGuide);
  // The general rule asks for no tap, so it names no tube.
  const tube = guide?.kind === 'general' ? null : (guide?.marks?.to ?? guide?.marks?.from);

  const skip = () => {
    skipGuide();
    boardRef?.current?.focus(); // this button goes away
  };

  return (
    <div className={styles.strip}>
      <p className={styles.text} role="status">
        {guide && TEXT[guide.kind]}
        {/* The marks are visual, so a screen reader gets the number that is in the name of the tube. */}
        {typeof tube === 'number' && <span className={styles.spoken}> Bottle {tube + 1}.</span>}
      </p>
      <button className={styles.skip} onClick={skip}>
        Skip
      </button>
    </div>
  );
}
