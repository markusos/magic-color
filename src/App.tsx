import { MotionConfig } from 'framer-motion';
import { Home } from './components/Home/Home';
import { GameScreen } from './components/GameScreen/GameScreen';
import { DailyCalendar } from './components/DailyCalendar/DailyCalendar';
import { Settings } from './components/Settings/Settings';
import { LevelSelect } from './components/LevelSelect/LevelSelect';
import { StatsScreen } from './components/StatsScreen/StatsScreen';
import { useScreen } from './useHashRoute';
import styles from './App.module.css';

export default function App() {
  const screen = useScreen();

  // Framer Motion ignores the system's reduced-motion setting by default. "user" makes each `motion`
  // element drop its transforms and keep its fades. It does not cover `animate()` on a motion value:
  // such a call must check `useReducedMotion` itself (see Bottle).
  return (
    <MotionConfig reducedMotion="user">
      <div className={styles.app}>
        {screen === 'play' && <GameScreen />}
        {screen === 'daily' && <DailyCalendar />}
        {screen === 'settings' && <Settings />}
        {screen === 'settings/restore' && <Settings restoreOpen />}
        {/* One element for both addresses, so the filter button keeps the focus and the list keeps its page. */}
        {(screen === 'levels' || screen === 'levels/below-3') && (
          <LevelSelect below3={screen === 'levels/below-3'} />
        )}
        {screen === 'stats' && <StatsScreen />}
        {screen === 'home' && <Home />}
      </div>
    </MotionConfig>
  );
}
