// Dedicated blindfold-solve activity: routing, optional timing/comment, privacy, milestone rules

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DrillType } from '../types.js';
import {
  BLINDFOLD_SOLVE_ACTIVITY,
  BLINDFOLD_SOLVE_HREF,
  MAX_ATTEMPT_COMMENT,
  MAX_ATTEMPT_SECONDS,
  comparableTimedAttempts,
  displayAttemptComment,
  isBlindfoldSolveActivity,
  parseAttemptComment,
  parseAttemptSeconds,
  shouldOfferHomeSolveEntry
} from '../services/attempt-journal.js';
import {
  claimGuestJournal,
  editAttempt,
  readAttempts,
  recordAttempt
} from '../storage/attempt-journal-local.js';
import { findFirstSolve, recordFirstSolve } from '../storage/practice-activity-local.js';
import { selectDailyPlan } from '../services/daily-plan.js';
import {
  enqueueMeasurementEvent,
  queuedMeasurementEvents,
  recordAttemptMeasurement
} from '../services/measurement.js';
import { learningDatesFromEvidence } from '../services/weekly-practice.js';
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

const evening = new Date('2026-06-10T03:30:00.000Z');
const zone = { timeZone: 'America/New_York', isFallback: false };

function log(owner: string | null, overrides: Record<string, unknown> = {}) {
  return recordAttempt(owner, {
    mode: 'independent',
    outcome: 'unsuccessful',
    symptom: 'lost-memo',
    ...overrides
  } as never, { now: evening, zone }, storage);
}

function checkActivityRouteAndHomePolicy(): void {
  assert.equal(BLINDFOLD_SOLVE_ACTIVITY, 'blindfold-solve');
  assert.equal(BLINDFOLD_SOLVE_HREF, '/drill?activity=blindfold-solve');
  assert.equal(isBlindfoldSolveActivity('?activity=blindfold-solve'), true);
  assert.equal(isBlindfoldSolveActivity('?drill=FLASH_PAIRS'), false);
  assert.equal(isBlindfoldSolveActivity('?activity=blindfold-solve&drill=FLASH_PAIRS'), true);
  assert.equal(isBlindfoldSolveActivity(''), false);

  assert.equal(shouldOfferHomeSolveEntry({
    lastVisitedLesson: null,
    completedLessons: [],
    hasSolveHistory: false,
    planRecommendsActivity: false
  }), false, 'new users do not get a homepage form or invite');
  assert.equal(shouldOfferHomeSolveEntry({
    lastVisitedLesson: 5,
    completedLessons: [1, 2, 3, 4],
    hasSolveHistory: false,
    planRecommendsActivity: false
  }), false);
  assert.equal(shouldOfferHomeSolveEntry({
    lastVisitedLesson: 6,
    completedLessons: [1, 2, 3, 4, 5],
    hasSolveHistory: false,
    planRecommendsActivity: false
  }), true);
  assert.equal(shouldOfferHomeSolveEntry({
    lastVisitedLesson: 2,
    completedLessons: [1],
    hasSolveHistory: true,
    planRecommendsActivity: false
  }), true);
  assert.equal(shouldOfferHomeSolveEntry({
    lastVisitedLesson: 1,
    completedLessons: [],
    hasSolveHistory: false,
    planRecommendsActivity: true
  }), true);
}

function checkOptionalTimesAndComments(): void {
  assert.equal(MAX_ATTEMPT_SECONDS, 86400);
  assert.equal(MAX_ATTEMPT_COMMENT, 500);
  assert.deepEqual(parseAttemptSeconds(''), { ok: true, value: null });
  assert.deepEqual(parseAttemptSeconds(null), { ok: true, value: null });
  assert.deepEqual(parseAttemptSeconds(0), { ok: true, value: 0 });
  assert.deepEqual(parseAttemptSeconds('12.5'), { ok: true, value: 12.5 });
  assert.deepEqual(parseAttemptSeconds(86400), { ok: true, value: 86400 });
  assert.equal(parseAttemptSeconds(-1).ok, false);
  assert.equal(parseAttemptSeconds(86401).ok, false);
  assert.equal(parseAttemptSeconds(Number.NaN).ok, false);
  assert.equal(parseAttemptSeconds(Number.POSITIVE_INFINITY).ok, false);
  assert.equal(parseAttemptSeconds('abc').ok, false);

  assert.deepEqual(parseAttemptComment(''), { ok: true, value: null });
  assert.deepEqual(parseAttemptComment('  lost the first pair  '), { ok: true, value: 'lost the first pair' });
  assert.equal(parseAttemptComment('x'.repeat(501)).ok, false);
  assert.equal(displayAttemptComment('<img src=x onerror=alert(1)>'), '<img src=x onerror=alert(1)>');
}

function checkStoreRoundTripOmissionAndClear(): void {
  storage.data.clear();
  const legacy = {
    version: 1,
    guestKey: 'guestlegacy01',
    attempts: [{
      attempt: {
        version: 1,
        id: 'legacy-1',
        mode: 'independent',
        outcome: 'unsuccessful',
        symptom: 'unsure',
        recoveryStatus: 'open',
        recovery: null,
        deleted: false,
        occurredAt: evening.toISOString(),
        timeZone: zone.timeZone,
        isTimeZoneFallback: false,
        localDate: '2026-06-09'
      },
      sync: 'local',
      guestKey: 'guestlegacy01'
    }],
    evidence: [],
    consistencyOptIn: false
  };
  storage.setItem('bld_attempt_journal_v1', JSON.stringify(legacy));
  const restored = readAttempts(null, storage)[0];
  assert.equal(restored?.id, 'legacy-1');
  assert.equal(restored?.memoSeconds ?? null, null);
  assert.equal(restored?.executionSeconds ?? null, null);
  assert.equal(restored?.comment ?? null, null);
  assert.equal(restored?.localDate, '2026-06-09');

  const timed = log(null, {
    id: 'timed-1',
    outcome: 'solved',
    symptom: null,
    memoSeconds: 0,
    executionSeconds: 90,
    comment: 'Held the story'
  });
  assert.equal(timed.attempt.memoSeconds, 0);
  assert.equal(timed.attempt.executionSeconds, 90);
  assert.equal(timed.attempt.comment, 'Held the story');
  assert.equal(timed.attempt.localDate, '2026-06-09');

  const edited = editAttempt(null, 'timed-1', { outcome: 'solved', symptom: null }, storage);
  assert.equal(edited?.memoSeconds, 0, 'omitted metadata stays on an unrelated edit');
  assert.equal(edited?.executionSeconds, 90);
  assert.equal(edited?.comment, 'Held the story');
  assert.equal(edited?.occurredAt, timed.attempt.occurredAt);
  assert.equal(edited?.localDate, '2026-06-09');

  const cleared = editAttempt(null, 'timed-1', {
    memoSeconds: null,
    executionSeconds: null,
    comment: null
  }, storage);
  assert.equal(cleared?.memoSeconds, null);
  assert.equal(cleared?.executionSeconds, null);
  assert.equal(cleared?.comment, null);
}

function checkMilestoneAndComparableTimes(): void {
  storage.data.clear();
  log(null, { id: 'guided-ok', mode: 'guided', outcome: 'solved', symptom: null, memoSeconds: 10, executionSeconds: 20 });
  log(null, { id: 'eyes-ok', mode: 'eyes-open', outcome: 'solved', symptom: null });
  log(null, { id: 'almost', mode: 'independent', outcome: 'almost-solved', symptom: 'unsure' });
  assert.equal(findFirstSolve(null, storage), null, 'guided, eyes-open and almost-solved attempts are not a first solve');

  const first = log(null, { id: 'indep-ok', outcome: 'solved', symptom: null, memoSeconds: 40, executionSeconds: 80 });
  assert.equal(findFirstSolve(null, storage)?.activity.kind, 'solve');
  assert.equal(readAttempts(null, storage).some(row => row.id === 'guided-ok'), true);
  const later = log(null, {
    id: 'indep-later',
    outcome: 'solved',
    symptom: null,
    memoSeconds: 30,
    executionSeconds: 70,
    occurredAt: '2026-06-11T16:00:00.000Z'
  });
  const untimed = log(null, { id: 'indep-untimed', outcome: 'solved', symptom: null, occurredAt: '2026-06-12T16:00:00.000Z' });
  const comparable = comparableTimedAttempts(readAttempts(null, storage, { includeAll: true }));
  assert.deepEqual(comparable.map(row => row.id).sort(), ['indep-later', 'indep-ok']);
  assert.equal(comparable.some(row => row.id === untimed.attempt.id), false);
  assert.equal(first.attempt.outcome, 'solved');
  assert.equal(later.attempt.memoSeconds, 30);

  storage.data.clear();
  recordFirstSolve(null, 'lesson-9', storage);
  log(null, { id: 'later-journal', outcome: 'solved', symptom: null });
  const milestone = findFirstSolve(null, storage)?.activity;
  assert.equal(milestone?.kind === 'solve' && milestone.source, 'lesson-9');
}

function checkImportKeepsPrivateFields(): void {
  storage.data.clear();
  writeActiveAccountId('learner-a');
  log(null, { id: 'guest-timed', memoSeconds: 11, executionSeconds: 22, comment: 'guest comment' });
  assert.equal(claimGuestJournal('learner-a', storage), 1);
  const imported = readAttempts('learner-a', storage)[0];
  assert.equal(imported?.memoSeconds, 11);
  assert.equal(imported?.executionSeconds, 22);
  assert.equal(imported?.comment, 'guest comment');
  assert.equal(claimGuestJournal('learner-b', storage), 0);
  assert.equal(readAttempts('learner-b', storage).length, 0);
}

function checkPlanLinksToTheActivity(): void {
  const plan = selectDailyPlan({
    owner: null,
    localDate: '2026-06-10',
    progress: { started: true, completedLessons: [1, 2, 3, 4, 5, 6, 7, 8], lastVisitedLesson: 9, lastVisitedAt: evening.toISOString() },
    sessions: [],
    notationSessions: [],
    reviewRecords: [],
    attempts: [],
    skillEvidence: [],
    tracingResults: [],
    activities: []
  });
  const journal = plan.steps.find(step => step.kind === 'journal');
  assert.ok(journal, 'lessons 9–10 still recommend logging an attempt');
  assert.equal(journal?.href, BLINDFOLD_SOLVE_HREF);
  assert.ok(plan.steps.every(step => step.href !== BLINDFOLD_SOLVE_HREF || step.kind === 'journal'));
}

function checkPrivacyAndNoGrade(): void {
  storage.data.clear();
  const recorded = log(null, {
    id: 'private-1',
    memoSeconds: 15,
    executionSeconds: 25,
    comment: 'secret solve note'
  });
  recordAttemptMeasurement(recorded.attempt, null, storage, { firstAttempt: true });
  enqueueMeasurementEvent({
    version: 1,
    event_id: 'leak-1',
    kind: 'journal',
    learner_key: 'guestbrowser01',
    occurred_at: evening.toISOString(),
    time_zone: zone.timeZone,
    is_time_zone_fallback: false,
    local_date: '2026-06-09',
    source_category: 'guest',
    activity_id: 'private-1',
    comment: 'secret solve note',
    memoSeconds: 15,
    executionSeconds: 25
  } as never, storage);
  const queued = queuedMeasurementEvents(storage);
  for (const event of queued) {
    assert.equal('comment' in event, false);
    assert.equal('memoSeconds' in event, false);
    assert.equal('executionSeconds' in event, false);
    assert.equal('memo_seconds' in event, false);
  }
  const dates = learningDatesFromEvidence({
    activities: [],
    sessions: [],
    attempts: readAttempts(null, storage, { includeAll: true }),
    skillEvidence: []
  });
  assert.ok(dates.includes('2026-06-09'));
  assert.equal((Object.values(DrillType) as string[]).includes('blindfold-solve'), false);
}

function checkUiRelocationContract(): void {
  const html = readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../../src/app.ts', import.meta.url), 'utf8');
  const lesson = readFileSync(new URL('../../src/ui/lesson.ts', import.meta.url), 'utf8');
  const journal = readFileSync(new URL('../../src/ui/attempt-journal.ts', import.meta.url), 'utf8');
  const privacy = readFileSync(new URL('../../public/privacy.html', import.meta.url), 'utf8');
  assert.match(html, /Blindfold Solve Practice|blindfold-solve/);
  assert.match(html, /attempt-journal-stats|History/);
  assert.match(app, /isBlindfoldSolveActivity|activity=blindfold-solve|BLINDFOLD_SOLVE/);
  assert.match(lesson, /blindfold-solve|BLINDFOLD_SOLVE_HREF/);
  assert.match(journal, /Log a solve attempt/);
  assert.doesNotMatch(journal, /append\(section\)[\s\S]*attempt-journal/, 'fallback mounting cannot recreate a homepage form');
  assert.match(privacy, /comment|duration|timing/i);
  assert.equal(Object.values(DrillType).includes('blindfold-solve' as never), false);
}

const checks = [
  checkActivityRouteAndHomePolicy,
  checkOptionalTimesAndComments,
  checkStoreRoundTripOmissionAndClear,
  checkMilestoneAndComparableTimes,
  checkImportKeepsPrivateFields,
  checkPlanLinksToTheActivity,
  checkPrivacyAndNoGrade,
  checkUiRelocationContract
];

let failed = 0;
for (const check of checks) {
  try {
    check();
    console.log('ok', check.name);
  } catch (error) {
    failed += 1;
    console.error('not ok', check.name);
    console.error(error);
  }
}
if (failed) {
  console.error(`${failed} failed`);
  process.exit(1);
}
console.log(`${checks.length} passed`);
