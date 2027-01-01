import { useRef } from 'react';
import { ChevronLeft } from 'lucide-react';
import { GameBoard } from '../GameBoard/GameBoard';
import { Loader } from '../Loader/Loader';
import { Stats } from '../Stats/Stats';
import { InfoButton } from '../InfoButton/InfoButton';
import { Toolbar } from '../Toolbar/Toolbar';
import { Overlay } from '../Overlay/Overlay';
import { ChapterIntro } from '../ChapterIntro/ChapterIntro';
import { useGameStore } from '../../store/gameStore';
import type { Difficulty } from '../../game/types';
import { navigate } from '../../useHashRoute';
import { LoadFailedNotice } from './LoadFailedNotice';
import { MoveAnnouncer } from './MoveAnnouncer';
import appStyles from '../../App.module.css';
import corner from '../CornerButton.module.css';
import styles from './GameScreen.module.css';

const PHASE_LABEL: Record<Difficulty, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };

/** The playing screen: header with level/phase, the board, the toolbar, and end overlays. */
export function GameScreen() {
  const level = useGameStore((s) => s.level);
  const phase = useGameStore((s) => s.phase);
  const loading = useGameStore((s) => s.loading);
  const mode = useGameStore((s) => s.mode);
  const endlessStreak = useGameStore((s) => s.endlessStreak);
  const dailyKey = useGameStore((s) => s.dailyKey);
  // Debug auto-solve (E4): a floating "solving…" chip while the run steps through the board, and a
  // transient notice if it stops without winning (timed out / no move).
  const autoSolving = useGameStore((s) => s.autoSolving);
  const autoSolveNotice = useGameStore((s) => s.autoSolveNotice);
  const cancelAutoSolve = useGameStore((s) => s.cancelAutoSolve);

  // This element stays mounted while the tubes inside it remount on each new board. Focus goes here
  // when a dialog closes over a board that replaced the focused tube, and the next Tab goes to a tube.
  const boardRef = useRef<HTMLDivElement>(null);

  return (
    <>
      <header className={appStyles.header}>
        <button
          className={`${corner.button} ${corner.left}`}
          onClick={() => navigate('home')}
          aria-label="Home"
        >
          <ChevronLeft size={26} strokeWidth={2} aria-hidden />
        </button>
        <div className={styles.levelInfo}>
          {mode === 'daily' ? (
            <>
              <span className={styles.level}>Daily</span>
              <span className={styles.phase} data-phase={phase}>
                {dailyKey ?? PHASE_LABEL[phase]}
              </span>
            </>
          ) : mode === 'endless' ? (
            <>
              <span className={styles.level}>Random</span>
              <span className={styles.phase} data-phase={phase}>
                {endlessStreak > 0 ? `Streak ${endlessStreak}` : PHASE_LABEL[phase]}
              </span>
            </>
          ) : (
            <>
              <span className={styles.level}>Level {level}</span>
              <span className={styles.phase} data-phase={phase}>
                {PHASE_LABEL[phase]}
              </span>
            </>
          )}
        </div>
        <InfoButton />
        <Stats />
      </header>

      <div className={styles.boardRegion} ref={boardRef} role="group" aria-label="Board" tabIndex={-1}>
        {loading ? <Loader /> : <GameBoard />}
      </div>
      <MoveAnnouncer />

      {autoSolving && (
        <div className={styles.autoSolve} role="status">
          <span className={`spinner-ring ${styles.autoSolveSpinner}`} aria-hidden />
          <span>Solving…</span>
          <button className={styles.autoSolveStop} onClick={cancelAutoSolve}>
            Stop
          </button>
        </div>
      )}

      {!autoSolving && autoSolveNotice && (
        <div className={`${styles.autoSolve} ${styles.autoSolveNotice}`} role="status">
          <span>{autoSolveNotice}</span>
        </div>
      )}

      <LoadFailedNotice />

      <footer className={appStyles.footer}>
        <Toolbar />
      </footer>

      {/* The card comes last, so it covers a win panel that is still fading out. */}
      <Overlay boardRef={boardRef} />
      <ChapterIntro boardRef={boardRef} />
    </>
  );
}
