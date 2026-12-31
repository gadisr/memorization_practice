// Daily plan selection, six skill checks, counts, skip, resume, switch and paged history

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DrillType, type NotationSessionData, type SessionData } from '../types.js';
import { collectPagedRecords } from '../services/session-paging.js';
import { recoveryFor } from '../services/attempt-journal.js';
import { recommendNextAction } from '../services/notation-recommendation.js';
import { getContinueLesson, getHomeStartCta, START_LEARNING_LABEL } from '../services/learning-path.js';
import { validatedDrillCount } from '../services/drill-count.js';
import { evaluateSkillChecks, historySkillStatus, skillStatusLabel } from '../services/skill-checks.js';
import {
  PLAN_MAX_STEPS,
  PLAN_VERSION,
  applyActivityToPlan,
  applyPlanProgress,
  completePlanStep,
  getOrCreateDailyPlan,
  hasCoachHistory,
  isPlanComplete,
  prioritizeLoggedFailure,
  matchPlanStep,
  previewTomorrow,
  selectDailyPlan,
  skipPlanStep,
  twoMinutePlan
} from '../services/daily-plan.js';
import {
  COACHING_SWITCH_KEY,
  isCoachingEnabled,
  setCoachingEnabled
} from '../services/coaching-switch.js';
import {
  claimGuestPlan,
  readDailyPlan,
  writeDailyPlan
} from '../storage/daily-plan-local.js';
import { recordTracingResult, readTracingResults } from '../storage/tracing-evidence-local.js';
import {
  queuedMeasurementEvents,
  recordPlanMeasurement
} from '../services/measurement.js';
import { writeActiveAccountId } from '../storage/course-progress-local.js';

const fixture = JSON.parse(
  readFileSync(new URL('../../src/tests/fixtures/coach-plan.json', import.meta.url), 'utf8')
) as {
  today: string;
  zone: string;
  owner: string;
  letters: { neededAnswers: number; accuracy: number; distinctStickers: number };
};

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

const evening = new Date('2026-06-10T16:00:00.000Z');
const zone = { timeZone: fixture.zone, isFallback: false };

function notationAnswers(kind: 'edge' | 'corner', count: number, correct: number, distinct: number): NotationSessionData {
  const attempts = Array.from({ length: count }, (_, index) => {
    const sticker = index % distinct;
    const colors = kind === 'edge'
      ? [`c${sticker}`, `d${sticker}`]
      : [`c${sticker}`, `d${sticker}`, `e${sticker}`];
    return {
      pieceColors: colors,
      correctAnswer: 'a',
      userAnswer: index < correct ? 'a' : 'b',
      isCorrect: index < correct,
      timeSeconds: 1.1
    };
  });
  return {
    id: `${kind}-${count}-${correct}-${distinct}`,
    date: '2026-06-09T16:00:00.000Z',
    drillType: kind === 'edge' ? DrillType.EDGE_NOTATION_DRILL : DrillType.CORNER_NOTATION_DRILL,
    attempts,
    totalPieces: count,
    correctCount: correct,
    accuracy: (correct / count) * 100,
    averageTime: 1.1
  };
}

function pairSession(id: string, accuracy: number, pairCount = 6, drillType = DrillType.FLASH_PAIRS): SessionData {
  return {
    id,
    date: `2026-06-09T16:00:00.000Z`,
    drillType,
    pairCount,
    pairs: Array.from({ length: pairCount }, (_, index) => ({ pair: 'AB', displayOrder: index })),
    timings: Array.from({ length: pairCount }, () => 2),
    averageTime: 2,
    recallAccuracy: accuracy
  };
}

function emptyProgress() {
  return { started: false, completedLessons: [] as number[], lastVisitedLesson: null, lastVisitedAt: null };
}

function baseInput(overrides: Record<string, unknown> = {}) {
  return {
    owner: fixture.owner,
    localDate: fixture.today,
    now: evening,
    zone,
    progress: emptyProgress(),
    sessions: [] as SessionData[],
    notationSessions: [] as NotationSessionData[],
    reviewRecords: [],
    attempts: [],
    skillEvidence: [],
    tracingResults: [],
    activities: [],
    budget: 'standard' as const,
    ...overrides
  };
}

function checkCountsAndLearningPath(): void {
  assert.equal(validatedDrillCount(DrillType.EDGE_NOTATION_DRILL, '5'), 5);
  assert.equal(validatedDrillCount(DrillType.CORNER_NOTATION_DRILL, '8'), 8);
  assert.equal(validatedDrillCount(DrillType.EDGE_NOTATION_DRILL, '24'), 24);
  assert.equal(validatedDrillCount(DrillType.EDGE_NOTATION_DRILL, '0'), 24);
  assert.equal(validatedDrillCount(DrillType.EDGE_NOTATION_DRILL, '99'), 24);
  assert.equal(validatedDrillCount(DrillType.FLASH_PAIRS, '4'), 4);
  assert.equal(validatedDrillCount(DrillType.FLASH_PAIRS, '6'), 6);
  assert.equal(validatedDrillCount(DrillType.FLASH_PAIRS, '0'), 8);
  assert.equal(validatedDrillCount(DrillType.FLASH_PAIRS, '80'), 8);
  assert.equal(validatedDrillCount(DrillType.EDGE_MEMORIZATION, '6'), 6);
  assert.equal(getHomeStartCta(0, 0, emptyProgress()).label, START_LEARNING_LABEL);
  assert.equal(getContinueLesson({ started: true, completedLessons: [1], lastVisitedLesson: 2, lastVisitedAt: null })?.number, 2);
  const review = recommendNextAction(10, 24, DrillType.EDGE_NOTATION_DRILL);
  assert.equal(review.action, 'review');
}

function checkUnknownSkillsStayHonest(): void {
  const checks = evaluateSkillChecks(baseInput());
  assert.equal(checks.length, 6);
  assert.deepEqual(checks.map(check => check.id), [
    'letters', 'edge-tracing', 'corner-tracing', 'memorization', 'execution', 'parity'
  ]);
  for (const check of checks) {
    assert.equal(check.status, 'unknown');
    assert.equal(historySkillStatus(check), 'Not started');
    assert.equal(skillStatusLabel(check), 'Try this next');
    assert.equal(check.percentClaim, null);
    assert.match(check.missing, /coverage|evidence|answers|traces|confirm/i);
  }
}

function checkMetSkillsUseEvidence(): void {
  storage.data.clear();
  const edge = notationAnswers('edge', fixture.letters.neededAnswers, 48, 24);
  const corner = notationAnswers('corner', fixture.letters.neededAnswers, 47, 24);
  recordTracingResult(null, {
    id: 'trace-e-1', drillType: DrillType.EDGE_TRACING_DRILL, scramble: "R U R'", isCorrect: true, isCorrection: false
  }, { now: evening, zone }, storage);
  recordTracingResult(null, {
    id: 'trace-e-2', drillType: DrillType.EDGE_TRACING_DRILL, scramble: "F U F'", isCorrect: true, isCorrection: false
  }, { now: evening, zone }, storage);
  recordTracingResult(null, {
    id: 'trace-e-3', drillType: DrillType.EDGE_TRACING_DRILL, scramble: "L U L'", isCorrect: true, isCorrection: false
  }, { now: evening, zone }, storage);
  recordTracingResult(null, {
    id: 'trace-c-1', drillType: DrillType.CORNER_TRACING_DRILL, scramble: "R U R'", isCorrect: true, isCorrection: false
  }, { now: evening, zone }, storage);
  recordTracingResult(null, {
    id: 'trace-c-2', drillType: DrillType.CORNER_TRACING_DRILL, scramble: "F U F'", isCorrect: true, isCorrection: false
  }, { now: evening, zone }, storage);
  recordTracingResult(null, {
    id: 'trace-c-3', drillType: DrillType.CORNER_TRACING_DRILL, scramble: "D U D'", isCorrect: true, isCorrection: false
  }, { now: evening, zone }, storage);

  const checks = evaluateSkillChecks(baseInput({
    notationSessions: [edge, corner],
    sessions: [pairSession('memo-6', 100, 6)],
    tracingResults: readTracingResults(null, storage),
    skillEvidence: [
      { kind: 'execution-edges', confirmed: true },
      { kind: 'execution-corners', confirmed: true },
      { kind: 'parity-odd', confirmed: true },
      { kind: 'parity-even', confirmed: true },
      { kind: 'parity-practice', confirmed: true }
    ]
  }));
  const byId = Object.fromEntries(checks.map(check => [check.id, check]));
  assert.equal(historySkillStatus(byId.letters), 'Goal met');
  assert.equal(historySkillStatus(byId.execution), 'Self-confirmed');
  assert.equal(byId.execution.progress, '2/2 memos confirmed');
  assert.equal(byId.parity.progress, '3/3 checks confirmed');
  assert.match(byId['edge-tracing'].progress, /3 distinct correct/);
  assert.equal(byId.letters.status, 'met');
  assert.equal(byId.letters.source, 'graded');
  assert.equal(byId['edge-tracing'].status, 'met');
  assert.equal(byId['corner-tracing'].status, 'met');
  assert.equal(byId.memorization.status, 'met');
  assert.equal(byId.execution.status, 'met');
  assert.equal(byId.execution.source, 'self-confirmed');
  assert.equal(byId.parity.status, 'met');
  assert.equal(byId.parity.source, 'self-confirmed');
  assert.equal(byId.letters.percentClaim, null);
}

function checkSparseLettersStayUnknown(): void {
  const checks = evaluateSkillChecks(baseInput({
    notationSessions: [notationAnswers('edge', 10, 10, 10)]
  }));
  const letters = checks.find(check => check.id === 'letters');
  assert.equal(letters?.status, 'unknown');
  assert.equal(historySkillStatus(letters!), 'In progress');
  assert.equal(letters?.progress, 'Edges 10/48 · Corners 0/48');
  const short = evaluateSkillChecks(baseInput({sessions: [pairSession('short', 100, 4)]}));
  assert.equal(historySkillStatus(short.find(check => check.id === 'memorization')!), 'In progress');
  assert.equal(skillStatusLabel(letters!), 'Try this next');
}

function checkPlanUsesJournalReviewAndCourse(): void {
  const empty = selectDailyPlan(baseInput());
  assert.equal(empty.steps[0]?.href.includes('intro.html') || empty.steps[0]?.count === 5, true);
  assert.equal(empty.steps.some(step => step.drillType === DrillType.LETTER_EXECUTION), false);
  assert.equal(empty.steps.some(step => step.drillType === DrillType.BLIND_SEQUENCE), false);
  assert.ok(empty.steps.length <= PLAN_MAX_STEPS);
  assert.equal(empty.version, PLAN_VERSION);

  const recovery = recoveryFor({ mode: 'independent', outcome: 'unsuccessful', symptom: 'lost-memo' });
  const withMiss = selectDailyPlan(baseInput({
    attempts: [{
      id: 'miss-1',
      mode: 'independent',
      outcome: 'unsuccessful',
      symptom: 'lost-memo',
      recoveryStatus: 'open',
      deleted: false,
      occurredAt: evening.toISOString(),
      localDate: fixture.today,
      recovery
    }],
    progress: { started: true, completedLessons: [1, 2], lastVisitedLesson: 3, lastVisitedAt: evening.toISOString() },
    reviewRecords: [{
      key: 'speffz-1:edge:white|blue:white',
      scheme: 'speffz-1',
      kind: 'edge',
      pieceId: 'white|blue',
      askedSide: 'white',
      letter: 'a',
      nextDueDate: fixture.today,
      lastReviewedAt: '2026-06-09T16:00:00.000Z',
      comfortableStreak: 0,
      lastMissAt: '2026-06-09T16:00:00.000Z',
      lastProcessedAttemptId: 'rev-1'
    }]
  }));
  assert.match(withMiss.reason, /memo|story|recall/i);
  assert.match(withMiss.steps[0]?.label ?? '', /story|recall|Lesson 5/i);
  assert.ok(withMiss.steps.some(step => /review/i.test(step.label) || step.kind === 'review'));
  assert.equal(withMiss.steps.filter((step, index, all) => all.findIndex(other => other.id === step.id) !== index).length, 0);
  assert.ok(withMiss.minutes >= 5 && withMiss.minutes <= 8);
}

function checkWeakSkillNeedsTwoSets(): void {
  const oneWeak = selectDailyPlan(baseInput({
    progress: { started: true, completedLessons: [1, 2, 3, 4], lastVisitedLesson: 5, lastVisitedAt: evening.toISOString() },
    sessions: [pairSession('weak-1', 40, 8)]
  }));
  assert.equal(oneWeak.steps.some(step => step.reason.includes('weakest')), false);

  const twoWeak = selectDailyPlan(baseInput({
    progress: { started: true, completedLessons: [1, 2, 3, 4], lastVisitedLesson: 5, lastVisitedAt: evening.toISOString() },
    sessions: [pairSession('weak-1', 40, 8), pairSession('weak-2', 50, 8)],
    notationSessions: [
      notationAnswers('edge', 24, 24, 24),
      notationAnswers('edge', 24, 23, 24)
    ]
  }));
  assert.equal(twoWeak.steps.some(step => step.drillType === DrillType.FLASH_PAIRS || /pair|recall/i.test(step.label)), true);
}

function checkSkipResumeAndPartial(): void {
  storage.data.clear();
  const created = getOrCreateDailyPlan(baseInput({
    progress: { started: true, completedLessons: [1], lastVisitedLesson: 2, lastVisitedAt: evening.toISOString() },
    notationSessions: [notationAnswers('edge', 5, 4, 5)]
  }), storage);
  writeDailyPlan(fixture.owner, created, storage);
  const again = getOrCreateDailyPlan(baseInput({
    progress: { started: true, completedLessons: [1, 2, 3], lastVisitedLesson: 4, lastVisitedAt: evening.toISOString() },
    notationSessions: [notationAnswers('edge', 24, 24, 24)]
  }), storage);
  assert.equal(again.planId, created.planId);
  assert.deepEqual(again.steps.map(step => step.id), created.steps.map(step => step.id));

  const skipped = skipPlanStep(created, created.steps[0].id);
  assert.equal(skipped.steps[0].status, 'skipped');
  assert.equal(isPlanComplete(skipped), false);
  const finishedFirst = completePlanStep(created, created.steps[0].id, 'grade-keep');
  const nextPending = finishedFirst.steps.find(step => step.status === 'pending');
  assert.ok(nextPending);
  const skippedAfterCompletion = skipPlanStep(finishedFirst, nextPending.id);
  assert.equal(skippedAfterCompletion.steps.some(step => step.status === 'completed'), true);
  assert.equal(skippedAfterCompletion.steps.some(step => step.status === 'skipped'), true);
  assert.equal(isPlanComplete(skippedAfterCompletion), false);
  const allCompleted = created.steps.reduce(
    (plan, step) => completePlanStep(plan, step.id, `done-${step.id}`),
    created
  );
  assert.equal(isPlanComplete(allCompleted), true);

  const afterGrade = selectDailyPlan(baseInput({
    activities: [{
      version: 1,
      id: 'grade-1',
      kind: 'drill',
      drillType: DrillType.EDGE_NOTATION_DRILL,
      outcome: 'graded',
      occurredAt: evening.toISOString(),
      timeZone: fixture.zone,
      isTimeZoneFallback: false,
      localDate: fixture.today
    }]
  }));
  assert.equal(afterGrade.steps[0]?.drillType, DrillType.EDGE_NOTATION_DRILL);
  const snapped = applyActivityToPlan(null, baseInput({
    activities: [{
      version: 1,
      id: 'grade-1',
      kind: 'drill',
      drillType: DrillType.EDGE_NOTATION_DRILL,
      outcome: 'graded',
      occurredAt: evening.toISOString(),
      timeZone: fixture.zone,
      isTimeZoneFallback: false,
      localDate: fixture.today
    }]
  }), { id: 'grade-1', drillType: DrillType.EDGE_NOTATION_DRILL, kind: 'drill' });
  assert.equal(snapped.steps.every(step => step.status === 'pending'), true);
  assert.equal(isPlanComplete(snapped), false);
  const firstVisit = selectDailyPlan(baseInput());
  assert.equal(matchPlanStep(firstVisit, { drillType: DrillType.EDGE_NOTATION_DRILL, kind: 'drill' }), undefined);
  const followed = applyActivityToPlan(afterGrade, baseInput(), {
    id: 'grade-2',
    drillType: DrillType.EDGE_NOTATION_DRILL,
    kind: 'drill'
  });
  assert.equal(followed.steps[0]?.status, 'completed');
  const allSkipped = created.steps.reduce((plan, step) => skipPlanStep(plan, step.id), created);
  assert.equal(isPlanComplete(allSkipped), false);
  assert.equal(allSkipped.skippedAll, true);

  const first = completePlanStep(created, created.steps[0].id, 'activity-1');
  const replay = completePlanStep(first, created.steps[0].id, 'activity-1');
  assert.equal(replay.steps[0].activityId, 'activity-1');
  assert.equal(replay.steps.filter(step => step.status === 'completed').length, 1);
  const partial = applyPlanProgress(created, first);
  assert.equal(partial.steps[0].status, 'completed');
  assert.equal(isPlanComplete(partial), false);
  assert.equal(readDailyPlan(fixture.owner, fixture.today, storage)?.planId, created.planId);

  const completed = completePlanStep(created, created.steps[0].id, 'activity-keep');
  const recovery = recoveryFor({ mode: 'independent', outcome: 'unsuccessful', symptom: 'lost-memo' });
  const withMiss = prioritizeLoggedFailure(completed, [{
    id: 'miss-later',
    mode: 'independent',
    outcome: 'unsuccessful',
    symptom: 'lost-memo',
    recoveryStatus: 'open',
    deleted: false,
    occurredAt: evening.toISOString(),
    localDate: fixture.today,
    recovery
  }]);
  assert.equal(withMiss.steps[0]?.status, 'completed');
  assert.equal(withMiss.steps[0]?.activityId, 'activity-keep');
  assert.match(withMiss.steps[1]?.label ?? '', /story|recall|Lesson 5/i);
  assert.ok(withMiss.steps.length <= PLAN_MAX_STEPS);
  writeDailyPlan(fixture.owner, created, storage);
  const reused = getOrCreateDailyPlan(baseInput({
    progress: { started: true, completedLessons: [1], lastVisitedLesson: 2, lastVisitedAt: evening.toISOString() },
    notationSessions: [notationAnswers('edge', 5, 4, 5)],
    attempts: [{
      id: 'miss-later',
      mode: 'independent',
      outcome: 'unsuccessful',
      symptom: 'lost-memo',
      recoveryStatus: 'open',
      deleted: false,
      occurredAt: evening.toISOString(),
      localDate: fixture.today,
      recovery
    }]
  }), storage);
  assert.equal(reused.planId, created.planId);
  assert.match(reused.steps[0]?.label ?? '', /story|recall|Lesson 5/i);
}

function checkTwoMinuteAndTomorrow(): void {
  const short = twoMinutePlan(baseInput({
    reviewRecords: [{
      key: 'speffz-1:edge:white|blue:white',
      scheme: 'speffz-1',
      kind: 'edge',
      pieceId: 'white|blue',
      askedSide: 'white',
      letter: 'a',
      nextDueDate: fixture.today,
      lastReviewedAt: '2026-06-09T16:00:00.000Z',
      comfortableStreak: 0,
      lastMissAt: '2026-06-09T16:00:00.000Z',
      lastProcessedAttemptId: 'rev-1'
    }]
  }));
  assert.equal(short.budget, 'short');
  assert.ok(short.minutes <= 2);
  assert.ok(short.steps.length >= 1);
  assert.ok(short.steps.every(step => step.drillType !== DrillType.LETTER_EXECUTION));

  const preview = previewTomorrow(baseInput({
    reviewRecords: [{
      key: 'speffz-1:edge:white|blue:white',
      scheme: 'speffz-1',
      kind: 'edge',
      pieceId: 'white|blue',
      askedSide: 'white',
      letter: 'M',
      nextDueDate: '2026-06-11',
      lastReviewedAt: evening.toISOString(),
      comfortableStreak: 1,
      lastMissAt: null,
      lastProcessedAttemptId: 'rev-2'
    }],
    attempts: [{
      id: 'saved-1',
      mode: 'independent',
      outcome: 'unsuccessful',
      symptom: 'lost-trace',
      recoveryStatus: 'saved-for-tomorrow',
      deleted: false,
      occurredAt: evening.toISOString(),
      localDate: fixture.today
    }]
  }));
  assert.match(preview, /trace|tomorrow|due/i);
  assert.equal(/guarantee|will be 100|definitely solved/i.test(preview), false);
  const emptyPreview = previewTomorrow(baseInput());
  assert.match(emptyPreview, /today|finish|history/i);
  assert.equal(/due on 2026-06-12/.test(emptyPreview), false);
}

function checkOfflineShellKeepsTheSavedPlan(): void {
  const worker = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');
  assert.match(worker, /offline-app\.js/);
  assert.match(worker, /dist\/app\.js/);
  const home = readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8');
  assert.match(home, /offline-app\.js/);
  const planUi = readFileSync(new URL('../../src/ui/daily-plan.ts', import.meta.url), 'utf8');
  assert.match(planUi, /visiblePlacement/);
  assert.match(planUi, /placementOwnsActionIds/);
  storage.data.clear();
  const guestPlan = getOrCreateDailyPlan(baseInput({ owner: null }), storage);
  writeDailyPlan(null, guestPlan, storage);
  assert.equal(readDailyPlan(null, fixture.today, storage)?.planId, guestPlan.planId);
}

function checkSwitchEventsAndAccounts(): void {
  storage.data.clear();
  assert.equal(isCoachingEnabled(storage), true);
  setCoachingEnabled(false, storage);
  assert.equal(storage.getItem(COACHING_SWITCH_KEY), '0');
  assert.equal(isCoachingEnabled(storage), false);
  setCoachingEnabled(true, storage);
  assert.equal(isCoachingEnabled(storage), true);
  assert.equal(storage.getItem('bld_mail_opt_in'), null);

  recordPlanMeasurement('shown', 'plan-abc', fixture.owner, storage, { now: evening, zone, localDate: fixture.today });
  recordPlanMeasurement('started', 'plan-abc', fixture.owner, storage, { now: evening, zone, localDate: fixture.today });
  recordPlanMeasurement('finished', 'plan-abc', fixture.owner, storage, { now: evening, zone, localDate: fixture.today });
  recordPlanMeasurement('shown', 'plan-abc', fixture.owner, storage, { now: evening, zone, localDate: fixture.today });
  const kinds = queuedMeasurementEvents(storage).map(event => event.kind);
  assert.deepEqual(kinds, ['plan_exposure', 'plan_started', 'plan_finished']);
  assert.equal(queuedMeasurementEvents(storage).every(event => event.plan_id === 'plan-abc'), true);

  writeActiveAccountId(null, storage);
  const guestPlan = getOrCreateDailyPlan(baseInput({ owner: null }), storage);
  writeDailyPlan(null, guestPlan, storage);
  assert.equal(claimGuestPlan(fixture.owner, storage), 1);
  assert.equal(readDailyPlan(fixture.owner, fixture.today, storage)?.planId, guestPlan.planId);
  assert.equal(claimGuestPlan('learner-b', storage), 0);
  assert.equal(readDailyPlan('learner-b', fixture.today, storage), null);
}

async function checkPaginationBeyondOneHundred(): Promise<void> {
  const sessions = Array.from({ length: 101 }, (_, index) => pairSession(`page-${index}`, index === 100 ? 40 : 90, 8));
  const paged = await collectPagedRecords(async (skip, limit) => sessions.slice(skip, skip + limit), 100);
  assert.equal(paged.length, 101);
  const truncated = sessions.slice(0, 100);
  const fullChecks = evaluateSkillChecks(baseInput({
    sessions: paged,
    notationSessions: [
      notationAnswers('edge', 48, 48, 24),
      notationAnswers('corner', 48, 48, 24)
    ]
  }));
  const truncatedChecks = evaluateSkillChecks(baseInput({
    sessions: truncated,
    notationSessions: [
      notationAnswers('edge', 48, 48, 24),
      notationAnswers('corner', 48, 48, 24)
    ]
  }));
  assert.equal(fullChecks.find(check => check.id === 'memorization')?.status, truncatedChecks.find(check => check.id === 'memorization')?.status);

  const tracesNeeded = [
    ...Array.from({ length: 100 }, (_, index) => pairSession(`recent-${index}`, 100, 5)),
    pairSession('old-memo', 100, 6)
  ];
  const allMemo = evaluateSkillChecks(baseInput({ sessions: tracesNeeded }));
  const firstPage = evaluateSkillChecks(baseInput({ sessions: tracesNeeded.slice(0, 100) }));
  assert.equal(firstPage.find(check => check.id === 'memorization')?.status, 'unknown');
  assert.equal(allMemo.find(check => check.id === 'memorization')?.status, 'met');
  assert.equal(hasCoachHistory(baseInput({ sessions: paged })), true);
}

async function run(): Promise<void> {
  checkCountsAndLearningPath();
  checkUnknownSkillsStayHonest();
  checkMetSkillsUseEvidence();
  checkSparseLettersStayUnknown();
  checkPlanUsesJournalReviewAndCourse();
  checkWeakSkillNeedsTwoSets();
  checkSkipResumeAndPartial();
  checkTwoMinuteAndTomorrow();
  checkOfflineShellKeepsTheSavedPlan();
  checkSwitchEventsAndAccounts();
  await checkPaginationBeyondOneHundred();
  console.log('retention coach tests passed');
}

void run();
