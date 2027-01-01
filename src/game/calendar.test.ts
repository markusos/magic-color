import { afterEach, describe, expect, it } from 'vitest';
import { firstDay, monthGrid, monthOf, nextDailyTime, shortDay } from './calendar';

const FIRST = '2026-06-24';
const grid = (month: string, today: string, first = FIRST) => {
  const [year = 0, number = 0] = month.split('-').map(Number);
  return monthGrid(year, number, first, today);
};
/** The days of a grid that the player can play, as `first–last`. */
const open = (days: ReturnType<typeof grid>['days']) => {
  const playable = days.filter((d) => d.playable);
  return `${playable[0]?.day}–${playable[playable.length - 1]?.day} (${playable.length})`;
};

describe('monthGrid', () => {
  it('shows a leap February in full', () => {
    const { title, startColumn, days } = grid('2028-02', '2028-04-10');
    expect(title).toBe('February 2028');
    expect(startColumn).toBe(3); // a Tuesday
    expect(days).toHaveLength(29);
    expect(days[28]).toEqual({
      key: '2028-02-29',
      day: 29,
      name: 'February 29',
      today: false,
      playable: true,
    });
  });

  it('opens the first month on the release day', () => {
    const { startColumn, days, previous, next } = grid('2026-06', '2026-07-02');
    expect(startColumn).toBe(2); // June 1 was a Monday
    expect(open(days)).toBe('24–30 (7)');
    expect(previous).toBeNull();
    expect(next).toEqual({ year: 2026, month: 7 });
  });

  it('closes the days after today', () => {
    const { days, previous, next } = grid('2026-07', '2026-07-15');
    expect(open(days)).toBe('1–15 (15)');
    expect(days.filter((d) => d.today).map((d) => d.key)).toEqual(['2026-07-15']);
    expect(previous).toEqual({ year: 2026, month: 6 });
    expect(next).toBeNull();
  });

  it('crosses a year in both directions', () => {
    expect(grid('2026-12', '2027-01-01').next).toEqual({ year: 2027, month: 1 });
    expect(grid('2027-01', '2027-01-01')).toMatchObject({
      title: 'January 2027',
      previous: { year: 2026, month: 12 },
      next: null,
    });
  });

  it('starts a month on Sunday in the first column', () => {
    expect(grid('2026-11', '2026-12-01').startColumn).toBe(1);
  });
});

describe('firstDay', () => {
  it('is the release day of the daily', () => {
    expect(firstDay([], '2026-08-01')).toBe(FIRST);
    expect(firstDay(['2026-07-04'], '2026-08-01')).toBe(FIRST);
  });

  it('moves back for an earlier result, and ignores a key that is no date', () => {
    expect(firstDay(['2026-07-04', '2026-05-30', '2026-02-30', '', 'x'], '2026-08-01')).toBe('2026-05-30');
  });

  it('is never after today, for a device with a wrong clock', () => {
    expect(firstDay([], '2026-01-05')).toBe('2026-01-05');
  });
});

describe('time zones', () => {
  const zone = process.env.TZ;
  afterEach(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });

  it.each([
    ['America/Los_Angeles', '4:00 PM'],
    ['Pacific/Kiritimati', '2:00 PM'],
    ['Europe/Helsinki', '2:00 AM'],
  ])('%s has the same days, and its own time for the next board', (tz, time) => {
    process.env.TZ = 'UTC';
    const inUtc = grid('2027-01', '2027-01-15');
    process.env.TZ = tz;
    expect(new Date('2027-01-15T00:00:00Z').getTimezoneOffset()).not.toBe(0); // the zone is in use
    expect(grid('2027-01', '2027-01-15')).toEqual(inUtc);
    expect(inUtc.days[0]).toMatchObject({ key: '2027-01-01', name: 'January 1' });
    expect(shortDay('2027-01-01')).toBe('Jan 1');
    expect(monthOf('2027-01-01')).toEqual({ year: 2027, month: 1 });
    expect(nextDailyTime('2027-01-15').replace(/\s/g, ' ')).toBe(time);
  });
});
