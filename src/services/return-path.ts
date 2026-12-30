/**
 * Second-practice-day return path. Prefers a short review of actual due misses
 * and otherwise reuses today’s plan, coaching switch and existing review queue.
 */

import { DrillType } from '../types.js';
import { dailyDrillChoice, drillHref, homePracticeActionLabel } from './drill-catalog.js';
import type { DailyPlan, DailyPlanInput } from './daily-plan.js';
import type { ReviewRecord } from './review-reducer.js';
import type { SkillCheck } from './skill-checks.js';

export const GUEST_LOCAL_PROGRESS_COPY = 'Saved on this device.';
export const RETURN_REVIEW_MINUTES = 2;

export type ReturnPathKind = 'review' | 'plan' | 'sample';

export interface ReturnPathChoice {
  kind: ReturnPathKind;
  label: string;
  minutes: number;
  href: string;
  dueCount: number;
  missedCount: number;
  actionLabel: string;
}

export interface ReturnPathInput {
  coachingEnabled: boolean;
  input: DailyPlanInput;
  plan: DailyPlan | null;
}

export interface MilestoneInput {
  completedLessons: number[];
  firstSolve: boolean;
  learningDays: number;
}

export interface ChartSeriesCounts {
  pairSessions: number;
  notationSessions: number;
}

function sampleChoice(): ReturnPathChoice {
  return {
    kind: 'sample',
    label: 'Five edge stickers',
    minutes: 2,
    href: drillHref(DrillType.EDGE_NOTATION_DRILL) + '&count=5',
    dueCount: 0,
    missedCount: 0,
    actionLabel: 'Start daily drill'
  };
}

function isRealDate(value: string | null | undefined): value is string {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));
}

/** Due stickers that were actually missed. Future, undated or unmissed rows stay out. */
export function dueMissedReviews(records: readonly ReviewRecord[], localDate: string): ReviewRecord[] {
  return records.filter(record =>
    Boolean(record.lastMissAt)
    && isRealDate(record.nextDueDate)
    && record.nextDueDate <= localDate
  );
}

function missReviewChoice(misses: ReviewRecord[]): ReturnPathChoice {
  const edges = misses.filter(record => record.kind === 'edge');
  const corners = misses.filter(record => record.kind === 'corner');
  const kind = edges.length ? 'edge' : 'corner';
  const count = kind === 'edge' ? edges.length : corners.length;
  const noun = count === 1 ? `missed ${kind} sticker` : `missed ${kind} stickers`;
  return {
    kind: 'review',
    label: `${count} ${noun}`,
    minutes: RETURN_REVIEW_MINUTES,
    href: `/drill?review=${kind}`,
    dueCount: count,
    missedCount: count,
    actionLabel: 'Start sticker review'
  };
}

function planChoice(plan: DailyPlan | null): ReturnPathChoice {
  const choice = dailyDrillChoice(plan?.steps ?? []);
  const sample = choice.href.includes('EDGE_NOTATION_DRILL') && choice.href.includes('count=5') && (!plan || plan.steps.every(step => step.kind !== 'review'));
  return {
    kind: sample && !plan ? 'sample' : 'plan',
    label: choice.label,
    minutes: choice.minutes,
    href: choice.href,
    dueCount: 0,
    missedCount: 0,
    actionLabel: homePracticeActionLabel(choice)
  };
}

export function selectReturnPath({ coachingEnabled, input, plan }: ReturnPathInput): ReturnPathChoice {
  if (!coachingEnabled) return sampleChoice();
  const misses = dueMissedReviews(input.reviewRecords, input.localDate);
  if (misses.length) return missReviewChoice(misses);
  if (!plan) return sampleChoice();
  return planChoice(plan);
}

export function returningMilestone(input: MilestoneInput): string | null {
  if (input.firstSolve) return 'First blind solve logged from saved evidence.';
  const completed = input.completedLessons.filter(lesson => lesson >= 1 && lesson <= 10);
  if (completed.length) {
    return `${completed.length} of 10 lessons toward a first blind solve.`;
  }
  if (input.learningDays === 1) {
    return null;
  }
  if (input.learningDays > 1) {
    return `${input.learningDays} learning days toward a first blind solve.`;
  }
  return null;
}

export function collapsedSkillChecks(checks: readonly SkillCheck[]): SkillCheck[] {
  return checks.filter(check => check.started);
}

export function chartSeriesVisible(counts: ChartSeriesCounts): { pairs: boolean; notation: boolean } {
  return {
    pairs: counts.pairSessions > 0,
    notation: counts.notationSessions > 0
  };
}

export function compactReviewOutcome(input: {
  nextDueDate: string | null;
  missedLetters?: string[];
}): string {
  if (isRealDate(input.nextDueDate)) return `Next review ${input.nextDueDate}.`;
  return '';
}
