// Weekly learning days, earned registration, and a private optional challenge

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DrillType, type PracticeActivity } from '../types.js';
import { addCalendarDays } from '../utils/local-date.js';
import {
  DEFAULT_WEEKLY_TARGET,
  applyWeeklyTarget,
  consecutiveWeeks,
  learningDatesFromEvidence,
  mondayOf,
  summarizeWeek,
  weekDates,
  weekLabel
} from '../services/weekly-practice.js';
import {
  REGISTRATION_DISMISSED_KEY,
  invitationCopy,
  shouldOfferRegistration
} from '../services/registration-policy.js';
import {
  CHALLENGE_DEFAULT_DAYS,
  acceptChallenge,
  cancelChallenge,
  challengeFromUrl,
  editChallengeEnd,
  lapseIfNeeded,
  pauseChallenge,
  resumeChallenge
} from '../services/personal-challenge.js';
import {
  claimGuestHabits,
  readHabits,
  writeChallenge,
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

const fixture = JSON.parse(
  readFileSync(new URL('../../src/tests/fixtures/weekly-practice.json', import.meta.url), 'utf8')
) as {
  defaultTarget: number;
  cases: Array<{
    name: string;
    today: string;
    learningDates: string[];
    target: number;
    expected: Record<string, unknown>;
  }>;
};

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
    id: `lesson-${lessonNumber}`,
    occurredAt: `${localDate}T16:00:00.000Z`,
    timeZone: 'America/New_York',
    isTimeZoneFallback: false,
    localDate,
    kind: 'lesson',
    lesson: lessonNumber
  };
}

function checkLearningDaysCountOnce(): void {
  const dates = learningDatesFromEvidence({
    activities: [
      drill('a', '2026-06-10'),
      drill('b', '2026-06-10'),
      drill('c', '2026-06-11', 'discarded'),
      {
        version: 1,
        id: 'd',
        occurredAt: '2026-06-11T16:00:00.000Z',
        timeZone: 'America/New_York',
        isTimeZoneFallback: false,
        localDate: '2026-06-11',
        kind: 'correction',
        drillType: DrillType.EDGE_NOTATION_DRILL
      },
      lesson(2, '2026-06-11'),
      lesson(2, '2026-06-12'),
      lesson(3, '2026-06-12')
    ],
    attempts: [
      { id: 'att-1', mode: 'independent', deleted: false, localDate: '2026-06-13' },
      { id: 'att-2', mode: 'guided', deleted: false, localDate: '2026-06-14' }
    ],
    skillEvidence: [
      { kind: 'execution-edges', confirmed: true, localDate: '2026-06-15' },
      { kind: 'execution-edges', confirmed: true, localDate: '2026-06-16' },
      { kind: 'parity-odd', confirmed: true, localDate: '2026-06-17' }
    ]
  });
  assert.deepEqual(dates, ['2026-06-10', '2026-06-11', '2026-06-12', '2026-06-13', '2026-06-15']);
  assert.equal(dates.filter(date => date === '2026-06-12').length, 1);
}

function checkWeekMarkersAndTargets(): void {
  assert.equal(DEFAULT_WEEKLY_TARGET, 4);
  assert.equal(fixture.defaultTarget, 4);
  assert.equal(mondayOf('2026-06-10'), '2026-06-08');
  assert.deepEqual(weekDates('2026-06-08'), [
    '2026-06-08', '2026-06-09', '2026-06-10', '2026-06-11', '2026-06-12', '2026-06-13', '2026-06-14'
  ]);

  for (const example of fixture.cases) {
    const week = summarizeWeek({
      today: example.today,
      learningDates: example.learningDates,
      target: example.target,
      firstLearningDate: example.learningDates[0]
    });
    assert.equal(week.weekStart, example.expected.weekStart, example.name);
    assert.equal(week.daysThisWeek, example.expected.daysThisWeek, example.name);
    if (example.expected.weekDates) assert.deepEqual(week.dates, example.expected.weekDates, example.name);
    if ('firstWeekPartial' in example.expected) {
      assert.equal(week.firstWeekPartial, example.expected.firstWeekPartial, example.name);
      assert.equal(week.firstWeekFailed, example.expected.firstWeekFailed, example.name);
      assert.equal(weekLabel(week), '2 learning days this week');
      assert.doesNotMatch(weekLabel(week), /fail|missed|behind/i);
    }
  }

  const dstDays = weekDates(mondayOf('2026-03-08'));
  assert.equal(dstDays.length, 7);
  assert.equal(addCalendarDays(dstDays[0], 6), dstDays[6]);
}

function checkGoalEditsAndConsecutiveWeeks(): void {
  storage.data.clear();
  writeWeeklyTarget(null, 4, '2026-06-10', storage);
  applyWeeklyTarget(null, 6, '2026-06-10', storage);
  const current = readHabits(null, storage);
  assert.equal(current.snapshots['2026-06-08'], 4);
  assert.equal(current.pendingTarget, 6);
  assert.equal(current.currentTarget, 4);

  const nextWeek = summarizeWeek({
    today: '2026-06-15',
    learningDates: ['2026-06-08', '2026-06-09', '2026-06-10', '2026-06-11', '2026-06-15'],
    target: current.currentTarget,
    firstLearningDate: '2026-06-08',
    snapshots: current.snapshots,
    pendingTarget: current.pendingTarget,
    pendingFromWeek: current.pendingFromWeek
  });
  assert.equal(nextWeek.target, 6);

  const history = [
    '2026-06-01', '2026-06-02', '2026-06-03', '2026-06-04',
    '2026-06-08', '2026-06-09', '2026-06-10', '2026-06-11'
  ];
  assert.equal(consecutiveWeeks({
    today: '2026-06-12',
    learningDates: history,
    snapshots: { '2026-06-01': 4, '2026-06-08': 4 },
    defaultTarget: 4,
    firstLearningDate: '2026-06-01'
  }), 2);

  assert.equal(consecutiveWeeks({
    today: '2026-06-16',
    learningDates: history,
    snapshots: { '2026-06-01': 4, '2026-06-08': 4, '2026-06-15': 4 },
    defaultTarget: 4,
    firstLearningDate: '2026-06-01'
  }), 2, 'a partial current week does not erase completed weeks');

  assert.equal(consecutiveWeeks({
    today: '2026-06-18',
    learningDates: [...history, '2026-06-15', '2026-06-16', '2026-06-17', '2026-06-18'],
    snapshots: { '2026-06-01': 4, '2026-06-08': 4, '2026-06-15': 4 },
    defaultTarget: 4,
    firstLearningDate: '2026-06-01'
  }), 3, 'the current week counts once the target is reached');
}

function checkRegistrationPolicy(): void {
  const none = shouldOfferRegistration({
    isAuthenticated: false,
    dismissed: false,
    inSet: false,
    independentGradedSets: 1,
    learningDays: 1,
    improvedOverBaseline: false
  });
  assert.equal(none, false, 'a first set is not enough');

  assert.equal(shouldOfferRegistration({
    isAuthenticated: false, dismissed: false, inSet: true,
    independentGradedSets: 3, learningDays: 2, improvedOverBaseline: true
  }), false, 'do not interrupt a set');

  assert.equal(shouldOfferRegistration({
    isAuthenticated: false, dismissed: true, inSet: false,
    independentGradedSets: 3, learningDays: 2, improvedOverBaseline: false
  }), false, 'a previous dismissal stays');

  assert.equal(shouldOfferRegistration({
    isAuthenticated: true, dismissed: false, inSet: false,
    independentGradedSets: 3, learningDays: 2, improvedOverBaseline: false
  }), false);

  assert.equal(shouldOfferRegistration({
    isAuthenticated: false, dismissed: false, inSet: false,
    independentGradedSets: 3, learningDays: 1, improvedOverBaseline: false
  }), true);
  assert.equal(shouldOfferRegistration({
    isAuthenticated: false, dismissed: false, inSet: false,
    independentGradedSets: 1, learningDays: 2, improvedOverBaseline: false
  }), true);
  assert.equal(shouldOfferRegistration({
    isAuthenticated: false, dismissed: false, inSet: false,
    independentGradedSets: 2, learningDays: 1, improvedOverBaseline: true
  }), true);

  const copy = invitationCopy({ independentGradedSets: 1, learningDays: 2, improvedOverBaseline: false });
  assert.match(copy, /two days/i);
  assert.match(copy, /Sign in to back up your progress/);
  assert.match(copy, /this device/i);
  assert.equal(REGISTRATION_DISMISSED_KEY, 'registration-prompt-dismissed');
}

function checkChallengeLifecycle(): void {
  storage.data.clear();
  assert.equal(CHALLENGE_DEFAULT_DAYS, 30);
  const offered = challengeFromUrl('?challenge=offer', null);
  assert.equal(offered.enrolled, false);
  assert.equal(offered.preselectOffer, true);
  assert.equal(readHabits(null, storage).challenge.status, 'none');

  const started = acceptChallenge(null, '2026-06-10', storage);
  assert.equal(started.status, 'active');
  assert.equal(started.startDate, '2026-06-10');
  assert.equal(started.endDate, '2026-07-09');

  const edited = editChallengeEnd(null, '2026-07-20', storage);
  assert.equal(edited.endDate, '2026-07-20');

  const paused = pauseChallenge(null, '2026-06-12', storage);
  assert.equal(paused.status, 'paused');
  const resumed = resumeChallenge(null, '2026-06-14', storage);
  assert.equal(resumed.status, 'active');

  const lapsed = lapseIfNeeded(null, '2026-07-21', storage);
  assert.equal(lapsed.status, 'lapsed');
  assert.equal(lapsed.endDate, '2026-07-20');
  const restarted = acceptChallenge(null, '2026-07-21', storage, { endDate: '2026-08-19' });
  assert.equal(restarted.status, 'active');
  assert.equal(restarted.startDate, '2026-07-21');

  const cancelled = cancelChallenge(null, storage);
  assert.equal(cancelled.status, 'cancelled');
  const evidence = learningDatesFromEvidence({
    activities: [drill('keep', '2026-06-10'), lesson(1, '2026-06-11')],
    attempts: [],
    skillEvidence: []
  });
  assert.deepEqual(evidence, ['2026-06-10', '2026-06-11']);
}

function checkGuestAccountIsolation(): void {
  storage.data.clear();
  writeActiveAccountId(null, storage);
  writeWeeklyTarget(null, 5, '2026-06-10', storage);
  acceptChallenge(null, '2026-06-10', storage);
  writeChallenge(null, readHabits(null, storage).challenge, storage);

  writeActiveAccountId('learner-a', storage);
  assert.equal(readHabits('learner-a', storage).challenge.status, 'none');
  assert.equal(claimGuestHabits('learner-a', storage), 1);
  assert.equal(readHabits('learner-a', storage).currentTarget, 5);
  assert.equal(readHabits('learner-a', storage).challenge.status, 'active');
  assert.equal(claimGuestHabits('learner-b', storage), 0);
  assert.equal(readHabits('learner-b', storage).challenge.status, 'none');
  assert.equal(readHabits(null, storage).challenge.status, 'none');
}

function checkPageMarkup(): void {
  const home = readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8');
  assert.match(home, /id="weekly-practice"/);
  assert.match(home, /id="weekly-practice-stats"/);
  assert.match(home, /id="personal-challenge-stats"/);
  assert.match(home, /id="home-challenge-link"/);
  assert.match(home, /id="login-button-nav"/);
  assert.match(home, /id="settings-sign-in-btn"/);
  const prompt = readFileSync(new URL('../../src/ui/renderer.ts', import.meta.url), 'utf8');
  assert.match(prompt, /shouldOfferRegistration|registration-policy/);
  const app = readFileSync(new URL('../../src/app.ts', import.meta.url), 'utf8');
  assert.match(app, /claimGuestHabits/);
}

function run(): void {
  checkLearningDaysCountOnce();
  checkWeekMarkersAndTargets();
  checkGoalEditsAndConsecutiveWeeks();
  checkRegistrationPolicy();
  checkChallengeLifecycle();
  checkGuestAccountIsolation();
  checkPageMarkup();
  console.log('retention habits tests passed');
}

run();
