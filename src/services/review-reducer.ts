/**
 * Deterministic sticker-review schedule. Events replay by occurrence time then ID.
 * Mirrors backend/src/services/review_reducer.py.
 */

import { addCalendarDays } from '../utils/local-date.js';
import { COMFORTABLE_SECONDS, stickerKey, type StickerKind } from './sticker-identity.js';

export const REVIEW_INTERVALS = [1, 3, 7, 14, 30] as const;

export interface ReviewEvent {
  version: 1;
  id: string;
  scheme: string;
  kind: StickerKind;
  pieceId: string;
  askedSide: string;
  letter: string;
  userAnswer: string;
  isCorrect: boolean;
  isCorrection: boolean;
  isTimed: boolean;
  timeSeconds: number | null;
  occurredAt: string;
  timeZone: string;
  isTimeZoneFallback: boolean;
  localDate: string;
  sessionId: string;
  tentative: boolean;
}

export interface ReviewRecord {
  key: string;
  scheme: string;
  kind: StickerKind;
  pieceId: string;
  askedSide: string;
  letter: string;
  nextDueDate: string | null;
  lastReviewedAt: string | null;
  comfortableStreak: number;
  lastMissAt: string | null;
  lastProcessedAttemptId: string | null;
  lastComfortableDate: string | null;
}

function compareEvents(left: ReviewEvent, right: ReviewEvent): number {
  const byTime = Date.parse(left.occurredAt) - Date.parse(right.occurredAt);
  return byTime !== 0 ? byTime : left.id.localeCompare(right.id);
}

function emptyRecord(event: ReviewEvent): ReviewRecord {
  const identity = {
    scheme: event.scheme, kind: event.kind, pieceId: event.pieceId, askedSide: event.askedSide
  };
  return {
    key: stickerKey(identity),
    ...identity,
    letter: event.letter,
    nextDueDate: null,
    lastReviewedAt: null,
    comfortableStreak: 0,
    lastMissAt: null,
    lastProcessedAttemptId: null,
    lastComfortableDate: null
  };
}

function hasReliableTiming(event: ReviewEvent): boolean {
  return event.isTimed && event.timeSeconds !== null && Number.isFinite(event.timeSeconds);
}

function isComfortable(event: ReviewEvent): boolean {
  return event.isCorrect && !event.isCorrection && hasReliableTiming(event)
    && (event.timeSeconds as number) <= COMFORTABLE_SECONDS;
}

function isSlow(event: ReviewEvent): boolean {
  return event.isCorrect && hasReliableTiming(event) && (event.timeSeconds as number) > COMFORTABLE_SECONDS;
}

function intervalFor(streak: number): number {
  return REVIEW_INTERVALS[Math.min(Math.max(streak, 1), REVIEW_INTERVALS.length) - 1];
}

/** Apply one committed event to the sticker's record. */
export function applyReviewEvent(record: ReviewRecord, event: ReviewEvent): ReviewRecord {
  const next: ReviewRecord = {
    ...record,
    letter: event.letter,
    lastReviewedAt: event.occurredAt,
    lastProcessedAttemptId: event.id
  };

  if (!event.isCorrect) {
    return {
      ...next,
      comfortableStreak: 0,
      lastMissAt: event.occurredAt,
      lastComfortableDate: null,
      nextDueDate: addCalendarDays(event.localDate, 1)
    };
  }

  if (isSlow(event)) {
    return {
      ...next,
      comfortableStreak: 0,
      lastComfortableDate: null,
      nextDueDate: addCalendarDays(event.localDate, 1)
    };
  }

  if (!isComfortable(event)) {
    return { ...next, nextDueDate: addCalendarDays(event.localDate, 1) };
  }

  if (record.lastComfortableDate === event.localDate) {
    return { ...next, nextDueDate: record.nextDueDate ?? addCalendarDays(event.localDate, 1) };
  }

  const comfortableStreak = record.comfortableStreak + 1;
  return {
    ...next,
    comfortableStreak,
    lastComfortableDate: event.localDate,
    nextDueDate: addCalendarDays(event.localDate, intervalFor(comfortableStreak))
  };
}

/** Rebuild every sticker record from committed events. Tentative answers are ignored. */
export function reduceReviewEvents(events: readonly ReviewEvent[]): ReviewRecord[] {
  const unique = new Map<string, ReviewEvent>();
  for (const event of events) {
    if (event.tentative) continue;
    if (!unique.has(event.id)) unique.set(event.id, event);
  }
  const records = new Map<string, ReviewRecord>();
  [...unique.values()].sort(compareEvents).forEach(event => {
    const key = stickerKey(event);
    records.set(key, applyReviewEvent(records.get(key) ?? emptyRecord(event), event));
  });
  return [...records.values()].sort((left, right) => left.key.localeCompare(right.key));
}

export function committedReviewEvents(events: readonly ReviewEvent[]): ReviewEvent[] {
  return events.filter(event => !event.tentative);
}
