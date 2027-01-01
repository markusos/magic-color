import { useEffect, useState } from 'react';
import { endOfDay } from '../../game/calendar';
import { todayKey } from '../../game/daily';
import { useGameStore } from '../../store/gameStore';

/** Look a moment after midnight, because a timer can fire a little early. */
const AFTER_MIDNIGHT_MS = 500;

/**
 * Today's UTC date. It changes at midnight UTC while the screen is open, and also when the app comes back
 * to the front, because a phone stops the timers of a hidden page. The streak of the store changes with it.
 */
export function useToday(): string {
  const [today, setToday] = useState(todayKey);
  const refreshDaily = useGameStore((s) => s.refreshDaily);

  useEffect(() => {
    refreshDaily();
    const look = () => setToday(todayKey());
    const timer = setTimeout(look, endOfDay(today) - Date.now() + AFTER_MIDNIGHT_MS);
    document.addEventListener('visibilitychange', look);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, [today, refreshDaily]);

  return today;
}
