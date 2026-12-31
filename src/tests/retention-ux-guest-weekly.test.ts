// Guest weekly visibility: owner-bounded learning dates, shared Home/History policy, goals and challenges stay intact

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DrillType, type PracticeActivity } from '../types.js';
import { addCalendarDays } from '../utils/local-date.js';
import {
  FIRST_LEARNING_DAY_COPY,
  GUEST_WEEKLY_DISCLOSURE,
  applyWeeklyTarget,
  consecutiveWeeks,
  learningDatesFromEvidence,
  mondayOf,
  summarizeWeek,
  weekDates,
  weekLabel,
  weeklyCardVisibility
} from '../services/weekly-practice.js';
import {
  invitationCopy,
  shouldOfferRegistration
} from '../services/registration-policy.js';
import {
  acceptChallenge,
  challengeFromUrl,
  visibleChallenge
} from '../services/personal-challenge.js';
import {
  claimGuestHabits,
  readHabits,
  writeWeeklyTarget
} from '../storage/weekly-practice-local.js';
import { writeActiveAccountId } from '../storage/course-progress-local.js';

class MemoryStorage {
  data = new Map<string, string>();
  get length(): number { return this.data.size; }
  key(index: number): string | null { return [...this.data.keys()][index] ?? null; }
  getItem(key: string): string | null { return this.data.get(key) ?? null; }
  setItem(key: string, value: string): void { this.data.set(key, String(value)); }
  removeItem(key: string): void { this.data.delete(key); }
}

const storage = new MemoryStorage();
Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });

function drill(id: string, localDate: string, outcome: 'graded' | 'saved' | 'discarded' = 'saved'): PracticeActivity {
  return {
    version: 1,
    id,
    occurredAt: `${localDate}T16:00:00.000Z`,
    timeZone: 'America/New_York',
    isTimeZoneFallback: false,
    localDate,
    kind: 'drill',
    drillType: DrillType.EDGE_NOTATION_DRILL,
    outcome
  };
}

function lesson(lessonNumber: number, localDate: string): PracticeActivity {
  return {
    version: 1,
    id: `lesson-${lessonNumber}-${localDate}`,
    occurredAt: `${localDate}T16:00:00.000Z`,
    timeZone: 'America/New_York',
    isTimeZoneFallback: false,
    localDate,
    kind: 'lesson',
    lesson: lessonNumber
  };
}

function datesFrom(activities: PracticeActivity[], extras: {
  attempts?: Array<{ id?: string; mode: string; deleted?: boolean; localDate: string }>;
  skillEvidence?: Array<{ kind: string; confirmed: boolean; localDate: string }>;
} = {}): string[] {
  return learningDatesFromEvidence({
    activities,
    attempts: extras.attempts ?? [],
    skillEvidence: extras.skillEvidence ?? []
  });
}

function checkSharedVisibilityPolicy(): void {
  assert.equal(FIRST_LEARNING_DAY_COPY, 'First learning day');
  assert.equal(
    GUEST_WEEKLY_DISCLOSURE,
    'Saved on this device. Sign in to back up and sync your progress.'
  );

  assert.equal(weeklyCardVisibility({ registered: false, distinctLearningDates: 0 }), 'hidden');
  assert.equal(weeklyCardVisibility({ registered: false, distinctLearningDates: 1 }), 'first-day');
  assert.equal(weeklyCardVisibility({ registered: false, distinctLearningDates: 2 }), 'calendar');
  assert.equal(weeklyCardVisibility({ registered: false, distinctLearningDates: 5 }), 'calendar');
  assert.equal(weeklyCardVisibility({ registered: true, distinctLearningDates: 0 }), 'calendar');
  assert.equal(weeklyCardVisibility({ registered: true, distinctLearningDates: 1 }), 'calendar');

  const home = readFileSync(new URL('../../src/ui/weekly-practice.ts', import.meta.url), 'utf8');
  assert.match(home, /weeklyCardVisibility/);
  assert.match(home, /FIRST_LEARNING_DAY_COPY/);
  assert.match(home, /GUEST_WEEKLY_DISCLOSURE/);
  assert.match(home, /resetWeeklyPracticeMarkup/);
  const app = readFileSync(new URL('../../src/app.ts', import.meta.url), 'utf8');
  assert.match(app, /resetWeeklyPracticeMarkup/);
  const keepSeparate = app.slice(
    app.indexOf('function keepGuestProgressSeparate'),
    app.indexOf('async function updateFirstDrillHint')
  );
  assert.match(keepSeparate, /guestProgressOfferKey/);
  assert.doesNotMatch(keepSeparate, /claimGuestHabits/);
  const markup = readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8');
  assert.match(markup, /id="weekly-practice"/);
  assert.match(markup, /id="weekly-practice-stats"/);
}

function checkDateProgressionAndDedup(): void {
  assert.deepEqual(datesFrom([]), []);
  assert.equal(weeklyCardVisibility({
    registered: false,
    distinctLearningDates: datesFrom([]).length
  }), 'hidden');

  const firstDay = datesFrom([drill('a', '2026-06-10')]);
  assert.deepEqual(firstDay, ['2026-06-10']);
  assert.equal(weeklyCardVisibility({ registered: false, distinctLearningDates: firstDay.length }), 'first-day');

  const repeatedSameDay = datesFrom([
    drill('a', '2026-06-10'),
    drill('b', '2026-06-10'),
    drill('c', '2026-06-10', 'discarded'),
    lesson(1, '2026-06-10')
  ], {
    attempts: [{ id: 'att-1', mode: 'independent', deleted: false, localDate: '2026-06-10' }],
    skillEvidence: [{ kind: 'execution-edges', confirmed: true, localDate: '2026-06-10' }]
  });
  assert.deepEqual(repeatedSameDay, ['2026-06-10']);
  assert.equal(weeklyCardVisibility({
    registered: false,
    distinctLearningDates: repeatedSameDay.length
  }), 'first-day');

  const secondDay = datesFrom([
    drill('a', '2026-06-10'),
    drill('b', '2026-06-10'),
    lesson(1, '2026-06-11')
  ]);
  assert.deepEqual(secondDay, ['2026-06-10', '2026-06-11']);
  assert.equal(weeklyCardVisibility({
    registered: false,
    distinctLearningDates: secondDay.length
  }), 'calendar');
}

function checkWeekYearAndDstBoundaries(): void {
  const newWeek = datesFrom([drill('a', '2026-06-14'), drill('b', '2026-06-15')]);
  assert.deepEqual(newWeek, ['2026-06-14', '2026-06-15']);
  assert.equal(mondayOf('2026-06-14'), '2026-06-08');
  assert.equal(mondayOf('2026-06-15'), '2026-06-15');
  assert.equal(weeklyCardVisibility({
    registered: false,
    distinctLearningDates: newWeek.length
  }), 'calendar');

  const yearBoundary = datesFrom([drill('nye', '2026-12-31'), lesson(2, '2027-01-01')]);
  assert.deepEqual(yearBoundary, ['2026-12-31', '2027-01-01']);
  assert.equal(weeklyCardVisibility({
    registered: false,
    distinctLearningDates: yearBoundary.length
  }), 'calendar');

  const dstDates = weekDates(mondayOf('2026-03-08'));
  assert.equal(dstDates.length, 7);
  assert.equal(addCalendarDays(dstDates[0], 6), '2026-03-08');
  const sunday = summarizeWeek({
    today: '2026-06-14',
    learningDates: ['2026-06-10', '2026-06-14'],
    target: 4,
    firstLearningDate: '2026-06-10'
  });
  assert.equal(sunday.weekStart, '2026-06-08');
  assert.equal(sunday.dates[6], '2026-06-14');
  assert.equal(sunday.markers.find(marker => marker.date === '2026-06-14')?.learned, true);

  const emptyNewWeek = summarizeWeek({
    today: '2026-06-16',
    learningDates: ['2026-06-10', '2026-06-11'],
    target: 4,
    firstLearningDate: '2026-06-10'
  });
  assert.equal(emptyNewWeek.daysThisWeek, 0);
  assert.equal(emptyNewWeek.totalDays, 2);
  assert.equal(weeklyCardVisibility({
    registered: false,
    distinctLearningDates: emptyNewWeek.totalDays
  }), 'calendar', 'an empty new week must not hide an earned calendar');
}

function checkGoalsChallengesAndRegistrationStayIndependent(): void {
  storage.data.clear();
  writeWeeklyTarget(null, 5, '2026-06-10', storage);
  applyWeeklyTarget(null, 6, '2026-06-10', storage);
  const stored = readHabits(null, storage);
  assert.equal(stored.currentTarget, 5);
  assert.equal(stored.pendingTarget, 6);
  assert.equal(weeklyCardVisibility({ registered: false, distinctLearningDates: 1 }), 'first-day');
  assert.equal(readHabits(null, storage).pendingTarget, 6, 'a previously selected target stays stored while the calendar is locked');

  const friday = summarizeWeek({
    today: '2026-06-12',
    learningDates: ['2026-06-12'],
    target: 4,
    firstLearningDate: '2026-06-12'
  });
  assert.equal(friday.firstWeekPartial, true);
  assert.equal(friday.firstWeekFailed, false);
  assert.doesNotMatch(weekLabel(friday), /fail|missed|behind/i);

  const history = [
    '2026-06-01', '2026-06-02', '2026-06-03', '2026-06-04',
    '2026-06-08', '2026-06-09', '2026-06-10', '2026-06-11'
  ];
  assert.equal(consecutiveWeeks({
    today: '2026-06-16',
    learningDates: history,
    snapshots: { '2026-06-01': 4, '2026-06-08': 4, '2026-06-15': 4 },
    defaultTarget: 4,
    firstLearningDate: '2026-06-01'
  }), 2, 'a partial current week does not erase completed weeks');

  const offered = challengeFromUrl('?challenge=offer', null);
  assert.equal(offered.enrolled, false);
  assert.equal(offered.preselectOffer, true);
  const visible = visibleChallenge(
    { status: 'none', startDate: null, endDate: null, pausedOn: null },
    '2026-06-10',
    false,
    true
  );
  assert.equal(visible.status, 'offered');
  const accepted = acceptChallenge(null, '2026-06-10', storage);
  assert.equal(accepted.status, 'active');
  assert.equal(weeklyCardVisibility({ registered: false, distinctLearningDates: 1 }), 'first-day');
  assert.equal(readHabits(null, storage).challenge.status, 'active');

  assert.equal(shouldOfferRegistration({
    isAuthenticated: false, dismissed: false, inSet: false,
    independentGradedSets: 1, learningDays: 1, improvedOverBaseline: false
  }), false);
  assert.equal(shouldOfferRegistration({
    isAuthenticated: false, dismissed: false, inSet: false,
    independentGradedSets: 1, learningDays: 2, improvedOverBaseline: false
  }), true);
  assert.equal(shouldOfferRegistration({
    isAuthenticated: false, dismissed: true, inSet: false,
    independentGradedSets: 1, learningDays: 2, improvedOverBaseline: false
  }), false);
  const copy = invitationCopy({ independentGradedSets: 1, learningDays: 2, improvedOverBaseline: false });
  assert.match(copy, /two days/i);
  assert.doesNotMatch(FIRST_LEARNING_DAY_COPY, /sign in|register|account/i);
}

function checkOwnerIsolationImportAndStorageErrors(): void {
  storage.data.clear();
  writeActiveAccountId(null, storage);
  writeWeeklyTarget(null, 5, '2026-06-10', storage);
  acceptChallenge(null, '2026-06-10', storage);
  writeActiveAccountId('learner-a', storage);
  assert.equal(readHabits('learner-a', storage).challenge.status, 'none');
  assert.equal(readHabits(null, storage).currentTarget, 5, 'keep separate leaves the guest weekly goal on this device');
  assert.equal(weeklyCardVisibility({ registered: false, distinctLearningDates: 0 }), 'hidden');
  assert.equal(claimGuestHabits('learner-a', storage), 1);
  assert.equal(readHabits('learner-a', storage).currentTarget, 5);
  assert.equal(claimGuestHabits('learner-b', storage), 0);
  assert.equal(readHabits('learner-b', storage).currentTarget, 4);
  assert.equal(readHabits(null, storage).challenge.status, 'none');

  const blocked = {
    getItem(): string | null { throw new Error('blocked'); },
    setItem(): void { throw new Error('blocked'); }
  };
  assert.equal(readHabits(null, blocked).currentTarget, 4);
  assert.deepEqual(datesFrom([]), []);
}

function run(): void {
  checkSharedVisibilityPolicy();
  checkDateProgressionAndDedup();
  checkWeekYearAndDstBoundaries();
  checkGoalsChallengesAndRegistrationStayIndependent();
  checkOwnerIsolationImportAndStorageErrors();
  console.log('retention guest-weekly tests passed');
}

run();
