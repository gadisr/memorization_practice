// Deduplicated result copy and a single first learning day milestone.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DrillType, type NotationSessionData } from '../types.js';
import {
  applyActivityToPlan,
  isPlanComplete,
  resultsCoachCopy,
  selectDailyPlan
} from '../services/daily-plan.js';
import { resultSummaryLines } from '../services/result-summary.js';
import { compactReviewOutcome, returningMilestone } from '../services/return-path.js';
import { FIRST_LEARNING_DAY_COPY, weeklyCardVisibility } from '../services/weekly-practice.js';

const NEXT = '2026-06-11';

const summarySrc = readFileSync(new URL('../../src/services/result-summary.ts', import.meta.url), 'utf8');
const returnPathSrc = readFileSync(new URL('../../src/services/return-path.ts', import.meta.url), 'utf8');
const planSrc = readFileSync(new URL('../../src/services/daily-plan.ts', import.meta.url), 'utf8');
const planUi = readFileSync(new URL('../../src/ui/daily-plan.ts', import.meta.url), 'utf8');
const notationUi = readFileSync(new URL('../../src/ui/notation-renderer.ts', import.meta.url), 'utf8');
const chrome = readFileSync(new URL('../../src/ui/result-chrome.ts', import.meta.url), 'utf8');
const app = readFileSync(new URL('../../src/app.ts', import.meta.url), 'utf8');
const home = readFileSync(new URL('../../public/index.html', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../../public/styles.css', import.meta.url), 'utf8');

function notationSummary(overrides: {
  correctCount?: number;
  missedLetters?: string[];
  nextDueDate?: string | null;
} = {}) {
  return resultSummaryLines({
    correctCount: overrides.correctCount ?? 4,
    totalCount: 5,
    accuracy: (overrides.correctCount ?? 4) * 20,
    missedLetters: overrides.missedLetters ?? ['p'],
    nextDueDate: overrides.nextDueDate === undefined ? NEXT : overrides.nextDueDate,
    drillType: DrillType.EDGE_NOTATION_DRILL,
    totalPieces: 5,
    averageTimeSeconds: 1.1,
    totalTimeSeconds: 6
  });
}

function checkOneMissShowsScoreMissAndSingleDueDate(): void {
  const lines = notationSummary();
  const copy = lines.join(' ');
  assert.equal(lines[0], '4 / 5 correct');
  assert.match(copy, /You missed P/);
  assert.doesNotMatch(copy, /tomorrow/i);
  assert.equal((copy.match(/Next review/gi) ?? []).length, 1);
  assert.match(copy, /Next review 2026-06-11/);
  assert.doesNotMatch(copy, /First set saved/i);
}

function checkZeroAndManyMisses(): void {
  const perfect = notationSummary({ correctCount: 5, missedLetters: [] }).join(' ');
  assert.match(perfect, /5 \/ 5 correct/);
  assert.doesNotMatch(perfect, /You missed/i);
  assert.doesNotMatch(perfect, /tomorrow/i);
  assert.equal((perfect.match(/Next review/gi) ?? []).length, 1);

  const many = notationSummary({
    correctCount: 2,
    missedLetters: ['p', 'a', 'c']
  }).join(' ');
  assert.match(many, /You missed P, A, C/);
  assert.doesNotMatch(many, /tomorrow/i);
  assert.equal((many.match(/Next review/gi) ?? []).length, 1);
}

function checkNoDueDateDoesNotInventATime(): void {
  const copy = notationSummary({ nextDueDate: null }).join(' ');
  assert.match(copy, /4 \/ 5 correct/);
  assert.match(copy, /You missed P/);
  assert.doesNotMatch(copy, /Next review/i);
  assert.doesNotMatch(copy, /tomorrow/i);
  assert.doesNotMatch(copy, /2026-/);
}

function checkCoachCopyDoesNotRepeatSaveOrReview(): void {
  const first = resultsCoachCopy({ hasBaseline: false, nextDueDate: NEXT, pendingSync: true });
  assert.doesNotMatch(`${first.gain} ${first.next}`, /First set saved|Next review|tomorrow|Completed on this device/i);
  const later = resultsCoachCopy({
    hasBaseline: true,
    improvedLetters: ['M', 'Q'],
    nextDueDate: NEXT
  });
  assert.match(`${later.gain} ${later.next}`, /M and Q/);
  assert.doesNotMatch(`${later.gain} ${later.next}`, /Next review|tomorrow/i);
  const unsaved = compactReviewOutcome({ nextDueDate: null, missedLetters: ['p'] });
  assert.equal(unsaved, '');
  assert.equal(compactReviewOutcome({ nextDueDate: NEXT, missedLetters: ['p'] }), 'Next review 2026-06-11.');
}

function checkFirstLearningDayLivesOnce(): void {
  assert.equal(returningMilestone({
    completedLessons: [],
    firstSolve: false,
    learningDays: 1
  }), null);
  assert.equal(FIRST_LEARNING_DAY_COPY, 'First learning day');
  assert.match(returningMilestone({
    completedLessons: [1, 2],
    firstSolve: false,
    learningDays: 1
  }) ?? '', /2 of 10 lessons/);
  assert.match(returningMilestone({
    completedLessons: [],
    firstSolve: false,
    learningDays: 2
  }) ?? '', /2 learning days/);
}

function checkGradeOnlySummaryOmitsMissReview(): void {
  const lines = resultSummaryLines({
    correctCount: 8,
    totalCount: 8,
    accuracy: 100,
    drillType: DrillType.FLASH_PAIRS,
    pairCount: 8,
    averageTimeSeconds: 2,
    totalTimeSeconds: 16
  });
  const copy = lines.join(' ');
  assert.equal(lines[0], '8 / 8 correct');
  assert.doesNotMatch(copy, /You missed|Next review|tomorrow|First set saved/i);
}

function missedEdgeSet(id: string): NotationSessionData {
  return {
    id,
    date: '2026-06-10T16:00:00.000Z',
    drillType: DrillType.EDGE_NOTATION_DRILL,
    attempts: Array.from({ length: 5 }, (_, index) => ({
      pieceColors: ['white', 'green'],
      correctAnswer: 'a',
      userAnswer: index < 4 ? 'a' : 'p',
      isCorrect: index < 4,
      timeSeconds: 1.1
    })),
    totalPieces: 5,
    correctCount: 4,
    accuracy: 80,
    averageTime: 1.1
  };
}

function checkSignedInEmptyWeekKeepsOwnerIsolation(): void {
  assert.equal(weeklyCardVisibility({ registered: false, distinctLearningDates: 0 }), 'hidden');
  assert.equal(weeklyCardVisibility({ registered: true, distinctLearningDates: 0 }), 'calendar');
  assert.equal(weeklyCardVisibility({ registered: true, distinctLearningDates: 1 }), 'calendar');
}

function checkRetryingTheSameSaveDoesNotFinishThePlan(): void {
  const session = missedEdgeSet('signed-in-set');
  const input = {
    owner: 'summary-a',
    localDate: '2026-06-10',
    progress: { started: false, completedLessons: [] as number[], lastVisitedLesson: null, lastVisitedAt: null },
    sessions: [],
    notationSessions: [session],
    reviewRecords: [],
    attempts: [],
    skillEvidence: [],
    tracingResults: [],
    activities: []
  };
  const plan = selectDailyPlan(input);
  assert.ok(plan.steps.length > 1);
  const activity = { id: session.id, drillType: DrillType.EDGE_NOTATION_DRILL, kind: 'drill' as const };
  const afterFail = applyActivityToPlan(plan, input, activity);
  const afterRetry = applyActivityToPlan(afterFail, input, activity);
  assert.equal(afterFail.steps.filter(step => step.status === 'completed').length, 1);
  assert.equal(afterRetry.steps.filter(step => step.status === 'completed').length, 1);
  assert.equal(isPlanComplete(afterRetry), false);
  assert.equal(afterRetry.steps.some(step => step.status === 'pending'), true);
}

function checkRenderersDoNotKeepDuplicateStrings(): void {
  assert.doesNotMatch(summarySrc, /Review it tomorrow|Review them tomorrow/);
  assert.doesNotMatch(planSrc, /First set saved/);
  assert.doesNotMatch(returnPathSrc, /First learning day/);
  assert.doesNotMatch(planUi, /First set saved|Next review includes/);
  assert.match(chrome, /resultSummaryLines/);
  assert.match(app, /nextDueDate/);
  assert.doesNotMatch(notationUi, /textContent = compactReviewOutcome/);
  const results = home.slice(home.indexOf('id="notation-results-screen"'), home.indexOf('id="stats-screen"'));
  assert.match(results, /id="notation-result-summary"/);
  assert.match(results, /Continue/);
  assert.match(results, /Review answers/);
  assert.match(results, /Add a private note/);
  assert.match(results, /Undo save/);
  assert.doesNotMatch(styles, /#notation-review-outcome\s*\{[^}]*display:\s*none/);
  assert.doesNotMatch(styles, /#results-coach\s*\{[^}]*display:\s*none/);
  assert.doesNotMatch(styles, /#home-milestone\s*\{[^}]*display:\s*none/);
}

checkOneMissShowsScoreMissAndSingleDueDate();
checkZeroAndManyMisses();
checkNoDueDateDoesNotInventATime();
checkCoachCopyDoesNotRepeatSaveOrReview();
checkFirstLearningDayLivesOnce();
checkGradeOnlySummaryOmitsMissReview();
checkRetryingTheSameSaveDoesNotFinishThePlan();
checkSignedInEmptyWeekKeepsOwnerIsolation();
checkRenderersDoNotKeepDuplicateStrings();
console.log('Fix summaries tests passed');
