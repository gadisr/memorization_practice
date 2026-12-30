/**
 * Monday–Sunday learning days, configurable weekly targets and historical snapshots.
 * Date arithmetic uses calendar days so daylight-saving changes never stretch a week.
 */

import { addCalendarDays, dateDayNumber, localDateString } from '../utils/local-date.js';
import type { PracticeActivity } from '../types.js';
import type { KeyValueStore } from './learning-path.js';
import {
  readHabits,
  writeHabits,
  type HabitsState,
  type WeeklySnapshotMap
} from '../storage/weekly-practice-local.js';

export const DEFAULT_WEEKLY_TARGET = 4;
export const MIN_WEEKLY_TARGET = 1;
export const MAX_WEEKLY_TARGET = 7;
export const FIRST_LEARNING_DAY_COPY = 'First learning day';
export const GUEST_WEEKLY_DISCLOSURE = 'Saved on this device. Sign in to back up and sync your progress.';

export type WeeklyCardVisibility = 'hidden' | 'first-day' | 'calendar';

/** Home and History share this owner-and-evidence visibility. Registered learners keep the full calendar. */
export function weeklyCardVisibility(input: {
  registered: boolean;
  distinctLearningDates: number;
}): WeeklyCardVisibility {
  if (input.registered) return 'calendar';
  const count = Number.isFinite(input.distinctLearningDates)
    ? Math.max(0, Math.floor(input.distinctLearningDates))
    : 0;
  if (count >= 2) return 'calendar';
  if (count === 1) return 'first-day';
  return 'hidden';
}

const PHYSICAL_KINDS = new Set(['execution-edges', 'execution-corners', 'parity-practice']);

export interface LearningEvidence {
  activities: PracticeActivity[];
  attempts: Array<{ id?: string; mode: string; deleted?: boolean; localDate: string }>;
  skillEvidence: Array<{ kind: string; confirmed: boolean; localDate: string }>;
  sessions?: Array<{ id?: string; date: string; activityId?: string; isCorrection?: boolean }>;
  timeZone?: string;
}

export interface WeekSummary {
  weekStart: string;
  dates: string[];
  markers: Array<{ date: string; learned: boolean }>;
  daysThisWeek: number;
  totalDays: number;
  target: number;
  firstWeekPartial: boolean;
  firstWeekFailed: boolean;
  metTarget: boolean;
}

export interface WeekSummaryInput {
  today: string;
  learningDates: string[];
  target: number;
  firstLearningDate?: string | null;
  snapshots?: WeeklySnapshotMap;
  pendingTarget?: number | null;
  pendingFromWeek?: string | null;
}

export function clampTarget(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_WEEKLY_TARGET;
  return Math.min(MAX_WEEKLY_TARGET, Math.max(MIN_WEEKLY_TARGET, Math.round(value)));
}

export function mondayOf(localDate: string): string {
  const weekday = new Date(dateDayNumber(localDate) * 24 * 60 * 60 * 1000).getUTCDay();
  return addCalendarDays(localDate, -((weekday + 6) % 7));
}

export function weekDates(monday: string): string[] {
  return Array.from({ length: 7 }, (_, index) => addCalendarDays(monday, index));
}

export function learningDatesFromEvidence(evidence: LearningEvidence): string[] {
  const dates = new Set<string>();
  const lessons = new Map<number, string>();
  const physical = new Map<string, string>();

  for (const activity of evidence.activities) {
    if (activity.kind === 'drill' && activity.outcome !== 'discarded') dates.add(activity.localDate);
    if (activity.kind === 'lesson') {
      const previous = lessons.get(activity.lesson);
      if (!previous || activity.localDate < previous) lessons.set(activity.lesson, activity.localDate);
    }
  }
  for (const date of lessons.values()) dates.add(date);

  for (const attempt of evidence.attempts) {
    if (!attempt.deleted && attempt.mode === 'independent') dates.add(attempt.localDate);
  }

  for (const row of evidence.skillEvidence) {
    if (!row.confirmed || !PHYSICAL_KINDS.has(row.kind)) continue;
    const previous = physical.get(row.kind);
    if (!previous || row.localDate < previous) physical.set(row.kind, row.localDate);
  }
  for (const date of physical.values()) dates.add(date);

  const recordedIds = new Set(evidence.activities.map(activity => activity.id));
  for (const session of evidence.sessions ?? []) {
    if (session.isCorrection) continue;
    if (session.activityId && recordedIds.has(session.activityId)) continue;
    if (session.id && recordedIds.has(session.id)) continue;
    dates.add(localDateString(session.date, evidence.timeZone));
  }

  return [...dates].sort();
}

function targetForWeek(
  weekStart: string,
  todayMonday: string,
  fallback: number,
  snapshots: WeeklySnapshotMap = {},
  pendingTarget?: number | null,
  pendingFromWeek?: string | null
): number {
  if (snapshots[weekStart]) return snapshots[weekStart];
  if (pendingTarget && pendingFromWeek && weekStart >= pendingFromWeek) return pendingTarget;
  if (weekStart > todayMonday && pendingTarget) return pendingTarget;
  return fallback;
}

export function summarizeWeek(input: WeekSummaryInput): WeekSummary {
  const weekStart = mondayOf(input.today);
  const dates = weekDates(weekStart);
  const learned = new Set(input.learningDates);
  const markers = dates.map(date => ({ date, learned: learned.has(date) }));
  const daysThisWeek = markers.filter(marker => marker.learned).length;
  const first = input.firstLearningDate ?? input.learningDates[0] ?? null;
  const firstWeekStart = first ? mondayOf(first) : null;
  const firstWeekPartial = Boolean(first && firstWeekStart === weekStart && first !== weekStart);
  const target = targetForWeek(
    weekStart,
    weekStart,
    clampTarget(input.target),
    input.snapshots,
    input.pendingTarget,
    input.pendingFromWeek
  );
  const metTarget = daysThisWeek >= target;
  return {
    weekStart,
    dates,
    markers,
    daysThisWeek,
    totalDays: new Set(input.learningDates).size,
    target,
    firstWeekPartial,
    firstWeekFailed: false,
    metTarget
  };
}

export function weekLabel(week: WeekSummary): string {
  const days = week.daysThisWeek === 1 ? '1 learning day this week' : `${week.daysThisWeek} learning days this week`;
  if (week.firstWeekPartial && !week.metTarget) return days;
  return `${days} · goal ${week.target}`;
}

export function consecutiveWeeks(input: {
  today: string;
  learningDates: string[];
  snapshots?: WeeklySnapshotMap;
  defaultTarget: number;
  firstLearningDate?: string | null;
  pendingTarget?: number | null;
  pendingFromWeek?: string | null;
}): number {
  const learned = new Set(input.learningDates);
  const todayMonday = mondayOf(input.today);
  const first = input.firstLearningDate ?? [...learned].sort()[0];
  if (!first) return 0;
  let cursor = todayMonday;
  let count = 0;
  const firstMonday = mondayOf(first);

  const daysIn = (monday: string): number => weekDates(monday).filter(date => learned.has(date)).length;
  const targetOf = (monday: string): number => targetForWeek(
    monday,
    todayMonday,
    input.defaultTarget,
    input.snapshots,
    input.pendingTarget,
    input.pendingFromWeek
  );

  if (daysIn(todayMonday) >= targetOf(todayMonday)) count += 1;
  cursor = addCalendarDays(todayMonday, -7);

  while (cursor >= firstMonday) {
    const met = daysIn(cursor) >= targetOf(cursor);
    if (met) count += 1;
    else break;
    cursor = addCalendarDays(cursor, -7);
  }
  return count;
}

export function applyWeeklyTarget(
  owner: string | null,
  target: number,
  today: string,
  store?: KeyValueStore
): HabitsState {
  const state = readHabits(owner, store);
  const weekStart = mondayOf(today);
  const nextTarget = clampTarget(target);
  const snapshots = { ...state.snapshots };
  if (!snapshots[weekStart]) snapshots[weekStart] = state.currentTarget || DEFAULT_WEEKLY_TARGET;
  const pendingFromWeek = addCalendarDays(weekStart, 7);
  const next: HabitsState = {
    ...state,
    snapshots,
    currentTarget: snapshots[weekStart],
    pendingTarget: nextTarget === snapshots[weekStart] ? null : nextTarget,
    pendingFromWeek: nextTarget === snapshots[weekStart] ? null : pendingFromWeek
  };
  writeHabits(owner, next, store);
  return next;
}

export function ensureWeekSnapshot(
  owner: string | null,
  today: string,
  store?: KeyValueStore
): HabitsState {
  const state = readHabits(owner, store);
  const weekStart = mondayOf(today);
  let currentTarget = state.currentTarget || DEFAULT_WEEKLY_TARGET;
  let pendingTarget = state.pendingTarget;
  let pendingFromWeek = state.pendingFromWeek;
  const snapshots = { ...state.snapshots };

  if (pendingTarget && pendingFromWeek && weekStart >= pendingFromWeek) {
    currentTarget = pendingTarget;
    pendingTarget = null;
    pendingFromWeek = null;
  }
  if (!snapshots[weekStart]) snapshots[weekStart] = currentTarget;
  currentTarget = snapshots[weekStart];

  const next = { ...state, currentTarget, pendingTarget, pendingFromWeek, snapshots };
  writeHabits(owner, next, store);
  return next;
}
