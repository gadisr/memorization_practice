/**
 * Compact result copy and post-grade navigation.
 * Persistence is separate: this module never writes a session.
 */

import { DrillType } from '../types.js';
import { compactReviewOutcome } from './return-path.js';
import { hasComparableSpeed, sessionMode } from './session-mode.js';

export const UNDO_WINDOW_MS = 15 * 60 * 1000;

export type SaveStatus = 'saving' | 'saved-device' | 'saved' | 'pending-sync' | 'failed';

export interface ResultSummaryInput {
  correctCount: number;
  totalCount: number;
  accuracy: number;
  missedLetters?: string[];
  totalTimeSeconds?: number;
  averageTimeSeconds?: number;
  drillType: DrillType | string;
  isCorrection?: boolean;
  isReview?: boolean;
  pairCount?: number;
  pieceCount?: number;
  totalPieces?: number;
  nextDueDate?: string | null;
}

export interface ContinueTargetInput {
  lessonHref?: string | null;
  lessonNumber?: number | null;
  planHref?: string | null;
  fromPlan?: boolean;
}

export function formatSaveStatus(status: SaveStatus): string {
  switch (status) {
    case 'saving':
      return 'Saving';
    case 'saved-device':
      return 'Saved on this device';
    case 'saved':
      return 'Saved';
    case 'pending-sync':
      return 'Pending sync';
    case 'failed':
      return 'Save failed';
    default: {
      const unexpected: never = status;
      return unexpected;
    }
  }
}

export interface DurationCopyInput {
  drillType: DrillType | string;
  averageTime?: number;
  totalTime?: number;
  pairCount?: number;
  pieceCount?: number;
  totalPieces?: number;
  isCorrection?: boolean;
  isReview?: boolean;
}

export interface DurationCopy {
  comparable: boolean;
  modeLabel: string;
  competitive: string[];
  informational: string[];
}

function isTracingDrill(drillType: DrillType | string): boolean {
  return drillType === DrillType.EDGE_TRACING_DRILL || drillType === DrillType.CORNER_TRACING_DRILL;
}

function durationUnit(drillType: DrillType | string): string {
  if (drillType === DrillType.ALGORITHM_DRILL) return 'rep';
  if (drillType === DrillType.LETTER_EXECUTION || drillType === DrillType.BLIND_SEQUENCE) return 'letter';
  if (drillType === DrillType.EDGE_NOTATION_DRILL || drillType === DrillType.CORNER_NOTATION_DRILL) return 'sticker';
  return 'pair';
}

function practicedFrom(input: DurationCopyInput) {
  return {
    drillType: input.drillType as DrillType,
    averageTime: input.averageTime ?? 0,
    pairCount: input.pairCount,
    pieceCount: input.pieceCount,
    totalPieces: input.totalPieces,
    isCorrection: input.isCorrection,
    isReview: input.isReview
  };
}

export function resultDurationCopy(input: DurationCopyInput): DurationCopy {
  const elapsed = typeof input.totalTime === 'number' && Number.isFinite(input.totalTime) && input.totalTime > 0
    ? input.totalTime
    : null;
  if (isTracingDrill(input.drillType)) {
    return {
      comparable: false,
      modeLabel: input.isCorrection ? 'Retry' : '',
      competitive: [],
      informational: elapsed !== null ? [`Elapsed ${elapsed.toFixed(1)}s (informational)`] : []
    };
  }
  const practiced = practicedFrom(input);
  const comparable = hasComparableSpeed(practiced);
  const mode = sessionMode(practiced);
  let modeLabel = '';
  if (input.isCorrection || mode === 'retry') modeLabel = 'Retry';
  else if (input.isReview) modeLabel = 'Untimed review';
  else if (mode === 'untimed') modeLabel = 'Untimed';
  else if (mode === 'short') {
    modeLabel = input.drillType === DrillType.EDGE_NOTATION_DRILL || input.drillType === DrillType.CORNER_NOTATION_DRILL
      ? 'Untimed short set'
      : comparable ? 'Short set' : 'Untimed short set';
  }
  const competitive: string[] = [];
  if (comparable && input.averageTime && input.averageTime > 0) {
    competitive.push(`${input.averageTime.toFixed(2)}s per ${durationUnit(input.drillType)}`);
  }
  if (comparable && elapsed !== null) competitive.push(`${elapsed.toFixed(1)}s`);
  const informational = !comparable && elapsed !== null ? [`Elapsed ${elapsed.toFixed(1)}s (informational)`] : [];
  return { comparable, modeLabel, competitive, informational };
}

export function historyDurationLabels(input: DurationCopyInput): { comparable: boolean; average: string; total: string } {
  const copy = resultDurationCopy(input);
  if (copy.comparable) {
    return {
      comparable: true,
      average: input.averageTime && input.averageTime > 0 ? `${input.averageTime.toFixed(2)}s` : '—',
      total: copy.competitive.find(line => /s$/.test(line) && !line.includes('per')) ?? '—'
    };
  }
  return {
    comparable: false,
    average: '—',
    total: copy.informational[0] ?? '—'
  };
}

export function resultSummaryLines(input: ResultSummaryInput): string[] {
  const total = input.totalCount;
  const correct = input.correctCount;
  const accuracy = Number.isFinite(input.accuracy) ? input.accuracy : (total ? (correct / total) * 100 : 0);
  const lines = [
    `${correct} / ${total} correct`,
    `${Math.round(accuracy)}% accuracy`
  ];
  const missed = (input.missedLetters ?? []).filter(Boolean);
  if (missed.length === 1) lines.push(`You missed ${missed[0].toUpperCase()}.`);
  else if (missed.length > 1) {
    lines.push(`You missed ${missed.map(letter => letter.toUpperCase()).join(', ')}.`);
  }
  const review = compactReviewOutcome({
    nextDueDate: input.nextDueDate ?? null,
    missedLetters: missed
  });
  if (review) lines.push(review);
  const duration = resultDurationCopy({
    drillType: input.drillType,
    averageTime: input.averageTimeSeconds,
    totalTime: input.totalTimeSeconds,
    pairCount: input.pairCount,
    pieceCount: input.pieceCount,
    totalPieces: input.totalPieces ?? input.totalCount,
    isCorrection: input.isCorrection,
    isReview: input.isReview
  });
  lines.push(...duration.competitive.filter(line => !line.includes('per')), ...duration.informational);
  return lines;
}

export function continueHref(input: ContinueTargetInput): string {
  if (input.lessonHref) return input.lessonHref;
  if (input.fromPlan && input.planHref) return input.planHref;
  return '/stats';
}

/** Continue after a standalone graded set: plan, daily drill, or History. */
export function continueHrefFromSearch(search: string): string {
  return continueHref({
    fromPlan: /activity=daily-(plan|drill)/.test(search),
    planHref: '/drill?activity=daily-plan'
  });
}

export function undoWindowOpen(savedAt: number, now = Date.now()): boolean {
  return now - savedAt <= UNDO_WINDOW_MS;
}
