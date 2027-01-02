import { useState } from 'react';
import { ChevronLeft, ChevronRight, Flame, Star } from 'lucide-react';
import {
  type CalendarDay,
  firstDay,
  type Month,
  monthGrid,
  monthOf,
  nextDailyTime,
} from '../../game/calendar';
import type { DailyRecord } from '../../game/daily';
import { useGameStore } from '../../store/gameStore';
import { navigate } from '../../useHashRoute';
import { ScreenHeader } from '../ScreenHeader/ScreenHeader';
import { useToday } from './useToday';
import styles from './DailyCalendar.module.css';

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/** One month of daily boards: which days the player solved, and a way to play each past day. */
export function DailyCalendar() {
  const today = useToday();
  const results = useGameStore((s) => s.dailyResults);
  const streak = useGameStore((s) => s.dailyStreak);
  const playDaily = useGameStore((s) => s.playDaily);

  // Null is the month of today, so an open calendar goes along into a new month.
  const unlessCurrent = (target: Month): Month | null => {
    const current = monthOf(today);
    return target.year === current.year && target.month === current.month ? null : target;
  };
  // After a past day, show the month of that day again.
  const [chosen, setChosen] = useState<Month | null>(() => {
    const { mode, dailyLate, dailyKey } = useGameStore.getState();
    return mode === 'daily' && dailyLate && dailyKey ? unlessCurrent(monthOf(dailyKey)) : null;
  });
  const { year, month } = chosen ?? monthOf(today);
  const grid = monthGrid(year, month, firstDay(Object.keys(results), today), today);
  const show = (target: Month) => setChosen(unlessCurrent(target));

  const play = (key: string) => {
    playDaily(key);
    navigate('play');
  };

  return (
    <div className={styles.screen}>
      <ScreenHeader title="Daily Challenge" />
      <div className={styles.body}>
        {streak > 0 && (
          <p className={styles.streak}>
            <Flame size={16} strokeWidth={2.5} aria-hidden />
            {streak} day streak
          </p>
        )}

        <div className={styles.monthRow}>
          <MonthArrow label="Previous month" target={grid.previous} onShow={show} />
          <h2 className={styles.month} aria-live="polite">
            {grid.title}
          </h2>
          <MonthArrow label="Next month" target={grid.next} onShow={show} />
        </div>

        <div className={styles.week} aria-hidden>
          {WEEKDAYS.map((letter, i) => (
            <span key={i}>{letter}</span>
          ))}
        </div>
        <ul className={styles.days}>
          {grid.days.map((day, i) => (
            <li key={day.key} style={i === 0 ? { gridColumnStart: grid.startColumn } : undefined}>
              <Day day={day} result={results[day.key]} onPlay={play} />
            </li>
          ))}
        </ul>

        <p className={styles.note}>Past days do not change your streak.</p>
        <p className={styles.note}>Next board at {nextDailyTime(today)}.</p>
      </div>
    </div>
  );
}

/**
 * An arrow at the end of the range stays focusable: a `disabled` button loses the focus of a player who
 * pages with the keyboard.
 */
function MonthArrow({
  label,
  target,
  onShow,
}: {
  label: 'Previous month' | 'Next month';
  target: Month | null;
  onShow: (month: Month) => void;
}) {
  const Icon = label === 'Previous month' ? ChevronLeft : ChevronRight;
  return (
    <button
      className={styles.arrow}
      aria-label={label}
      aria-disabled={target === null}
      onClick={() => target && onShow(target)}
    >
      <Icon size={20} strokeWidth={2} aria-hidden />
    </button>
  );
}

function Day({
  day: { key, day, name, today, playable },
  result,
  onPlay,
}: {
  day: CalendarDay;
  result: DailyRecord | undefined;
  onPlay: (key: string) => void;
}) {
  const state = result ? `${result.stars} of 3 stars` : playable ? 'not solved' : null;
  return (
    <button
      className={styles.day}
      disabled={!playable}
      aria-label={[name, today && 'today', state].filter(Boolean).join(', ')}
      aria-current={today ? 'date' : undefined}
      onClick={() => onPlay(key)}
    >
      <span className={styles.number}>{day}</span>
      {result && (
        <span className={styles.stars}>
          {result.stars}
          <Star size={11} fill="currentColor" aria-hidden />
        </span>
      )}
    </button>
  );
}
