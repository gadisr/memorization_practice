// Streak dates, comparable session ranks, and no population claims in anything the learner sees

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DrillType, type ColorMemorizationSessionData, type NotationSessionData, type SessionData } from '../types.js';
import { getPopulationStats, getUserStats } from '../services/api-client.js';
import { hasComparableSpeed, sessionMode } from '../services/session-mode.js';
import { rankSession } from '../services/session-ranker.js';
import {
  createNotationSession,
  finalizeNotationSession,
  notationSessionIsTimed,
  recordAttempt
} from '../services/notation-session-manager.js';
import { calculateStreak, calculateUserStats } from '../services/stats-calculator.js';
import { renderDashboardStats, renderEncouragementSection, renderHomeDashboard } from '../ui/renderer.js';
import { calendarDaysBetween, resolveTimeZone } from '../utils/local-date.js';

interface StreakCase {
  name: string;
  timeZone: string;
  now: string;
  sessions: string[];
  expected: {
    timeZone: string;
    currentStreak: number;
    bestStreak: number;
    daysSinceLastSession: number;
    lastSession: string | null;
  };
}

const fixture = new URL('../../src/tests/fixtures/local-date-streaks.json', import.meta.url);
const { cases } = JSON.parse(readFileSync(fixture, 'utf8')) as { cases: StreakCase[] };

let nextId = 0;

function pairs(overrides: Partial<SessionData> = {}): SessionData {
  return {
    id: `pairs-${nextId++}`,
    date: new Date(Date.UTC(2026, 5, 1, 12, 0, nextId)).toISOString(),
    drillType: DrillType.FLASH_PAIRS,
    pairCount: 8,
    pairs: [],
    timings: [2],
    averageTime: 2,
    recallAccuracy: 75,
    ...overrides
  };
}

function notation(overrides: Partial<NotationSessionData> = {}): NotationSessionData {
  return {
    id: `notation-${nextId++}`,
    date: new Date(Date.UTC(2026, 5, 1, 12, 0, nextId)).toISOString(),
    drillType: DrillType.EDGE_NOTATION_DRILL,
    attempts: [],
    totalPieces: 24,
    correctCount: 18,
    accuracy: 75,
    averageTime: 2,
    ...overrides
  };
}

function checkStreaks(): void {
  assert.ok(cases.length >= 15);
  for (const example of cases) {
    const options = { now: new Date(example.now), timeZone: example.timeZone };
    const expected = {
      currentStreak: example.expected.currentStreak,
      bestStreak: example.expected.bestStreak,
      daysSinceLastSession: example.expected.daysSinceLastSession,
      lastSessionDate: example.expected.lastSession
    };
    assert.equal(resolveTimeZone(example.timeZone), example.expected.timeZone, example.name);
    assert.deepEqual(calculateStreak(example.sessions, options), expected, example.name);
    assert.deepEqual(calculateStreak([...example.sessions].reverse(), options), expected, `${example.name}, reversed`);

    // The same dates split over both kinds of session give the same streak
    const stats = calculateUserStats(
      example.sessions.filter((_, i) => i % 2 === 0).map(date => pairs({ date })),
      example.sessions.filter((_, i) => i % 2 === 1).map(date => notation({ date })),
      options
    );
    assert.equal(stats.currentStreak, expected.currentStreak, example.name);
    assert.equal(stats.bestStreak, expected.bestStreak, example.name);
    assert.equal(stats.totalSessions, example.sessions.length, `${example.name} keeps the true session count`);
  }

  // 23 hours apart over midnight is yesterday, 24h45m on the 25-hour date is still today
  assert.equal(calendarDaysBetween('2026-06-09T13:00:00Z', '2026-06-10T12:00:00Z', 'UTC'), 1);
  assert.equal(calendarDaysBetween('2026-11-01T04:05:00Z', '2026-11-02T04:50:00Z', 'America/New_York'), 0);
}

function checkModes(): void {
  assert.equal(sessionMode(notation()), 'full');
  assert.equal(sessionMode(notation({ totalPieces: 5 })), 'short');
  assert.equal(sessionMode(notation({ averageTime: 0 })), 'untimed');
  assert.equal(sessionMode(notation({ isCorrection: true })), 'retry');
  assert.equal(sessionMode(pairs()), 'full');
  assert.equal(sessionMode(pairs({ pairCount: 3 })), 'short');
  assert.equal(sessionMode(pairs({ averageTime: 0 })), 'untimed');

  assert.equal(hasComparableSpeed(notation()), true);
  assert.equal(hasComparableSpeed(notation({ totalPieces: 5 })), false, 'short notation sets show no clock');
  assert.equal(hasComparableSpeed(notation({ averageTime: 0 })), false);
  assert.equal(hasComparableSpeed(notation({ isCorrection: true })), false);
  assert.equal(hasComparableSpeed(pairs({ pairCount: 3 })), true, 'short pair sets are timed');
  assert.equal(hasComparableSpeed(pairs({ averageTime: 0 })), false);
}

function checkRanks(): void {
  const first = rankSession(pairs(), []);
  assert.equal(first.kind, 'baseline');
  assert.match(first.message, /baseline/i);

  // Another drill, size, mode or a correction is no baseline
  const current = notation({ accuracy: 80 });
  const unlike = [
    notation({ accuracy: 100, totalPieces: 5 }),
    notation({ accuracy: 100, averageTime: 0 }),
    notation({ accuracy: 100, isCorrection: true }),
    notation({ accuracy: 100, drillType: DrillType.CORNER_NOTATION_DRILL })
  ];
  assert.deepEqual(rankSession(current, unlike), first);
  assert.equal(rankSession(pairs({ pairCount: 8 }), [pairs({ pairCount: 4, recallAccuracy: 100 })]).kind, 'baseline');

  // Accuracy comes before speed
  const slowAccurate = rankSession(pairs({ recallAccuracy: 100, averageTime: 9 }), [pairs({ recallAccuracy: 75, averageTime: 1 })]);
  assert.equal(slowAccurate.rank, 1);
  assert.equal(slowAccurate.totalCount, 2);
  assert.match(slowAccurate.message, /clean/i);

  // Speed separates equal scores only on timed runs
  assert.equal(rankSession(pairs({ averageTime: 3 }), [pairs({ averageTime: 2 })]).rank, 2);
  assert.equal(rankSession(pairs({ averageTime: 2 }), [pairs({ averageTime: 3 })]).rank, 1);
  const shortSet = rankSession(
    notation({ totalPieces: 5, accuracy: 80, averageTime: 1 }),
    [notation({ totalPieces: 5, accuracy: 80, averageTime: 9 })]
  );
  assert.equal(shortSet.rank, 1);
  assert.match(shortSet.message, /match/i, 'a faster untimed set is a tie, not a record');

  // Equal scores share a rank, including after the API rounds them
  const tie = rankSession(pairs({ averageTime: 2 }), [pairs({ averageTime: 2 }), pairs({ recallAccuracy: 50 })]);
  assert.equal(tie.rank, 1);
  assert.match(tie.message, /match/i);
  assert.doesNotMatch(tie.message, /ever|record|🎉/i);
  const rounded = rankSession(
    pairs({ recallAccuracy: 200 / 3, averageTime: 1.23449 }),
    [pairs({ recallAccuracy: 66.67, averageTime: 1.234 })]
  );
  assert.match(rounded.message, /match/i);
  assert.match(
    rankSession(pairs({ recallAccuracy: 50 }), [pairs({ recallAccuracy: 50 }), pairs({ recallAccuracy: 90 })]).message,
    /tied for 2nd/i
  );

  // Only 100% is called clean, and nothing correct is never a best
  const imperfect = rankSession(pairs({ recallAccuracy: 90 }), [pairs({ recallAccuracy: 80 })]);
  assert.doesNotMatch(imperfect.message, /clean/i);
  const nothingCorrect = rankSession(pairs({ recallAccuracy: 0, averageTime: 1 }), [pairs({ recallAccuracy: 0, averageTime: 2 })]);
  assert.doesNotMatch(nothingCorrect.message, /best|match|🎉/i);

  // The API stores a session under its own id; it must not be compared with itself
  const local = pairs({ id: 'client-id', recallAccuracy: 200 / 3 });
  const stored = { ...local, id: 'server-uuid', recallAccuracy: 66.67 };
  assert.equal(rankSession(local, [stored]).kind, 'baseline');

  // Color memorization sessions carry pieceCount before they are stored
  const colorSession: ColorMemorizationSessionData = {
    id: 'color', date: '2026-06-02T12:00:00Z', drillType: DrillType.EDGE_MEMORIZATION,
    pieces: [], pieceCount: 8, letters: [], timings: [2], averageTime: 2, recallAccuracy: 90
  };
  const color = rankSession(colorSession, [pairs({ drillType: DrillType.EDGE_MEMORIZATION })]);
  assert.equal(color.kind, 'ranked');
  assert.equal(color.totalCount, 2);

  const correction = rankSession(notation({ isCorrection: true, accuracy: 100 }), [notation()]);
  assert.equal(correction.kind, 'unranked');

  // A place among your own sets is not described as a percentile
  const many = Array.from({ length: 40 }, (_, i) => pairs({ recallAccuracy: 60 + i }));
  assert.doesNotMatch(rankSession(pairs({ recallAccuracy: 93.5 }), many).message, /top|%/i);
}

async function checkCorrectionsAreMarked(): Promise<void> {
  const piece = { colors: ['white', 'blue'] as [string, string], notation: 'a' };
  const attempt = { pieceColors: ['white', 'blue'], correctAnswer: 'a', userAnswer: 'a', isCorrect: true, timeSeconds: 1 };

  // Even a retry of all 24 pieces is a correction, not a full set
  await createNotationSession(DrillType.EDGE_NOTATION_DRILL, { pieces: Array(24).fill(piece), persist: false });
  assert.equal(notationSessionIsTimed(), false);
  recordAttempt(attempt);
  assert.equal(sessionMode(await finalizeNotationSession()), 'retry');

  await createNotationSession(DrillType.EDGE_NOTATION_DRILL, { pieces: Array(24).fill(piece) });
  assert.equal(notationSessionIsTimed(), true);
}

function checkSpeedStats(): void {
  const stats = calculateUserStats(
    [pairs({ averageTime: 4 }), pairs({ averageTime: 2 }), pairs({ averageTime: 0 })],
    [notation({ averageTime: 3 }), notation({ totalPieces: 5, averageTime: 0.5 })]
  );
  assert.equal(stats.totalSessions, 5);
  assert.equal(stats.bestSpeed, 2);
  assert.equal(stats.avgSpeed, 3);
  assert.equal(stats.drillStats.get(DrillType.FLASH_PAIRS)?.bestSpeed, 2);
  const edges = stats.drillStats.get(DrillType.EDGE_NOTATION_DRILL);
  assert.equal(edges?.sessionCount, 2);
  assert.equal(edges?.bestSpeed, 3);
  assert.equal(edges?.avgSpeed, 3);

  const untimedOnly = calculateUserStats([], [notation({ totalPieces: 5, averageTime: 0.5 })]);
  assert.equal(untimedOnly.drillStats.get(DrillType.EDGE_NOTATION_DRILL)?.bestSpeed, 0);
}

interface FakeElement {
  innerHTML: string;
  textContent: string;
  classList: { add(): void; remove(): void };
}

function fakeDocument(ids: string[]): Map<string, FakeElement> {
  const elements = new Map(ids.map((id): [string, FakeElement] => [
    id, { innerHTML: '', textContent: '', classList: { add() {}, remove() {} } }
  ]));
  Object.assign(globalThis, { document: { getElementById: (id: string) => elements.get(id) ?? null } });
  return elements;
}

const POPULATION_CLAIM = /better than|average user|than average|above average|beat the average|elite|top \d+%|top performer|community|of users/i;

// What the API returned before this change, with one account behind every number
const legacyPopulation = {
  avg_accuracy: 1,
  avg_speed: 99,
  avg_quality: 1,
  percentiles: {
    accuracy: { p25: 1, p50: 1, p75: 1, p90: 1 },
    speed: { p25: 1, p50: 2, p75: 3, p90: 4 },
    quality: { p25: 1, p50: 1, p75: 1, p90: 1 }
  },
  improvement_benchmarks: [{ sessions: 5, avg_improvement: 10, description: 'Average users improve 10% accuracy after 5 sessions' }],
  drill_popularity: { FLASH_PAIRS: 500 },
  completed_session_count: 500
};

function checkRenderedClaims(): void {
  const elements = fakeDocument([
    'encouragement-container', 'home-stats-grid', 'value-indicators-container', 'drill-quick-access-container',
    'population-comparison-container', 'primary-cta-container'
  ]);
  const messages = (): string => elements.get('encouragement-container')!.innerHTML;
  const allHtml = (): string => [...elements.values()].map(element => element.innerHTML).join('\n');

  // Fast, slow, new and experienced learners all see their own facts only
  const now = Date.now();
  for (const count of [1, 6, 12, 30, 60]) {
    for (const averageTime of [0.5, 60]) {
      const sessions = Array.from({ length: count }, (_, i) =>
        pairs({ date: new Date(now - i * 1000).toISOString(), recallAccuracy: 100, averageTime }));
      (renderHomeDashboard as (...args: unknown[]) => void)(sessions, [], legacyPopulation);
      assert.ok(messages().includes('encouragement-message'));
      assert.doesNotMatch(allHtml(), POPULATION_CLAIM, `${count} sessions at ${averageTime}s`);
    }
  }

  const weekOld = calculateUserStats(
    ['2026-06-01T15:00:00Z', '2026-06-02T15:00:00Z', '2026-06-03T15:00:00Z'].map(date => pairs({ date })),
    [],
    { now: new Date('2026-06-10T14:00:00Z'), timeZone: 'UTC' }
  );
  renderEncouragementSection(weekOld);
  assert.doesNotMatch(messages(), /streak|in a row/i);
  assert.match(messages(), /welcome back/i);

  const yesterday = calculateUserStats(
    [pairs({ date: '2026-06-09T23:00:00Z' })], [], { now: new Date('2026-06-10T01:00:00Z'), timeZone: 'UTC' }
  );
  renderEncouragementSection(yesterday);
  assert.match(messages(), /1 day streak/);
}

function checkStatsCards(): void {
  const elements = fakeDocument([
    'notation-avg-time', 'notation-best-time', 'notation-accuracy', 'notation-sessions'
  ]);
  const text = (id: string): string => elements.get(id)!.textContent;

  renderDashboardStats([], [notation({ totalPieces: 5, averageTime: 0.5, accuracy: 100 })]);
  assert.equal(text('notation-best-time'), 'N/A');
  assert.equal(text('notation-avg-time'), 'N/A');
  assert.equal(text('notation-accuracy'), '100.0%');
  assert.equal(text('notation-sessions'), '1');

  renderDashboardStats([], [notation({ totalPieces: 5, averageTime: 0.5 }), notation({ averageTime: 2 })]);
  assert.equal(text('notation-best-time'), '2.00s');
  assert.equal(text('notation-sessions'), '2');
}

async function checkApiContract(): Promise<void> {
  const requested: string[] = [];
  let body: unknown;
  globalThis.fetch = (async (url: string) => {
    requested.push(url);
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;

  body = { current_streak: 0, best_streak: 3, streak_timezone: 'UTC' };
  assert.equal((await getUserStats()).best_streak, 3);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  assert.equal(new URL(requested[0]).searchParams.get('timezone'), zone);

  // The home page count reads from old and new servers alike
  body = legacyPopulation;
  assert.equal((await getPopulationStats())?.completed_session_count, 500);
  body = { ...legacyPopulation, percentiles: {}, improvement_benchmarks: [], comparison_status: 'unavailable' };
  const current = await getPopulationStats();
  assert.equal(current?.completed_session_count, 500);
  assert.equal(current?.comparison_status, 'unavailable');
}

async function run(): Promise<void> {
  checkStreaks();
  checkModes();
  checkRanks();
  await checkCorrectionsAreMarked();
  checkSpeedStats();
  checkRenderedClaims();
  checkStatsCards();
  await checkApiContract();
  console.log('retention trust tests passed');
}

void run();
