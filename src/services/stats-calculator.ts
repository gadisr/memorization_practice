/**
 * Stats calculation service for user statistics
 */

import { SessionData, NotationSessionData, DrillType, PracticeActivity } from '../types.js';
import { dateDayNumber, localDayNumbers } from '../utils/local-date.js';
import { hasComparableSpeed } from './session-mode.js';

export interface UserStats {
  totalSessions: number;
  totalPairs: number;
  avgAccuracy: number;
  avgSpeed: number;
  bestAccuracy: number;
  bestSpeed: number;
  bestQuality: number;
  currentStreak: number;
  bestStreak: number;
  lastSessionDate: string | null;
  daysSinceLastSession: number;
  drillStats: Map<DrillType, DrillStats>;
}

export interface DrillStats {
  drillType: DrillType;
  sessionCount: number;
  bestAccuracy: number;
  bestSpeed: number;
  avgAccuracy: number;
  avgSpeed: number;
}

export interface StreakData {
  currentStreak: number;
  bestStreak: number;
  lastSessionDate: string | null;
  daysSinceLastSession: number;
}

export interface StreakOptions {
  now?: Date;
  /** IANA zone. Defaults to the zone of this device. */
  timeZone?: string;
  /** Practice whose date was recorded where it happened */
  recorded?: Pick<PracticeActivity, 'localDate' | 'occurredAt'>[];
}

export interface UserStatsOptions extends Omit<StreakOptions, 'recorded'> {
  activities?: PracticeActivity[];
}

export interface DrillGroupStats {
  sessionCount: number;
  avgTime: number;
  avgAccuracy: number;
  bestTime: number;
}

function average(values: number[]): number {
  return values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function fastest(times: number[]): number {
  return times.length > 0 ? Math.min(...times) : 0;
}

/**
 * Summarize one stats group from already-normalized time and accuracy values.
 * Times are 0 when no item has a comparable speed.
 */
export function calculateDrillGroupStats(
  items: { averageTime: number; accuracy: number; hasComparableSpeed?: boolean }[]
): DrillGroupStats {
  if (items.length === 0) {
    return { sessionCount: 0, avgTime: 0, avgAccuracy: 0, bestTime: 0 };
  }

  const times = items.filter(item => item.hasComparableSpeed !== false).map(item => item.averageTime);
  return {
    sessionCount: items.length,
    avgTime: average(times),
    avgAccuracy: average(items.map(item => item.accuracy)),
    bestTime: fastest(times)
  };
}

/**
 * Calculate user statistics from sessions
 */
export function calculateUserStats(
  sessions: SessionData[],
  notationSessions: NotationSessionData[] = [],
  { activities = [], ...streakOptions }: UserStatsOptions = {}
): UserStats {
  const allSessions = sessions.length + notationSessions.length;
  const totalPairs = sessions.reduce((sum, s) => sum + s.pairCount, 0);
  
  // Calculate averages
  const sessionAccuracy = sessions.length > 0
    ? sessions.reduce((sum, s) => sum + s.recallAccuracy, 0) / sessions.length
    : 0;
  const notationAccuracy = notationSessions.length > 0
    ? notationSessions.reduce((sum, s) => sum + s.accuracy, 0) / notationSessions.length
    : 0;
  const avgAccuracy = allSessions > 0
    ? (sessionAccuracy * sessions.length + notationAccuracy * notationSessions.length) / allSessions
    : 0;
  
  const comparableTimes = sessions.filter(hasComparableSpeed).map(s => s.averageTime);
  const avgSpeed = average(comparableTimes);
  
  // Calculate best performance
  const bestAccuracy = Math.max(
    ...sessions.map(s => s.recallAccuracy),
    ...notationSessions.map(s => s.accuracy),
    0
  );
  
  const bestSpeed = fastest(comparableTimes);
  
  // Calculate best quality (vividness or flow)
  const allQualityScores = sessions
    .map(s => s.vividness || s.flow || 0)
    .filter(score => score > 0);
  const bestQuality = allQualityScores.length > 0
    ? Math.max(...allQualityScores)
    : 0;
  
  // Calculate streak data
  const recorded = activities.filter(activity =>
    activity.kind === 'drill' || (activity.kind === 'solve' && !activity.withdrawn));
  const recordedIds = new Set(recorded.map(activity => activity.id));
  // A session with a recorded date must not also count on the date it was started
  const undated = [...sessions, ...notationSessions].filter(s => !recordedIds.has(s.activityId ?? s.id));
  const streakData = calculateStreak(undated.map(s => s.date), { ...streakOptions, recorded });
  
  // Calculate drill-specific stats
  const drillStats = calculateDrillStats(sessions, notationSessions);
  
  return {
    totalSessions: allSessions,
    totalPairs,
    avgAccuracy,
    avgSpeed,
    bestAccuracy,
    bestSpeed,
    bestQuality,
    currentStreak: streakData.currentStreak,
    bestStreak: streakData.bestStreak,
    lastSessionDate: streakData.lastSessionDate,
    daysSinceLastSession: streakData.daysSinceLastSession,
    drillStats
  };
}

/**
 * Count consecutive practice dates. Recorded dates are used as they are. Plain instants get the date
 * they have in the learner's zone. A streak ends once a full date passes without practice.
 * Future practice is ignored. Mirrors backend/src/services/local_dates.py.
 */
export function calculateStreak(dates: string[], { now = new Date(), timeZone, recorded = [] }: StreakOptions = {}): StreakData {
  const dayNumber = localDayNumbers(timeZone);
  const today = dayNumber(now);
  const observed = [
    ...dates.map(date => ({ day: dayNumber(date), instant: date })),
    ...recorded.map(({ localDate, occurredAt }) => ({ day: dateDayNumber(localDate), instant: occurredAt }))
  ].filter(({ instant }) => dayNumber(instant) <= today);
  if (observed.length === 0) {
    return { currentStreak: 0, bestStreak: 0, lastSessionDate: null, daysSinceLastSession: 0 };
  }

  const days = [...new Set(observed.map(({ day }) => day))].sort((a, b) => a - b);
  let run = 0;
  let bestStreak = 0;
  days.forEach((day, index) => {
    run = index > 0 && day - days[index - 1] === 1 ? run + 1 : 1;
    bestStreak = Math.max(bestStreak, run);
  });

  // A date recorded further east can be ahead of today's date here
  const daysSinceLastSession = Math.max(0, today - days[days.length - 1]);
  return {
    currentStreak: daysSinceLastSession <= 1 ? run : 0,
    bestStreak,
    lastSessionDate: observed.map(({ instant }) => instant)
      .reduce((latest, date) => Date.parse(date) > Date.parse(latest) ? date : latest),
    daysSinceLastSession
  };
}

/**
 * Calculate drill-specific statistics
 */
function calculateDrillStats(
  sessions: SessionData[],
  notationSessions: NotationSessionData[]
): Map<DrillType, DrillStats> {
  const drillStatsMap = new Map<DrillType, DrillStats>();
  
  // Process regular sessions
  sessions.forEach(session => {
    if (!drillStatsMap.has(session.drillType)) {
      drillStatsMap.set(session.drillType, {
        drillType: session.drillType,
        sessionCount: 0,
        bestAccuracy: 0,
        bestSpeed: 0,
        avgAccuracy: 0,
        avgSpeed: 0
      });
    }
    
    const stats = drillStatsMap.get(session.drillType)!;
    stats.sessionCount++;
    stats.bestAccuracy = Math.max(stats.bestAccuracy, session.recallAccuracy);
  });
  
  // Process notation sessions
  notationSessions.forEach(session => {
    if (!drillStatsMap.has(session.drillType)) {
      drillStatsMap.set(session.drillType, {
        drillType: session.drillType,
        sessionCount: 0,
        bestAccuracy: 0,
        bestSpeed: 0,
        avgAccuracy: 0,
        avgSpeed: 0
      });
    }
    
    const stats = drillStatsMap.get(session.drillType)!;
    stats.sessionCount++;
    stats.bestAccuracy = Math.max(stats.bestAccuracy, session.accuracy);
  });
  
  // Calculate averages
  drillStatsMap.forEach((stats, drillType) => {
    const drillSessions = sessions.filter(s => s.drillType === drillType);
    const drillNotationSessions = notationSessions.filter(s => s.drillType === drillType);
    
    if (drillSessions.length > 0) {
      stats.avgAccuracy = drillSessions.reduce((sum, s) => sum + s.recallAccuracy, 0) / drillSessions.length;
    } else if (drillNotationSessions.length > 0) {
      stats.avgAccuracy = drillNotationSessions.reduce((sum, s) => sum + s.accuracy, 0) / drillNotationSessions.length;
    }
    
    const times = [...drillSessions, ...drillNotationSessions].filter(hasComparableSpeed).map(s => s.averageTime);
    stats.bestSpeed = fastest(times);
    stats.avgSpeed = average(times);
  });
  
  return drillStatsMap;
}

/**
 * Get recommendations for under-practiced drills
 */
export function getUnderPracticedDrills(
  drillStats: Map<DrillType, DrillStats>,
  allDrillTypes: DrillType[]
): DrillType[] {
  const practicedDrills = Array.from(drillStats.keys());
  const underPracticed: DrillType[] = [];
  
  // Find drills with few or no sessions
  allDrillTypes.forEach(drillType => {
    const stats = drillStats.get(drillType);
    if (!stats || stats.sessionCount < 3) {
      underPracticed.push(drillType);
    }
  });
  
  // Sort by session count (least practiced first)
  return underPracticed.sort((a, b) => {
    const statsA = drillStats.get(a);
    const statsB = drillStats.get(b);
    const countA = statsA?.sessionCount || 0;
    const countB = statsB?.sessionCount || 0;
    return countA - countB;
  });
}







