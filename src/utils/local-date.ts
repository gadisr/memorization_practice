/**
 * Calendar dates in a learner's IANA zone. Dates are day numbers, so daylight-saving changes
 * never make a date longer or shorter. Mirrors backend/src/services/local_dates.py.
 */

const MS_PER_UTC_DAY = 24 * 60 * 60 * 1000;

/** A zone the runtime accepts: the given one, else this device's when none is given, else UTC. */
export function resolveTimeZone(timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone }).resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export interface ObservedTimeZone {
  timeZone: string;
  /** True when the device reported no usable zone and UTC is used instead */
  isFallback: boolean;
}

/** The zone this device is in right now. */
export function observeTimeZone(): ObservedTimeZone {
  try {
    const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
    if (timeZone && timeZone !== 'Etc/Unknown') return { timeZone, isFallback: false };
  } catch {
    // Fall through to UTC
  }
  return { timeZone: 'UTC', isFallback: true };
}

/** Returns a function giving the day number of an instant's calendar date, or NaN for an invalid instant. */
export function localDayNumbers(timeZone?: string): (instant: string | Date) => number {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: resolveTimeZone(timeZone),
    calendar: 'gregory',
    numberingSystem: 'latn',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric'
  });
  return instant => {
    const date = new Date(instant);
    if (Number.isNaN(date.getTime())) return NaN;
    const parts = formatter.formatToParts(date);
    const part = (type: string): number => Number(parts.find(p => p.type === type)?.value);
    return Date.UTC(part('year'), part('month') - 1, part('day')) / MS_PER_UTC_DAY;
  };
}

/** Day number of a YYYY-MM-DD date. */
export function dateDayNumber(localDate: string): number {
  return Date.parse(`${localDate}T00:00:00Z`) / MS_PER_UTC_DAY;
}

/** YYYY-MM-DD date of an instant in a zone. */
export function localDateString(instant: string | Date, timeZone?: string): string {
  return new Date(localDayNumbers(timeZone)(instant) * MS_PER_UTC_DAY).toISOString().slice(0, 10);
}

/** Whole calendar dates from one instant to another. Negative when `to` is on an earlier date. */
export function calendarDaysBetween(from: string | Date, to: string | Date, timeZone?: string): number {
  const dayNumber = localDayNumbers(timeZone);
  return dayNumber(to) - dayNumber(from);
}

/** YYYY-MM-DD date a whole number of calendar days after a local date. */
export function addCalendarDays(localDate: string, days: number): string {
  return new Date((dateDayNumber(localDate) + days) * MS_PER_UTC_DAY).toISOString().slice(0, 10);
}
