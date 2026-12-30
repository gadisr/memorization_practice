// Reporting payload contract against the same hand-calculated fixture used by Python

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DrillType } from '../types.js';
import {
  beginJourneyAttempt,
  recordDrillSelect,
  recordDrillSetup,
  recordFirstAnswer,
  recordHomeExposure,
  recordJourneyCancel,
  recordJourneyGrade,
  recordJourneyStart,
  recordJourneyVisit
} from '../services/journey.js';
import {
  MEASUREMENT_QUEUE_KEY,
  queuedMeasurementEvents,
  setMeasurementPermitted
} from '../services/measurement.js';

interface FixtureEvent {
  event_id: string;
  kind: string;
  occurred_at: string;
  time_zone: string;
  entry_source?: string;
  drill_type?: string;
  attempt_id?: string;
  activity_id?: string;
  outcome?: string;
  variant?: string;
}

interface FixtureLearner {
  key: string;
  source: string;
  acquisition?: string;
  events: FixtureEvent[];
}

interface Fixture {
  asOf: string;
  cohortFrom: string;
  cohortTo: string;
  weekStart: string;
  weekEnd: string;
  learners: FixtureLearner[];
  expected: {
    funnel: {
      visit: number;
      selection: number;
      start: number;
      firstAnswer: number;
      completion: number;
      directStart: number;
      visitWithoutStart: number;
      startWithoutAnswer: number;
      attempts: number;
      cancellations: number;
      incompleteAttempts: number;
    };
    timing: {
      firstAnswerMedianSeconds: number;
      firstAnswerCount: number;
      completionWithin24h: { numerator: number; denominator: number };
      pending24h: number;
    };
    weekly: { twoDayLearners: number; weeklyCompleters: number; share: number };
    drillReturn: {
      repeatLaterDay: { numerator: number; denominator: number; pending: number };
      d1: { numerator: number; denominator: number; pending: number };
      d7: { numerator: number; denominator: number; pending: number };
    };
    siteReturnD1: { numerator: number; denominator: number; pending: number };
  };
  payloadContract: {
    requiredKinds: string[];
    attemptKinds: string[];
    forbiddenFields: string[];
  };
}

class MemoryStorage {
  data = new Map<string, string>();
  getItem(key: string): string | null { return this.data.get(key) ?? null; }
  setItem(key: string, value: string): void { this.data.set(key, String(value)); }
  removeItem(key: string): void { this.data.delete(key); }
}

const fixture = JSON.parse(
  readFileSync(new URL('../../src/tests/fixtures/growth-reporting.json', import.meta.url), 'utf8')
) as Fixture;
const three = JSON.parse(
  readFileSync(new URL('../../src/tests/fixtures/three-learner-cohort.json', import.meta.url), 'utf8')
) as { expected: { firstWeekReturn: { numerator: number; denominator: number } } };

const storage = new MemoryStorage();
const session = new MemoryStorage();

function installBrowser(pathname = '/', search = ''): void {
  storage.data.clear();
  session.data.clear();
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  Object.defineProperty(globalThis, 'sessionStorage', { value: session, configurable: true });
  Object.assign(globalThis, {
    window: {
      localStorage: storage,
      sessionStorage: session,
      location: {
        protocol: 'http:',
        hostname: 'localhost',
        origin: 'http://localhost:3000',
        pathname,
        search
      }
    }
  });
  setMeasurementPermitted(true);
}

function inRange(day: string): boolean {
  return day >= fixture.cohortFrom && day <= fixture.cohortTo && day <= fixture.asOf;
}

function localDate(event: FixtureEvent): string {
  return event.occurred_at.slice(0, 10);
}

function firstVisit(learner: FixtureLearner): FixtureEvent | undefined {
  return learner.events.filter(event => event.kind === 'visit').sort((a, b) => a.occurred_at.localeCompare(b.occurred_at))[0];
}

function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function checkFixtureHasNoForbiddenFields(): void {
  const dumped = JSON.stringify(fixture.learners);
  for (const field of fixture.payloadContract.forbiddenFields) {
    assert.equal(dumped.includes(`"${field}"`), false, field);
  }
  for (const learner of fixture.learners) {
    for (const event of learner.events) {
      assert.equal(typeof event.event_id, 'string');
      assert.equal(typeof event.kind, 'string');
      if (fixture.payloadContract.attemptKinds.includes(event.kind) && event.kind !== 'graded_practice') {
        assert.equal(typeof event.attempt_id, 'string');
      }
    }
  }
  for (const kind of fixture.payloadContract.requiredKinds) {
    assert.equal(fixture.learners.some(learner => learner.events.some(event => event.kind === kind)), true, kind);
  }
}

function checkHandCalculatedCounts(): void {
  const visitors = fixture.learners.filter(learner => {
    const visit = firstVisit(learner);
    return Boolean(visit && inRange(localDate(visit)));
  });
  const selected = visitors.filter(learner => learner.events.some(event => event.kind === 'drill_select'));
  const started = visitors.filter(learner => learner.events.some(event => event.kind === 'drill_start'));
  const answered = visitors.filter(learner => {
    const starts = new Set(learner.events.filter(event => event.kind === 'drill_start').map(event => event.attempt_id));
    return learner.events.some(event => event.kind === 'first_answer' && starts.has(event.attempt_id));
  });
  const completed = visitors.filter(learner => {
    const answers = new Set(learner.events.filter(event => event.kind === 'first_answer').map(event => event.attempt_id));
    return learner.events.some(event => event.kind === 'graded_practice' && answers.has(event.attempt_id));
  });
  const direct = visitors.filter(learner =>
    learner.events.some(event => event.kind === 'drill_start')
    && !learner.events.some(event => event.kind === 'drill_select')
  );
  assert.equal(visitors.length, fixture.expected.funnel.visit);
  assert.equal(selected.length, fixture.expected.funnel.selection);
  assert.equal(started.length, fixture.expected.funnel.start);
  assert.equal(answered.length, fixture.expected.funnel.firstAnswer);
  assert.equal(completed.length, fixture.expected.funnel.completion);
  assert.equal(direct.length, fixture.expected.funnel.directStart);
  assert.equal(visitors.length - started.length, fixture.expected.funnel.visitWithoutStart);
  assert.equal(started.length - answered.length, fixture.expected.funnel.startWithoutAnswer);
  const attempts = visitors.reduce((sum, learner) => sum + learner.events.filter(event => event.kind === 'drill_start').length, 0);
  const cancellations = visitors.reduce((sum, learner) => sum + learner.events.filter(event => event.kind === 'drill_cancel').length, 0);
  assert.equal(attempts, fixture.expected.funnel.attempts);
  assert.equal(cancellations, fixture.expected.funnel.cancellations);

  const answerSeconds = visitors.flatMap(learner => {
    const visit = firstVisit(learner);
    const answer = learner.events.filter(event => event.kind === 'first_answer').sort((a, b) => a.occurred_at.localeCompare(b.occurred_at))[0];
    if (!visit || !answer) return [];
    return [(Date.parse(answer.occurred_at) - Date.parse(visit.occurred_at)) / 1000];
  });
  assert.equal(answerSeconds.length, fixture.expected.timing.firstAnswerCount);
  assert.equal(median(answerSeconds), fixture.expected.timing.firstAnswerMedianSeconds);

  const mature24h = visitors.filter(learner => addDays(localDate(firstVisit(learner)!), 1) <= fixture.asOf);
  const pending24h = visitors.length - mature24h.length;
  const completed24h = mature24h.filter(learner => {
    const visit = firstVisit(learner)!;
    return learner.events.some(event =>
      event.kind === 'graded_practice'
      && Date.parse(event.occurred_at) - Date.parse(visit.occurred_at) <= 24 * 60 * 60 * 1000
    );
  });
  assert.equal(mature24h.length, fixture.expected.timing.completionWithin24h.denominator);
  assert.equal(completed24h.length, fixture.expected.timing.completionWithin24h.numerator);
  assert.equal(pending24h, fixture.expected.timing.pending24h);

  const weekCompleters = fixture.learners.filter(learner =>
    learner.events.some(event =>
      event.kind === 'graded_practice'
      && localDate(event) >= fixture.weekStart
      && localDate(event) <= fixture.weekEnd
    )
  );
  const twoDay = weekCompleters.filter(learner => {
    const days = new Set(
      learner.events.filter(event =>
        event.kind === 'graded_practice'
        && localDate(event) >= fixture.weekStart
        && localDate(event) <= fixture.weekEnd
      ).map(localDate)
    );
    return days.size >= 2;
  });
  assert.equal(weekCompleters.length, fixture.expected.weekly.weeklyCompleters);
  assert.equal(twoDay.length, fixture.expected.weekly.twoDayLearners);
  assert.equal(twoDay.length / weekCompleters.length, fixture.expected.weekly.share);

  const firstGrades = fixture.learners.flatMap(learner => {
    const grade = learner.events.filter(event => event.kind === 'graded_practice').sort((a, b) => a.occurred_at.localeCompare(b.occurred_at))[0];
    return grade && inRange(localDate(grade)) ? [{ learner, day: localDate(grade) }] : [];
  });
  const matureD1 = firstGrades.filter(row => addDays(row.day, 1) <= fixture.asOf);
  const pending = firstGrades.length - matureD1.length;
  const d1 = matureD1.filter(row => row.learner.events.some(event => event.kind === 'graded_practice' && localDate(event) === addDays(row.day, 1)));
  const repeat = matureD1.filter(row => row.learner.events.some(event => event.kind === 'graded_practice' && localDate(event) > row.day && localDate(event) <= fixture.asOf));
  const matureD7 = firstGrades.filter(row => addDays(row.day, 7) <= fixture.asOf);
  const d7 = matureD7.filter(row => row.learner.events.some(event => event.kind === 'graded_practice' && localDate(event) === addDays(row.day, 7)));
  assert.equal(matureD1.length, fixture.expected.drillReturn.d1.denominator);
  assert.equal(d1.length, fixture.expected.drillReturn.d1.numerator);
  assert.equal(pending, fixture.expected.drillReturn.d1.pending);
  assert.equal(repeat.length, fixture.expected.drillReturn.repeatLaterDay.numerator);
  assert.equal(d7.length, fixture.expected.drillReturn.d7.numerator);
  assert.equal(three.expected.firstWeekReturn.numerator, 2);
  assert.equal(three.expected.firstWeekReturn.denominator, 3);
}

function checkBrowserPayloadMatchesContract(): void {
  installBrowser('/');
  recordJourneyVisit(storage);
  recordHomeExposure('control', storage);
  recordDrillSelect(DrillType.FLASH_PAIRS, storage);
  const selected = beginJourneyAttempt(DrillType.FLASH_PAIRS, storage, { selection: 'explicit' });
  recordJourneyStart(storage);
  recordFirstAnswer(storage);
  recordJourneyGrade({ activityId: 'report-grade-1', drillType: DrillType.FLASH_PAIRS }, storage);
  const queued = queuedMeasurementEvents(storage);
  const kinds = new Set(queued.map(event => event.kind));
  for (const kind of ['visit', 'home_exposure', 'drill_select', 'drill_start', 'first_answer', 'graded_practice']) {
    assert.equal(kinds.has(kind as typeof queued[number]['kind']), true, kind);
  }
  const start = queued.find(event => event.kind === 'drill_start');
  const answer = queued.find(event => event.kind === 'first_answer');
  const grade = queued.find(event => event.kind === 'graded_practice');
  assert.equal(start?.attempt_id, selected.attempt_id);
  assert.equal(answer?.attempt_id, selected.attempt_id);
  assert.equal(grade?.attempt_id, selected.attempt_id);
  assert.equal(queued.find(event => event.kind === 'visit')?.entry_source, 'home');
  assert.equal(queued.find(event => event.kind === 'home_exposure')?.variant, 'control');
  const dumped = JSON.stringify(queued);
  for (const field of fixture.payloadContract.forbiddenFields) {
    assert.equal(dumped.includes(`"${field}"`), false, field);
  }
  assert.equal(storage.getItem(MEASUREMENT_QUEUE_KEY)?.includes('attempt_id'), true);

  installBrowser('/drill', '?drill=EDGE_NOTATION_DRILL&lesson=2');
  recordJourneyVisit(storage);
  recordDrillSetup(DrillType.EDGE_NOTATION_DRILL, storage);
  const direct = beginJourneyAttempt(DrillType.EDGE_NOTATION_DRILL, storage, { selection: 'automatic' });
  recordJourneyStart(storage);
  recordJourneyCancel(storage);
  const lessonQueue = queuedMeasurementEvents(storage);
  assert.equal(lessonQueue.some(event => event.kind === 'drill_setup' && event.entry_source === 'lesson'), true);
  assert.equal(lessonQueue.some(event => event.kind === 'drill_select'), false);
  assert.equal(lessonQueue.find(event => event.kind === 'drill_start')?.attempt_id, direct.attempt_id);
  assert.equal(lessonQueue.some(event => event.kind === 'drill_cancel'), true);
}

function run(): void {
  checkFixtureHasNoForbiddenFields();
  checkHandCalculatedCounts();
  checkBrowserPayloadMatchesContract();
  console.log('growth reporting tests passed');
}

run();
