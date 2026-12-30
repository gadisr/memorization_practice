/**
 * Local daytime, Sunday recap hour and the 48–72 hour reminder window.
 * Hour checks use the learner IANA zone so daylight-saving changes stay honest.
 */

import { resolveTimeZone } from '../utils/local-date.js';

export const DAYTIME_START_HOUR = 8;
export const DAYTIME_END_HOUR = 20;
export const RECAP_HOUR = 18;
export const REMINDER_MIN_HOURS = 48;
export const REMINDER_MAX_HOURS = 72;

function localParts(instant: string, timeZone: string): { weekday: string; hour: number } {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: resolveTimeZone(timeZone),
    weekday: 'short',
    hour: 'numeric',
    hourCycle: 'h23'
  });
  const parts = formatter.formatToParts(new Date(instant));
  const weekday = parts.find(part => part.type === 'weekday')?.value ?? '';
  const hour = Number(parts.find(part => part.type === 'hour')?.value ?? '0');
  return { weekday, hour };
}

export function isLocalDaytime(instant: string, timeZone: string): boolean {
  const { hour } = localParts(instant, timeZone);
  return hour >= DAYTIME_START_HOUR && hour < DAYTIME_END_HOUR;
}

export function isSundayRecapHour(instant: string, timeZone: string): boolean {
  const { weekday, hour } = localParts(instant, timeZone);
  return weekday === 'Sun' && hour === RECAP_HOUR;
}

export function reminderWindowOpen(hoursSincePractice: number): boolean {
  return hoursSincePractice >= REMINDER_MIN_HOURS && hoursSincePractice <= REMINDER_MAX_HOURS;
}
