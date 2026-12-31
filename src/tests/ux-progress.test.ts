import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DrillType, type DrillOutcome, type NotationSessionData, type PracticeActivity } from '../types.js';
import {
  applyActivityToPlan,
  getOrCreateDailyPlan,
  hasCoachHistory,
  isPlanComplete,
  selectDailyPlan,
  skipPlanStep,
  type DailyPlanInput
} from '../services/daily-plan.js';
import { learningDatesFromEvidence } from '../services/weekly-practice.js';
import { readDailyPlan, writeDailyPlan } from '../storage/daily-plan-local.js';
import { evaluateSkillChecks } from '../services/skill-checks.js';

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

const home = readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../../src/app.ts', import.meta.url), 'utf8');
const planUi = readFileSync(new URL('../../src/ui/daily-plan.ts', import.meta.url), 'utf8');
const weeklyUi = readFileSync(new URL('../../src/ui/weekly-practice.ts', import.meta.url), 'utf8');
const renderer = readFileSync(new URL('../../src/ui/renderer.ts', import.meta.url), 'utf8');
const coachHistory = readFileSync(new URL('../../src/services/coach-history.ts', import.meta.url), 'utf8');
const adapter = readFileSync(new URL('../../src/storage/storage-adapter.ts', import.meta.url), 'utf8');
const stats = home.slice(home.indexOf('id="stats-screen"'), home.indexOf('id="tracing-screen"'));

function emptyInput(overrides: Partial<DailyPlanInput> = {}): DailyPlanInput {
  return {
    owner: null,
    localDate: '2026-06-10',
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

function notationSet(id: string, correct = 4): NotationSessionData {
  return {
    id,
    date: '2026-06-10T16:00:00.000Z',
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

function drillActivity(id: string, outcome: DrillOutcome = 'saved'): PracticeActivity {
  return {
    version: 1,
    id,
    kind: 'drill',
    drillType: DrillType.EDGE_NOTATION_DRILL,
    outcome,
    occurredAt: '2026-06-10T16:00:00.000Z',
    timeZone: 'America/New_York',
    isTimeZoneFallback: false,
    localDate: '2026-06-10'
  };
}

function lessonActivity(lesson: number, localDate = '2026-06-10'): PracticeActivity {
  return {
    version: 1,
    id: `lesson-${lesson}`,
    kind: 'lesson',
    lesson,
    occurredAt: `${localDate}T16:00:00.000Z`,
    timeZone: 'America/New_York',
    isTimeZoneFallback: false,
    localDate
  };
}

function checkSharedEvidenceContracts(): void {
  assert.match(coachHistory, /readLocalCoachInput/);
  assert.match(coachHistory, /getLocalNotationSessions/);
  assert.match(planUi, /loadCoachInput/);
  assert.match(weeklyUi, /loadCoachInput|learningDatesFromEvidence/);
  assert.match(app, /learningDatesFromEvidence/);
  assert.match(app, /updateFirstDrillHint/);
  assert.match(adapter, /getAllPracticeActivities/);
}

function checkStaleIntroPlanRefreshesWithoutLosingIdentity(): void {
  storage.data.clear();
  const empty = getOrCreateDailyPlan(emptyInput(), storage);
  assert.match(empty.reason, /No practice history yet/i);
  assert.equal(empty.steps.some(step => /start lesson 1/i.test(step.label)), true);
  const planId = empty.planId;
  writeDailyPlan(null, empty, storage);

  const afterSet = getOrCreateDailyPlan(emptyInput({
    notationSessions: [notationSet('guest-set')],
    activities: [drillActivity('guest-set')],
    reviewRecords: [{
      key: 'speffz-1:edge:white|green:white',
      scheme: 'speffz-1',
      kind: 'edge',
      pieceId: 'white|green',
      askedSide: 'white',
      letter: 'p',
      nextDueDate: '2026-06-11',
      lastReviewedAt: '2026-06-10T16:00:00.000Z',
      comfortableStreak: 0,
      lastMissAt: '2026-06-10T16:00:00.000Z',
      lastProcessedAttemptId: 'rev-1',
      lastComfortableDate: null
    }]
  }), storage);
  assert.equal(afterSet.planId, planId, 'stable plan id after first completion');
  assert.doesNotMatch(afterSet.reason, /No practice history yet/i);
  assert.equal(afterSet.steps.some(step => /start lesson 1/i.test(step.label)), false);
  assert.equal(readDailyPlan(null, '2026-06-10', storage)?.planId, planId);

  const completed = {
    ...afterSet,
    steps: afterSet.steps.map((step, index) => index === 0
      ? { ...step, status: 'completed' as const, activityId: 'guest-set' }
      : step)
  };
  writeDailyPlan(null, completed, storage);
  const reused = getOrCreateDailyPlan(emptyInput({
    notationSessions: [notationSet('guest-set'), notationSet('later-set', 5)],
    activities: [drillActivity('guest-set'), drillActivity('later-set')]
  }), storage);
  assert.equal(reused.planId, planId);
  assert.equal(reused.steps[0]?.status, 'completed');
  assert.equal(reused.steps[0]?.activityId, 'guest-set');

  storage.data.clear();
  const intro = getOrCreateDailyPlan(emptyInput(), storage);
  writeDailyPlan(null, intro, storage);
  const afterMiss = getOrCreateDailyPlan(emptyInput({
    notationSessions: [notationSet('miss-set', 1)],
    activities: [drillActivity('miss-set')]
  }), storage);
  const graded = applyActivityToPlan(afterMiss, emptyInput({
    notationSessions: [notationSet('miss-set', 1)],
    activities: [drillActivity('miss-set')]
  }), { id: 'miss-set', drillType: DrillType.EDGE_NOTATION_DRILL, kind: 'drill' });
  assert.equal(graded.steps.some(step => step.status === 'completed'), true);
  let skipped = graded;
  for (const step of graded.steps.filter(item => item.status === 'pending')) {
    skipped = skipPlanStep(skipped, step.id);
  }
  assert.equal(skipped.steps.some(step => step.status === 'skipped'), true);
  assert.equal(skipped.steps.some(step => step.status === 'pending'), false);
  assert.equal(isPlanComplete(skipped), false);
}

function checkLessonOnlyIsNotABeginner(): void {
  const lessonOnly = emptyInput({
    progress: { started: true, completedLessons: [1], lastVisitedLesson: 1, lastVisitedAt: '2026-06-10T16:00:00.000Z' },
    activities: [lessonActivity(1)]
  });
  assert.equal(hasCoachHistory(lessonOnly), true);
  const plan = selectDailyPlan(lessonOnly);
  assert.doesNotMatch(plan.reason, /No practice history yet/i);
  assert.equal(plan.steps.some(step => step.id === 'five-edge-sample'), false);
  assert.match(renderer, /Lessons count even without a saved drill/);
  assert.match(renderer + stats + app, /lesson-only|lessons without|no saved drill|without a saved/i);
}

function checkLearningDaysDoNotDoubleCount(): void {
  const lessonOnly = learningDatesFromEvidence({
    activities: [lessonActivity(1)],
    attempts: [],
    skillEvidence: [],
    sessions: []
  });
  assert.deepEqual(lessonOnly, ['2026-06-10']);

  const once = learningDatesFromEvidence({
    activities: [drillActivity('guest-set')],
    attempts: [],
    skillEvidence: [],
    sessions: [{ id: 'guest-set', date: '2026-06-10T16:00:00.000Z', activityId: 'guest-set' }]
  });
  assert.deepEqual(once, ['2026-06-10']);

  const discarded = learningDatesFromEvidence({
    activities: [drillActivity('guest-set', 'discarded')],
    attempts: [],
    skillEvidence: [],
    sessions: []
  });
  assert.deepEqual(discarded, []);
}

function checkFreshInviteAndEmptySkills(): void {
  assert.equal(hasCoachHistory(emptyInput()), false);
  const discarded = emptyInput({
    activities: [drillActivity('undone', 'discarded')],
    notationSessions: []
  });
  assert.equal(hasCoachHistory({
    ...discarded,
    activities: discarded.activities.filter(activity => activity.kind !== 'drill' || activity.outcome !== 'discarded')
  }), false);
  const checks = evaluateSkillChecks(emptyInput());
  assert.equal(checks.every(check => !check.started), true);
  assert.match(planUi, /collapsedSkillChecks\(evaluateSkillChecks\(input\)\)|checks\.some\(check => check\.started\)/);
  assert.match(planUi, /if \(!checks\.length\) return;/);
  const hint = app.slice(app.indexOf('function learnerLooksReturning'), app.indexOf('function practiceIsOpen'));
  assert.match(hint, /readLocalCoachInput/);
  assert.match(hint, /loadCoachInput/);
  assert.match(hint, /hasCoachHistory/);
  assert.match(hint, /hasCourseProgress/);
  assert.doesNotMatch(hint, /sessions\.length > 0 \|\| notationSessions\.length > 0/);
  const mount = planUi.slice(planUi.indexOf('export async function mountDailyPlan'), planUi.indexOf('function readActivePlan'));
  assert.match(mount, /readLocalCoachInput/);
  assert.match(mount, /placement === 'drill' && isCoachingEnabled\(\)/);
}

function checkPendingHistoryRetryAndOwnerReads(): void {
  assert.match(stats + renderer + app, /Pending sync|Save failed|Retry/);
  assert.match(adapter, /readStoredActivities|localSessionStorage|localNotationStorage/);
  assert.match(coachHistory, /getLocalSessions\(\)|getLocalNotationSessions\(\)/);
}

checkSharedEvidenceContracts();
checkStaleIntroPlanRefreshesWithoutLosingIdentity();
checkLessonOnlyIsNotABeginner();
checkLearningDaysDoNotDoubleCount();
checkFreshInviteAndEmptySkills();
checkPendingHistoryRetryAndOwnerReads();
console.log('UX progress tests passed');
