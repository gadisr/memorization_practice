/**
 * Builds a reproducible eight-sticker review set from due records and a seeded fill.
 */

import { dateDayNumber } from '../utils/local-date.js';
import type { ReviewRecord } from './review-reducer.js';
import type { ReviewSticker } from './sticker-identity.js';

export const REVIEW_SET_SIZE = 8;
export const REVIEW_DUE_LIMIT = 6;

export interface ReviewSet {
  pieces: ReviewSticker[];
  isMixedPractice: boolean;
  nextDueDate: string | null;
}

export interface ReviewSetRequest {
  catalog: ReviewSticker[];
  records: ReviewRecord[];
  localDate: string;
  seed: string;
}

function hashSeed(seed: string): number {
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index++) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed || 1;
  return () => {
    state |= 0;
    state = (state + 0x6D2B79F5) | 0;
    let next = Math.imul(state ^ (state >>> 15), 1 | state);
    next = (next + Math.imul(next ^ (next >>> 7), 61 | next)) ^ next;
    return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(items: readonly T[], seed: string): T[] {
  const shuffled = [...items];
  const random = mulberry32(hashSeed(seed));
  for (let index = shuffled.length - 1; index > 0; index--) {
    const swap = Math.floor(random() * (index + 1));
    [shuffled[index], shuffled[swap]] = [shuffled[swap], shuffled[index]];
  }
  return shuffled;
}

function compareDue(left: ReviewRecord, right: ReviewRecord): number {
  const byDate = (left.nextDueDate ?? '').localeCompare(right.nextDueDate ?? '');
  if (byDate !== 0) return byDate;
  const leftMiss = left.lastMissAt ? Date.parse(left.lastMissAt) : 0;
  const rightMiss = right.lastMissAt ? Date.parse(right.lastMissAt) : 0;
  if (leftMiss !== rightMiss) return rightMiss - leftMiss;
  return left.key.localeCompare(right.key);
}

function isDue(record: ReviewRecord | undefined, localDate: string): boolean {
  return Boolean(record?.nextDueDate && dateDayNumber(record.nextDueDate) <= dateDayNumber(localDate));
}

/** Earliest real due date still in the future, if any sticker has been scheduled. */
export function nextScheduledDueDate(records: readonly ReviewRecord[], localDate: string): string | null {
  const upcoming = records
    .map(record => record.nextDueDate)
    .filter((date): date is string => date !== null && dateDayNumber(date) > dateDayNumber(localDate))
    .sort();
  return upcoming[0] ?? null;
}

export function selectReviewSet({ catalog, records, localDate, seed }: ReviewSetRequest): ReviewSet {
  const byKey = new Map(records.map(record => [record.key, record]));
  const due = catalog
    .filter(sticker => isDue(byKey.get(sticker.key), localDate))
    .sort((left, right) => compareDue(byKey.get(left.key)!, byKey.get(right.key)!));
  const picked = due.slice(0, REVIEW_DUE_LIMIT);
  const pickedKeys = new Set(picked.map(sticker => sticker.key));
  const remaining = catalog.filter(sticker => !pickedKeys.has(sticker.key));
  const unseen = remaining.filter(sticker => !byKey.has(sticker.key));
  const seen = remaining.filter(sticker => byKey.has(sticker.key));
  const fill = [
    ...seededShuffle(unseen, `${seed}|unseen`),
    ...seededShuffle(seen, `${seed}|seen`)
  ];
  const pieces = [...picked, ...fill].slice(0, REVIEW_SET_SIZE);
  return {
    pieces,
    isMixedPractice: due.length === 0,
    nextDueDate: due.length === 0 ? nextScheduledDueDate(records, localDate) : localDate
  };
}
