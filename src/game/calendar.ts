/**
 * The dates of the daily calendar. Pure: the caller gives today. A day is a UTC date, and its key sorts
 * like the date itself. The names are in English, because the app has English text only.
 */
import { dailyKey, isDateKey } from './daily';

/** The first daily board: the day that the daily was released. */
const RELEASE_DAY = '2026-06-24';

/** A month of a year. January is 1. */
export interface Month {
  year: number;
  month: number;
}

export interface CalendarDay {
  key: string;
  /** The day of the month. */
  day: number;
  /** For example "June 24". */
  name: string;
  today: boolean;
  /** False before the first board and after today. */
  playable: boolean;
}

export interface MonthGrid {
  /** For example "June 2026". */
  title: string;
  /** The column of the first day, from 1. A week starts on Sunday. */
  startColumn: number;
  days: CalendarDay[];
  /** The month before, or null when it has no board. */
  previous: Month | null;
  /** The month after, or null when it has no board yet. */
  next: Month | null;
}

const utcFormat = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' });
const MONTH_TITLE = utcFormat({ month: 'long', year: 'numeric' });
const DAY_NAME = utcFormat({ month: 'long', day: 'numeric' });
const SHORT_DAY = utcFormat({ month: 'short', day: 'numeric' });

const DAY_MS = 24 * 60 * 60 * 1000;
const startOf = (key: string) => new Date(`${key}T00:00:00Z`);

/** For example "Jun 24". */
export const shortDay = (key: string): string => SHORT_DAY.format(startOf(key));

/** The month of a day. */
export function monthOf(key: string): Month {
  const date = startOf(key);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
}

/** The moment when the day after `key` starts. */
export const endOfDay = (key: string): number => startOf(key).getTime() + DAY_MS;

/** When the next board comes, in the time of the player, for example "2:00 AM". */
export const nextDailyTime = (today: string): string =>
  new Date(endOfDay(today)).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

/**
 * The first day that the player can play: the release day, or an earlier day that has a result. It is
 * never after today, because the clock of the device can be wrong.
 */
export function firstDay(solved: readonly string[], today: string): string {
  return [RELEASE_DAY, today, ...solved.filter(isDateKey)].reduce((a, b) => (b < a ? b : a));
}

/** One month of the calendar. The player can play the days from `first` to `today`. */
export function monthGrid(year: number, month: number, first: string, today: string): MonthGrid {
  // The Date counts months from 0. Day 0 is the last day of the month before.
  const start = new Date(Date.UTC(year, month - 1, 1));
  const length = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const days = Array.from({ length }, (_, i): CalendarDay => {
    const date = new Date(Date.UTC(year, month - 1, i + 1));
    const key = dailyKey(date);
    return {
      key,
      day: i + 1,
      name: DAY_NAME.format(date),
      today: key === today,
      playable: key >= first && key <= today,
    };
  });
  const dayBefore = dailyKey(new Date(start.getTime() - DAY_MS));
  const dayAfter = dailyKey(new Date(Date.UTC(year, month, 1)));
  return {
    title: MONTH_TITLE.format(start),
    startColumn: start.getUTCDay() + 1,
    days,
    previous: dayBefore >= first ? monthOf(dayBefore) : null,
    next: dayAfter <= today ? monthOf(dayAfter) : null,
  };
}
