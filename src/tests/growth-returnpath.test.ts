// Second practice day: truthful miss review, fallbacks, simplified progress and share privacy

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DrillType, type NotationSessionData } from '../types.js';
import { dailyDrillChoice } from '../services/drill-catalog.js';
import {
  getOrCreateDailyPlan,
  selectDailyPlan,
  type DailyPlanInput
} from '../services/daily-plan.js';
import { selectReviewSet } from '../services/review-selector.js';
import { type ReviewRecord } from '../services/review-reducer.js';
import { evaluateSkillChecks } from '../services/skill-checks.js';
import {
  GUEST_LOCAL_PROGRESS_COPY,
  chartSeriesVisible,
  collapsedSkillChecks,
  compactReviewOutcome,
  dueMissedReviews,
  returningMilestone,
  selectReturnPath
} from '../services/return-path.js';
import { resultSummaryLines } from '../services/result-summary.js';
import { buildResultCardFromNotation } from '../services/result-card.js';
import { FIRST_LEARNING_DAY_COPY, GUEST_WEEKLY_DISCLOSURE } from '../services/weekly-practice.js';
import { COACHING_SWITCH_KEY, isCoachingEnabled, setCoachingEnabled } from '../services/coaching-switch.js';

class MemoryStorage {
  data = new Map<string, string>();
  getItem(key: string): string | null { return this.data.get(key) ?? null; }
  setItem(key: string, value: string): void { this.data.set(key, String(value)); }
  removeItem(key: string): void { this.data.delete(key); }
}

const storage = new MemoryStorage();
Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });

const TODAY = '2026-06-10';
const NEXT = '2026-06-11';

function reviewRecord(overrides: Partial<ReviewRecord> = {}): ReviewRecord {
  return {
    key: overrides.key ?? 'speffz-1:edge:white|green:white',
    scheme: 'speffz-1',
    kind: 'edge',
    pieceId: 'white|green',
    askedSide: 'white',
    letter: 'p',
    nextDueDate: NEXT,
    lastReviewedAt: '2026-06-10T16:00:00.000Z',
    comfortableStreak: 0,
    lastMissAt: '2026-06-10T16:00:00.000Z',
    lastProcessedAttemptId: 'rev-1',
    lastComfortableDate: null,
    ...overrides
  };
}

function notationSet(id: string, correct = 4, localDate = TODAY): NotationSessionData {
  return {
    id,
    date: `${localDate}T16:00:00.000Z`,
    drillType: DrillType.EDGE_NOTATION_DRILL,
    attempts: Array.from({ length: 5 }, (_, index) => ({
      pieceColors: ['white', 'green'],
      correctAnswer: 'a',
      userAnswer: index < correct ? 'a' : 'p',
      isCorrect: index < correct,
      timeSeconds: 1.1
    })),
    totalPieces: 5,
    correctCount: correct,
    accuracy: correct * 20,
    averageTime: 1.1
  };
}

function emptyInput(overrides: Partial<DailyPlanInput> = {}): DailyPlanInput {
  return {
    owner: null,
    localDate: TODAY,
    progress: { started: false, completedLessons: [], lastVisitedLesson: null, lastVisitedAt: null },
    sessions: [],
    notationSessions: [],
    reviewRecords: [],
    attempts: [],
    skillEvidence: [],
    tracingResults: [],
    activities: [],
    ...overrides
  };
}

function afterMiss(localDate: string, extra: Partial<DailyPlanInput> = {}): DailyPlanInput {
  return emptyInput({
    localDate,
    progress: { started: true, completedLessons: [], lastVisitedLesson: 2, lastVisitedAt: `${TODAY}T16:00:00.000Z` },
    notationSessions: [notationSet('guest-set', 4, TODAY)],
    reviewRecords: [reviewRecord()],
    activities: [{
      version: 1,
      id: 'guest-set',
      kind: 'drill',
      drillType: DrillType.EDGE_NOTATION_DRILL,
      outcome: 'saved',
      occurredAt: `${TODAY}T16:00:00.000Z`,
      timeZone: 'America/New_York',
      isTimeZoneFallback: false,
      localDate: TODAY
    }],
    ...extra
  });
}

function checkTruthfulNextDayMissReview(): void {
  const sameDay = selectReturnPath({
    coachingEnabled: true,
    input: afterMiss(TODAY),
    plan: selectDailyPlan(afterMiss(TODAY))
  });
  assert.equal(sameDay.kind, 'plan');
  assert.equal(sameDay.missedCount, 0);
  assert.doesNotMatch(sameDay.label, /missed sticker/i);
  assert.equal(dueMissedReviews(afterMiss(TODAY).reviewRecords, TODAY).length, 0);

  const nextDay = selectReturnPath({
    coachingEnabled: true,
    input: afterMiss(NEXT),
    plan: selectDailyPlan(afterMiss(NEXT))
  });
  assert.equal(nextDay.kind, 'review');
  assert.equal(nextDay.missedCount, 1);
  assert.equal(nextDay.dueCount, 1);
  assert.equal(nextDay.minutes, 2);
  assert.equal(nextDay.href, '/drill?review=edge');
  assert.equal(nextDay.actionLabel, 'Start sticker review');
  assert.match(nextDay.label, /1 missed edge sticker/i);
  assert.doesNotMatch(nextDay.label, /eight/i);
  assert.doesNotMatch(nextDay.label, /2026-06-12/);

  const twoMisses = selectReturnPath({
    coachingEnabled: true,
    input: afterMiss(NEXT, {
      reviewRecords: [
        reviewRecord(),
        reviewRecord({
          key: 'speffz-1:edge:white|blue:white',
          pieceId: 'white|blue',
          letter: 'a'
        })
      ]
    }),
    plan: selectDailyPlan(afterMiss(NEXT))
  });
  assert.equal(twoMisses.missedCount, 2);
  assert.match(twoMisses.label, /2 missed edge stickers/i);
}

function checkFallbacksWhenEvidenceIsMissing(): void {
  const noEvidence = selectReturnPath({
    coachingEnabled: true,
    input: emptyInput({ localDate: NEXT }),
    plan: selectDailyPlan(emptyInput({ localDate: NEXT }))
  });
  assert.equal(noEvidence.kind === 'plan' || noEvidence.kind === 'sample', true);
  assert.equal(noEvidence.missedCount, 0);
  assert.doesNotMatch(noEvidence.label, /missed/i);

  const future = selectReturnPath({
    coachingEnabled: true,
    input: afterMiss(TODAY, { reviewRecords: [reviewRecord({ nextDueDate: '2026-06-14' })] }),
    plan: selectDailyPlan(afterMiss(TODAY))
  });
  assert.notEqual(future.kind, 'review');
  assert.equal(future.missedCount, 0);

  const undated = selectReturnPath({
    coachingEnabled: true,
    input: afterMiss(NEXT, { reviewRecords: [reviewRecord({ nextDueDate: null, lastMissAt: null })] }),
    plan: selectDailyPlan(afterMiss(NEXT, { reviewRecords: [] }))
  });
  assert.notEqual(undated.kind, 'review');

  const undone = selectReturnPath({
    coachingEnabled: true,
    input: afterMiss(NEXT, {
      notationSessions: [],
      reviewRecords: [],
      activities: [{
        version: 1,
        id: 'guest-set',
        kind: 'drill',
        drillType: DrillType.EDGE_NOTATION_DRILL,
        outcome: 'discarded',
        occurredAt: `${TODAY}T16:00:00.000Z`,
        timeZone: 'America/New_York',
        isTimeZoneFallback: false,
        localDate: TODAY
      }]
    }),
    plan: selectDailyPlan(afterMiss(NEXT, { notationSessions: [], reviewRecords: [] }))
  });
  assert.notEqual(undone.kind, 'review');
  assert.equal(undone.missedCount, 0);

  storage.data.clear();
  setCoachingEnabled(false, storage);
  assert.equal(isCoachingEnabled(storage), false);
  const coachingOff = selectReturnPath({
    coachingEnabled: false,
    input: afterMiss(NEXT),
    plan: selectDailyPlan(afterMiss(NEXT))
  });
  assert.equal(coachingOff.kind, 'sample');
  assert.equal(coachingOff.href, '/drill?drill=EDGE_NOTATION_DRILL&count=5');
  assert.equal(coachingOff.actionLabel, 'Start daily drill');
  setCoachingEnabled(true, storage);
  assert.equal(storage.getItem(COACHING_SWITCH_KEY), '1');
}

function checkMilestoneGuestCopyAndCollapsedDiagnostics(): void {
  assert.equal(returningMilestone({
    completedLessons: [],
    firstSolve: false,
    learningDays: 0
  }), null);
  assert.match(returningMilestone({
    completedLessons: [1, 2],
    firstSolve: false,
    learningDays: 1
  }) ?? '', /2 of 10|lesson 2/i);
  assert.doesNotMatch(returningMilestone({
    completedLessons: [1],
    firstSolve: false,
    learningDays: 1
  }) ?? '', /first blind solve complete|you solved/i);
  assert.match(returningMilestone({
    completedLessons: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    firstSolve: true,
    learningDays: 4
  }) ?? '', /first blind solve/i);

  assert.equal(GUEST_LOCAL_PROGRESS_COPY, 'Saved on this device.');
  assert.doesNotMatch(GUEST_LOCAL_PROGRESS_COPY, /sign in|register|account/i);
  assert.equal(FIRST_LEARNING_DAY_COPY, 'First learning day');
  assert.match(GUEST_WEEKLY_DISCLOSURE, /Saved on this device/);

  const emptyChecks = evaluateSkillChecks(emptyInput());
  assert.equal(collapsedSkillChecks(emptyChecks).length, 0);
  const afterSet = collapsedSkillChecks(evaluateSkillChecks(afterMiss(TODAY)));
  assert.equal(afterSet.length > 0, true);
  assert.equal(afterSet.every(check => check.started), true);
  assert.equal(afterSet.some(check => check.id === 'parity' && !check.started), false);

  assert.deepEqual(chartSeriesVisible({ pairSessions: 0, notationSessions: 1 }), {
    pairs: false,
    notation: true
  });
  assert.deepEqual(chartSeriesVisible({ pairSessions: 0, notationSessions: 0 }), {
    pairs: false,
    notation: false
  });
}

function checkDedupedResultsAndSharePrivacy(): void {
  const summary = resultSummaryLines({
    correctCount: 4,
    totalCount: 5,
    accuracy: 80,
    missedLetters: ['p'],
    drillType: DrillType.EDGE_NOTATION_DRILL,
    totalPieces: 5,
    averageTimeSeconds: 1.1,
    totalTimeSeconds: 6
  });
  const outcome = compactReviewOutcome({
    nextDueDate: NEXT,
    missedLetters: ['p']
  });
  const consolidated = resultSummaryLines({
    correctCount: 4,
    totalCount: 5,
    accuracy: 80,
    missedLetters: ['p'],
    nextDueDate: NEXT,
    drillType: DrillType.EDGE_NOTATION_DRILL,
    totalPieces: 5,
    averageTimeSeconds: 1.1,
    totalTimeSeconds: 6
  });
  assert.match(summary.join(' '), /4 \/ 5 correct/);
  assert.match(summary.join(' '), /You missed P/);
  assert.doesNotMatch(summary.join(' '), /tomorrow/i);
  assert.match(consolidated.join(' '), /Next review 2026-06-11/);
  assert.equal((consolidated.join(' ').match(/Next review/gi) ?? []).length, 1);
  assert.match(outcome, /Next review 2026-06-11/);
  assert.doesNotMatch(outcome, /4 of 5 correct|4 \/ 5/);
  assert.doesNotMatch(outcome, /Missed: P/);

  const card = buildResultCardFromNotation({
    ...notationSet('share-set'),
    notes: 'Private sentinel note'
  });
  assert.equal(card.copyText.includes('Private sentinel note'), false);
  assert.equal(card.invitationText.includes('Private sentinel note'), false);

  const review = selectReviewSet({
    catalog: [{
      key: 'speffz-1:edge:white|green:white',
      scheme: 'speffz-1',
      kind: 'edge',
      pieceId: 'white|green',
      askedSide: 'white',
      letter: 'p',
      colors: ['white', 'green']
    }],
    records: [reviewRecord({ nextDueDate: NEXT })],
    localDate: NEXT,
    seed: 'guest|2026-06-11|edge|speffz-1'
  });
  assert.equal(review.pieces.length >= 1, true);
  assert.equal(review.isMixedPractice, false);
}

function checkReuseExistingStoresAndHomeWiring(): void {
  const planUi = readFileSync(new URL('../../src/ui/daily-plan.ts', import.meta.url), 'utf8');
  const weekly = readFileSync(new URL('../../src/ui/weekly-practice.ts', import.meta.url), 'utf8');
  const charts = readFileSync(new URL('../../src/ui/chart-renderer.ts', import.meta.url), 'utf8');
  const notation = readFileSync(new URL('../../src/ui/notation-renderer.ts', import.meta.url), 'utf8');
  const home = readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../../src/app.ts', import.meta.url), 'utf8');
  const settings = home.slice(home.indexOf('id="settings-screen"'), home.indexOf('id="tutorials-screen"'));

  assert.match(planUi, /selectReturnPath/);
  assert.match(planUi, /returningMilestone/);
  assert.match(weekly, /GUEST_LOCAL_PROGRESS_COPY|Saved on this device/);
  assert.match(charts, /chartSeriesVisible|hidden/);
  assert.match(readFileSync(new URL('../../src/services/result-summary.ts', import.meta.url), 'utf8'), /compactReviewOutcome/);
  assert.doesNotMatch(notation, /textContent = compactReviewOutcome/);
  assert.match(app, /startRecommendedPractice/);
  assert.match(settings, /id="mail-pref-reminder"/);
  assert.doesNotMatch(home, /id="return-path-habit"|id="social-network"/);
  assert.match(home, /id="home-course"/);
  assert.match(home, /id="weekly-practice"/);
  assert.equal(dailyDrillChoice([{
    id: 'review-edge',
    kind: 'review',
    label: 'Review eight edge stickers',
    minutes: 2,
    href: '/drill?review=edge',
    reason: 'One sticker is due today.',
    status: 'pending'
  }]).href, '/drill?review=edge');

  storage.data.clear();
  const created = getOrCreateDailyPlan(afterMiss(NEXT), storage);
  assert.equal(created.steps.some(step => step.kind === 'review'), true);
}

checkTruthfulNextDayMissReview();
checkFallbacksWhenEvidenceIsMissing();
checkMilestoneGuestCopyAndCollapsedDiagnostics();
checkDedupedResultsAndSharePrivacy();
checkReuseExistingStoresAndHomeWiring();
console.log('Growth returnpath tests passed');
