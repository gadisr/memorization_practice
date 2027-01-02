/**
 * Pure daily-plan selector. Snapshots one plan per learner and local date.
 * Uses the existing course path, notation advice, journal recovery and review schedule.
 */

import { DrillType, type NotationSessionData, type PracticeActivity, type SessionData } from '../types.js';
import {
  COURSE_LESSONS,
  getContinueLesson,
  lessonPracticeHref,
  type CourseProgress
} from './learning-path.js';
import { recommendNextAction } from './notation-recommendation.js';
import { BLINDFOLD_SOLVE_HREF, recoveryFor, type AttemptLike } from './attempt-journal.js';
import type { ReviewRecord } from './review-reducer.js';
import { addCalendarDays } from '../utils/local-date.js';
import type { SkillEvidenceLike } from './skill-checks.js';
import type { TracingResult } from '../storage/tracing-evidence-local.js';
import type { KeyValueStore } from './learning-path.js';
import { readDailyPlan, writeDailyPlan } from '../storage/daily-plan-local.js';
import { browserStore } from '../storage/practice-activity-local.js';
import { feedbackNextStep } from './drill-feedback.js';

export const PLAN_VERSION = 1;
export const PLAN_MAX_STEPS = 4;
export const STANDARD_MINUTES = 8;
export const SHORT_MINUTES = 2;
export const WEAK_SKILL_THRESHOLD = 85;
export const WEAK_SKILL_MIN_SETS = 2;
export const WEAK_SKILL_RECENT_SETS = 10;

export type PlanBudget = 'standard' | 'short';
export type PlanStepKind = 'lesson' | 'drill' | 'review' | 'physical' | 'journal' | 'correction';
export type PlanStepStatus = 'pending' | 'completed' | 'skipped';

export interface DailyPlanStep {
  id: string;
  kind: PlanStepKind;
  label: string;
  minutes: number;
  href: string;
  reason: string;
  drillType?: DrillType;
  count?: number;
  status: PlanStepStatus;
  activityId?: string;
}

export interface DailyPlan {
  version: number;
  planId: string;
  owner: string | null;
  localDate: string;
  budget: PlanBudget;
  minutes: number;
  reason: string;
  steps: DailyPlanStep[];
  skippedAll: boolean;
  sync?: 'local' | 'pending' | 'synced';
}

export interface PlanAttempt extends AttemptLike {
  recovery?: ReturnType<typeof recoveryFor>;
}

export interface DailyPlanInput {
  owner: string | null;
  localDate: string;
  now?: Date;
  zone?: { timeZone: string; isFallback: boolean };
  progress: CourseProgress;
  sessions: SessionData[];
  notationSessions: NotationSessionData[];
  reviewRecords: ReviewRecord[];
  attempts: PlanAttempt[];
  skillEvidence: SkillEvidenceLike[];
  tracingResults: TracingResult[];
  activities: PracticeActivity[];
  budget?: PlanBudget;
  feedback?: Array<{ drillType: DrillType | string; tags: string[]; note?: string; deleted?: boolean }>;
}

interface ScoredSkill {
  drillType: DrillType;
  score: number;
  items: number;
  lastDate: string;
  sets: number;
}

function planIdFor(owner: string | null, localDate: string, budget: PlanBudget): string {
  const who = owner ?? 'guest';
  return `plan_${who}_${localDate}_${budget}`.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64);
}

function step(partial: Omit<DailyPlanStep, 'status'>): DailyPlanStep {
  return { ...partial, status: 'pending' };
}

function survivingActivities(input: DailyPlanInput): DailyPlanInput['activities'] {
  return input.activities.filter(activity => activity.kind !== 'drill' || activity.outcome !== 'discarded');
}

function hasHistory(input: DailyPlanInput): boolean {
  return input.sessions.length > 0
    || input.notationSessions.length > 0
    || input.progress.started
    || input.progress.completedLessons.length > 0
    || input.attempts.some(attempt => !attempt.deleted)
    || survivingActivities(input).length > 0
    || input.tracingResults.length > 0;
}

function isIntroductoryPlan(plan: DailyPlan): boolean {
  return /No practice history yet/i.test(plan.reason)
    || plan.steps.some(step => step.id === 'start-lesson-1' || step.id === 'five-edge-sample');
}

function keepCompletedSteps(existing: DailyPlan, fresh: DailyPlan): DailyPlan {
  const kept = existing.steps.filter(step => step.status === 'completed' || step.status === 'skipped');
  const keptIds = new Set(kept.map(step => step.id));
  const maxSteps = existing.budget === 'short' ? 1 : PLAN_MAX_STEPS;
  const steps = [...kept, ...fresh.steps.filter(step => !keptIds.has(step.id))].slice(0, maxSteps);
  return {
    ...fresh,
    planId: existing.planId,
    owner: existing.owner,
    localDate: existing.localDate,
    budget: existing.budget,
    steps,
    skippedAll: steps.length > 0 && steps.every(step => step.status === 'skipped')
  };
}

export function hasCoachHistory(input: DailyPlanInput): boolean {
  return hasHistory(input);
}

function studied(progress: CourseProgress, lesson: number): boolean {
  return progress.completedLessons.includes(lesson) || (progress.lastVisitedLesson ?? 0) >= lesson || progress.started && lesson === 1;
}

function unresolvedAttempt(attempts: PlanAttempt[]): PlanAttempt | undefined {
  return attempts
    .filter(attempt => !attempt.deleted && attempt.outcome !== 'solved')
    .filter(attempt => attempt.recoveryStatus !== 'resolved')
    .sort((left, right) => Date.parse(right.occurredAt) - Date.parse(left.occurredAt) || right.id.localeCompare(left.id))[0];
}

function dueRecords(records: ReviewRecord[], localDate: string): ReviewRecord[] {
  return records.filter(record => record.nextDueDate && record.nextDueDate <= localDate);
}

function lastNotation(sessions: NotationSessionData[]): NotationSessionData | undefined {
  return [...sessions]
    .filter(session => !session.isCorrection)
    .sort((left, right) => Date.parse(right.date) - Date.parse(left.date) || right.id.localeCompare(left.id))[0];
}

function courseStep(progress: CourseProgress): DailyPlanStep {
  const next = getContinueLesson(progress) ?? COURSE_LESSONS[0];
  switch (next.number) {
    case 1:
    case 2:
      return step({
        id: 'course-letters',
        kind: 'drill',
        label: 'Five edge stickers',
        minutes: 2,
        href: lessonPracticeHref('EDGE_NOTATION_DRILL', Math.max(next.number, 2)).replace('lesson=1', 'lesson=2') + '&count=5',
        reason: 'Letters come before tracing.',
        drillType: DrillType.EDGE_NOTATION_DRILL,
        count: 5
      });
    case 3:
      return step({
        id: 'course-edge-trace',
        kind: 'drill',
        label: 'Trace one edge scramble',
        minutes: 3,
        href: lessonPracticeHref('EDGE_TRACING_DRILL', 3),
        reason: 'The current course skill is edge tracing.',
        drillType: DrillType.EDGE_TRACING_DRILL
      });
    case 4:
      return step({
        id: 'course-corner-trace',
        kind: 'drill',
        label: 'Trace one corner scramble',
        minutes: 3,
        href: lessonPracticeHref('CORNER_TRACING_DRILL', 4),
        reason: 'The current course skill is corner tracing, including extra cycles.',
        drillType: DrillType.CORNER_TRACING_DRILL
      });
    case 5:
      return step({
        id: 'course-memo',
        kind: 'drill',
        label: 'Recall four pairs',
        minutes: 2,
        href: '/drill?drill=FLASH_PAIRS&lesson=5&count=4',
        reason: 'Memorization starts with a short supported count.',
        drillType: DrillType.FLASH_PAIRS,
        count: 4
      });
    case 6:
      return step({
        id: 'course-execute-edges',
        kind: 'physical',
        label: 'Execute the written edge example with eyes open',
        minutes: 4,
        href: '/guides/solving-edges.html',
        reason: 'A normal cube is enough for this step.'
      });
    case 7:
      return step({
        id: 'course-execute-corners',
        kind: 'physical',
        label: 'Execute the written corner example with eyes open',
        minutes: 4,
        href: '/guides/solving-corners.html',
        reason: 'A normal cube is enough for this step.'
      });
    case 8:
      return step({
        id: 'course-parity',
        kind: 'physical',
        label: 'Decide parity on one even and one odd example',
        minutes: 3,
        href: '/guides/parity.html',
        reason: 'Parity practice stays on a normal cube.'
      });
    case 9:
    case 10:
      return step({
        id: 'course-attempt',
        kind: 'journal',
        label: 'Log an attempt, then try again',
        minutes: 4,
        href: BLINDFOLD_SOLVE_HREF,
        reason: 'Attempt, log, troubleshoot and try again.'
      });
    default: {
      const unexpected: never = next.number as never;
      return step({
        id: 'course-lesson',
        kind: 'lesson',
        label: `Continue Lesson ${next.number}`,
        minutes: 3,
        href: next.href,
        reason: String(unexpected)
      });
    }
  }
}

function recoveryStep(attempt: PlanAttempt): DailyPlanStep {
  const offer = attempt.recovery ?? recoveryFor({
    mode: attempt.mode,
    outcome: attempt.outcome,
    symptom: attempt.symptom
  });
  const href = offer?.links[0]?.href ?? '/guides/practice-and-troubleshooting.html';
  return step({
    id: `recovery-${attempt.id}`.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64),
    kind: 'correction',
    label: offer?.nextAction ?? 'Repeat the same scramble eyes open',
    minutes: 3,
    href,
    reason: offer?.hypothesis ?? 'A logged miss still needs a corrective exercise.'
  });
}

function reviewStep(kind: 'edge' | 'corner', dueCount: number): DailyPlanStep {
  return step({
    id: `review-${kind}`,
    kind: 'review',
    label: `Review eight ${kind} stickers`,
    minutes: 2,
    href: `/drill?review=${kind}`,
    reason: dueCount === 1 ? 'One sticker is due today.' : `${dueCount} stickers are due today.`,
    drillType: kind === 'edge' ? DrillType.EDGE_NOTATION_DRILL : DrillType.CORNER_NOTATION_DRILL,
    count: 8
  });
}

function comparableAccuracy(session: SessionData | NotationSessionData): number {
  return 'accuracy' in session ? session.accuracy : session.recallAccuracy;
}

function comparableItems(session: SessionData | NotationSessionData): number {
  return 'totalPieces' in session ? session.totalPieces : session.pairCount;
}

function skillScore(sessions: Array<SessionData | NotationSessionData>, drillType: DrillType): ScoredSkill | null {
  const recent = sessions
    .filter(session => session.drillType === drillType && !('isCorrection' in session && session.isCorrection))
    .sort((left, right) => Date.parse(right.date) - Date.parse(left.date) || right.id.localeCompare(left.id))
    .slice(0, WEAK_SKILL_RECENT_SETS);
  if (recent.length < WEAK_SKILL_MIN_SETS) return null;
  const items = recent.reduce((sum, session) => sum + comparableItems(session), 0);
  const weighted = recent.reduce((sum, session) => sum + comparableAccuracy(session) * comparableItems(session), 0);
  return {
    drillType,
    score: items ? weighted / items : 0,
    items,
    lastDate: recent[recent.length - 1]?.date ?? '',
    sets: recent.length
  };
}

function weakestSkill(input: DailyPlanInput): DailyPlanStep | null {
  const pool: Array<SessionData | NotationSessionData> = [...input.sessions, ...input.notationSessions];
  const scored = [
    DrillType.FLASH_PAIRS,
    DrillType.EDGE_NOTATION_DRILL,
    DrillType.CORNER_NOTATION_DRILL,
    DrillType.EDGE_TRACING_DRILL,
    DrillType.CORNER_TRACING_DRILL,
    DrillType.EDGE_MEMORIZATION,
    DrillType.CORNER_MEMORIZATION
  ]
    .map(drillType => skillScore(pool, drillType))
    .filter((row): row is ScoredSkill => Boolean(row && row.score < WEAK_SKILL_THRESHOLD));
  scored.sort((left, right) => left.score - right.score
    || left.lastDate.localeCompare(right.lastDate)
    || left.drillType.localeCompare(right.drillType));
  const weakest = scored[0];
  if (!weakest) return null;
  if (weakest.drillType === DrillType.FLASH_PAIRS && !studied(input.progress, 5) && input.progress.completedLessons.length > 0) {
    return null;
  }
  const count = weakest.drillType === DrillType.FLASH_PAIRS ? 4 : undefined;
  return step({
    id: `weak-${weakest.drillType}`,
    kind: 'drill',
    label: weakest.drillType === DrillType.FLASH_PAIRS ? 'Recall four pairs' : `Practice ${weakest.drillType.split('_').join(' ').toLowerCase()}`,
    minutes: 2,
    href: `/drill?drill=${weakest.drillType}${count ? `&count=${count}` : ''}`,
    reason: `This is the weakest eligible core skill below 85% over recent comparable graded sets.`,
    drillType: weakest.drillType,
    count
  });
}

function fillMinutes(steps: DailyPlanStep[], budget: PlanBudget): number {
  const sum = steps.reduce((total, item) => total + item.minutes, 0);
  if (budget === 'short') return Math.min(SHORT_MINUTES, Math.max(sum, 1));
  return Math.min(STANDARD_MINUTES, Math.max(sum, Math.min(5, sum || 5)));
}

function dedupe(steps: DailyPlanStep[]): DailyPlanStep[] {
  const seen = new Set<string>();
  return steps.filter(item => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

export function selectDailyPlan(input: DailyPlanInput): DailyPlan {
  const budget = input.budget ?? 'standard';
  const steps: DailyPlanStep[] = [];
  const miss = unresolvedAttempt(input.attempts);
  if (miss) steps.push(recoveryStep(miss));

  const due = dueRecords(input.reviewRecords, input.localDate);
  const dueEdges = due.filter(record => record.kind === 'edge');
  const dueCorners = due.filter(record => record.kind === 'corner');
  if (dueEdges.length) steps.push(reviewStep('edge', dueEdges.length));
  else if (dueCorners.length) steps.push(reviewStep('corner', dueCorners.length));

  if (!hasHistory(input)) {
    steps.push(step({
      id: 'start-lesson-1',
      kind: 'lesson',
      label: 'Start Lesson 1',
      minutes: 3,
      href: '/intro.html',
      reason: 'No practice history yet. Lesson 1 or a five-edge sample is enough to begin.'
    }));
    steps.push(step({
      id: 'five-edge-sample',
      kind: 'drill',
      label: 'Five edge stickers',
      minutes: 2,
      href: '/drill?drill=EDGE_NOTATION_DRILL&lesson=2&count=5',
      reason: 'A short letter sample is enough without an account.',
      drillType: DrillType.EDGE_NOTATION_DRILL,
      count: 5
    }));
  } else {
    steps.push(courseStep(input.progress.started || input.progress.completedLessons.length
      ? input.progress
      : { ...input.progress, started: true, lastVisitedLesson: input.progress.lastVisitedLesson ?? 2 }));
  }

  const last = lastNotation(input.notationSessions);
  if (last && (last.drillType === DrillType.EDGE_NOTATION_DRILL || last.drillType === DrillType.CORNER_NOTATION_DRILL)) {
    const advice = recommendNextAction(last.correctCount, last.totalPieces, last.drillType);
    if (advice.action !== 'continue') {
      steps.push(step({
        id: `notation-${advice.action}`,
        kind: 'correction',
        label: advice.label,
        minutes: 1,
        href: `/drill?drill=${last.drillType}`,
        reason: advice.detail,
        drillType: last.drillType
      }));
    } else if (last.correctCount < last.totalPieces) {
      steps.push(step({
        id: 'notation-retry-misses',
        kind: 'correction',
        label: 'Retry any misses',
        minutes: 1,
        href: `/drill?drill=${last.drillType}`,
        reason: 'The last set still has misses to retry.',
        drillType: last.drillType
      }));
    }
  }

  const weak = weakestSkill(input);
  if (weak) steps.push(weak);

  const unique = dedupe(steps).slice(0, budget === 'short' ? 1 : PLAN_MAX_STEPS);
  const reported = (input.feedback ?? [])
    .filter(row => !row.deleted)
    .map(row => feedbackNextStep({ drillType: row.drillType, tags: row.tags, note: row.note }))
    .find((text): text is string => Boolean(text));
  const reason = miss
    ? (miss.recovery ?? recoveryFor({ mode: miss.mode, outcome: miss.outcome, symptom: miss.symptom }))?.nextAction
      ?? 'A logged miss chooses the first step.'
    : due.length
      ? `You missed stickers that are due today. Start with those.`
      : reported
        ?? unique[0]?.reason
        ?? 'Today’s practice follows the course.';

  return {
    version: PLAN_VERSION,
    planId: planIdFor(input.owner, input.localDate, budget),
    owner: input.owner,
    localDate: input.localDate,
    budget,
    minutes: fillMinutes(unique, budget),
    reason,
    steps: unique,
    skippedAll: false
  };
}

export function twoMinutePlan(input: DailyPlanInput): DailyPlan {
  return selectDailyPlan({ ...input, budget: 'short' });
}

export function skipPlanStep(plan: DailyPlan, stepId: string): DailyPlan {
  const steps = plan.steps.map(item => item.id === stepId && item.status === 'pending'
    ? { ...item, status: 'skipped' as const }
    : item);
  const skippedAll = steps.length > 0 && steps.every(item => item.status === 'skipped');
  return { ...plan, steps, skippedAll };
}

export function completePlanStep(plan: DailyPlan, stepId: string, activityId: string): DailyPlan {
  const steps = plan.steps.map(item => {
    if (item.id !== stepId) return item;
    if (item.status === 'completed') return item;
    return { ...item, status: 'completed' as const, activityId };
  });
  return { ...plan, steps, skippedAll: false };
}

export function applyPlanProgress(snapshot: DailyPlan, progress: DailyPlan): DailyPlan {
  const byId = new Map(progress.steps.map(item => [item.id, item]));
  const steps = snapshot.steps.map(item => {
    if (item.status === 'completed') return item;
    const next = byId.get(item.id);
    if (!next) return item;
    if (next.status === 'completed') return { ...item, status: 'completed' as const, activityId: next.activityId };
    if (next.status === 'skipped' && item.status === 'pending') return { ...item, status: 'skipped' as const };
    return item;
  });
  return {
    ...snapshot,
    steps,
    skippedAll: steps.length > 0 && steps.every(item => item.status === 'skipped')
  };
}

export function isPlanComplete(plan: DailyPlan): boolean {
  return plan.steps.length > 0 && plan.steps.every(item => item.status === 'completed');
}

export function resumeStep(plan: DailyPlan): DailyPlanStep | undefined {
  return plan.steps.find(item => item.status === 'pending');
}

/** Keep completed steps. Insert a newly logged miss as the next immediate action. */
export function prioritizeLoggedFailure(plan: DailyPlan, attempts: PlanAttempt[]): DailyPlan {
  const miss = unresolvedAttempt(attempts);
  if (!miss) return plan;
  const recovery = recoveryStep(miss);
  if (plan.steps.some(item => item.id === recovery.id)) return plan;

  const insertAt = plan.steps.findIndex(item => item.status !== 'completed');
  const steps = [...plan.steps];
  steps.splice(insertAt === -1 ? steps.length : insertAt, 0, recovery);
  const maxSteps = plan.budget === 'short' ? 1 : PLAN_MAX_STEPS;
  while (steps.length > maxSteps) {
    const dropAt = [...steps.keys()].reverse().find(index =>
      steps[index].id !== recovery.id && steps[index].status !== 'completed');
    if (dropAt === undefined) break;
    steps.splice(dropAt, 1);
  }
  return {
    ...plan,
    steps,
    reason: miss.recovery?.nextAction ?? recovery.reason,
    minutes: fillMinutes(steps, plan.budget),
    skippedAll: false
  };
}

export function getOrCreateDailyPlan(input: DailyPlanInput, store: KeyValueStore = browserStore): DailyPlan {
  const budget = input.budget ?? 'standard';
  const existing = readDailyPlan(input.owner, input.localDate, store, budget);
  if (existing) {
    let updated = prioritizeLoggedFailure(existing, input.attempts);
    if (hasHistory(input) && isIntroductoryPlan(updated)) {
      updated = keepCompletedSteps(updated, selectDailyPlan({ ...input, budget }));
    } else if (!hasHistory(input) && updated.steps.every(step => step.status === 'pending') && !isIntroductoryPlan(updated)) {
      updated = { ...selectDailyPlan({ ...input, budget }), planId: updated.planId, owner: updated.owner, localDate: updated.localDate };
    }
    if (
      updated.reason !== existing.reason
      || updated.steps.map(item => `${item.id}:${item.status}`).join() !== existing.steps.map(item => `${item.id}:${item.status}`).join()
    ) {
      writeDailyPlan(input.owner, updated, store);
    }
    return updated;
  }
  const created = selectDailyPlan({ ...input, budget });
  writeDailyPlan(input.owner, created, store);
  return created;
}

export function previewTomorrow(input: DailyPlanInput): string {
  const tomorrow = addCalendarDays(input.localDate, 1);
  const dueTomorrow = input.reviewRecords.filter(record => record.nextDueDate === tomorrow);
  const saved = input.attempts.find(attempt =>
    !attempt.deleted && attempt.recoveryStatus === 'saved-for-tomorrow'
  );
  if (saved) {
    const offer = saved.recovery ?? recoveryFor({
      mode: saved.mode,
      outcome: saved.outcome,
      symptom: saved.symptom
    });
    return `Tomorrow’s unfinished work still includes the saved miss: ${offer?.nextAction ?? 'try the recovery exercise'}.`;
  }
  if (dueTomorrow.length) {
    const letters = dueTomorrow.map(record => record.letter.toUpperCase()).slice(0, 4).join(', ');
    return `Tomorrow ${dueTomorrow.length} sticker${dueTomorrow.length === 1 ? '' : 's'} ${dueTomorrow.length === 1 ? 'is' : 'are'} due, including ${letters}.`;
  }
  if (!hasHistory(input)) {
    return 'Tomorrow’s plan will use whatever you finish today.';
  }
  return 'Tomorrow’s plan will follow the stickers and course work you actually finish today.';
}

export function matchPlanStep(plan: DailyPlan, activity: { drillType?: DrillType; kind?: string }): DailyPlanStep | undefined {
  const pending = resumeStep(plan);
  if (!pending) return undefined;
  switch (pending.kind) {
    case 'review':
      return activity.kind === 'review' ? pending : undefined;
    case 'drill':
    case 'correction':
      return pending.drillType && activity.drillType === pending.drillType ? pending : undefined;
    case 'physical':
      return activity.kind === 'physical' ? pending : undefined;
    case 'journal':
      return activity.kind === 'journal' ? pending : undefined;
    case 'lesson':
      return activity.kind === 'lesson' ? pending : undefined;
    default: {
      const unexpected: never = pending.kind;
      return unexpected;
    }
  }
}

/**
 * Apply a graded activity to an existing snapshot.
 * An activity that happened before the plan existed only causes the snapshot;
 * it does not complete the new steps. Replaying the same activity id after a
 * retried save must not complete a later matching step.
 */
export function applyActivityToPlan(
  existing: DailyPlan | null,
  input: DailyPlanInput,
  activity: { id: string; drillType?: DrillType; kind?: string }
): DailyPlan {
  if (!existing) return selectDailyPlan({ ...input, budget: input.budget ?? 'standard' });
  if (activity.id && existing.steps.some(item => item.activityId === activity.id)) return existing;
  const step = matchPlanStep(existing, activity);
  if (!step) return existing;
  return completePlanStep(existing, step.id, activity.id);
}

export function resultsCoachCopy(input: {
  hasBaseline: boolean;
  improvedLetters?: string[];
  nextDueDate?: string | null;
  pendingSync?: boolean;
}): { gain: string; next: string } {
  const gain = input.improvedLetters?.length
    ? `You got ${input.improvedLetters.join(' and ')} right today.`
    : '';
  return { gain, next: '' };
}
