import { useGameStore } from '../../store/gameStore';
import modal from '../Modal.module.css';
import styles from './Overlay.module.css';

/** The end of the guided board. It shows no stars and no score, because the guide records nothing. */
export function GuideWinPanel({ titleId }: { titleId: string }) {
  const nextLevel = useGameStore((s) => s.nextLevel);
  return (
    <>
      <h2 className={styles.win} id={titleId}>
        You got it!
      </h2>
      <p className={styles.sub}>Fill each tube with one color to win. Fewer pours earn more stars.</p>
      <button className={`${modal.primary} ${styles.onlyButton}`} onClick={nextLevel}>
        Start Level 1
      </button>
    </>
  );
}
