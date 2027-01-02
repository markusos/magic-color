import { useRef } from 'react';
import { ChevronLeft } from 'lucide-react';
import { GameBoard } from '../GameBoard/GameBoard';
import { Loader } from '../Loader/Loader';
import { Stats } from '../Stats/Stats';
import { InfoButton } from '../InfoButton/InfoButton';
import { Toolbar } from '../Toolbar/Toolbar';
import { Overlay } from '../Overlay/Overlay';
import { MechanicCard } from '../MechanicCard/MechanicCard';
import { shortDay } from '../../game/calendar';
import { type GameMode, type GameStore, useGameStore } from '../../store/gameStore';
import type { Difficulty } from '../../game/types';
import { navigate } from '../../useHashRoute';
import { GuideStrip } from '../GuideStrip/GuideStrip';
import { LoadFailedNotice } from './LoadFailedNotice';
import { MoveAnnouncer } from './MoveAnnouncer';
import { RescueNotice } from './RescueNotice';
import appStyles from '../../App.module.css';
import corner from '../CornerButton.module.css';
import styles from './GameScreen.module.css';

const PHASE_LABEL: Record<Difficulty, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };

/** The header per mode: the title, and the chip below it. */
const HEADER: Record<GameMode, (s: GameStore) => { title: string; chip: string | null }> = {
  campaign: (s) => ({ title: `Level ${s.level}`, chip: PHASE_LABEL[s.phase] }),
  daily: ({ dailyKey, dailyLate, phase }) =>
    dailyKey && dailyLate
      ? { title: `Daily · ${shortDay(dailyKey)}`, chip: PHASE_LABEL[phase] }
      : { title: 'Daily', chip: dailyKey ?? PHASE_LABEL[phase] },
  endless: (s) => ({
    title: 'Random',
    chip: s.endlessStreak > 0 ? `Streak ${s.endlessStreak}` : PHASE_LABEL[s.phase],
  }),
  guide: () => ({ title: 'How to play', chip: null }),
};

/** The playing screen: header with level/phase, the board, the toolbar, and end overlays. */
export function GameScreen() {
  const title = useGameStore((s) => HEADER[s.mode](s).title);
  const chip = useGameStore((s) => HEADER[s.mode](s).chip);
  const phase = useGameStore((s) => s.phase);
  const loading = useGameStore((s) => s.loading);
  const guided = useGameStore((s) => s.mode === 'guide');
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
          <span className={styles.level}>{title}</span>
          {chip !== null && (
            <span className={styles.phase} data-phase={phase}>
              {chip}
            </span>
          )}
        </div>
        <InfoButton />
        {/* The guided board earns no stars. */}
        {!guided && <Stats />}
      </header>
      {guided && <GuideStrip boardRef={boardRef} />}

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
      <RescueNotice />

      <footer className={appStyles.footer}>
        <Toolbar />
      </footer>

      {/* The card comes last, so it covers a win panel that is still fading out. */}
      <Overlay boardRef={boardRef} />
      <MechanicCard boardRef={boardRef} />
    </>
  );
}
