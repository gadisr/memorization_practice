/**
 * Records sticker answers for whoever is using the app and sends an account's waiting review events.
 */

import { getAuthState, getCurrentUser, waitForAuthInit } from './auth-service.js';
import { ApiError, getStickerReviews, putStickerReviews } from './api-client.js';
import { currentOwner } from './practice-activity-sync.js';
import { identityFromPiece, type StickerKind } from './sticker-identity.js';
import type { ReviewEvent } from './review-reducer.js';
import { localDateString, observeTimeZone } from '../utils/local-date.js';
import type { CornerPiece, DrillType, EdgePiece, NotationAttempt } from '../types.js';
import { DrillType as Drill } from '../types.js';
import { browserStore } from '../storage/practice-activity-local.js';
import {
  applyReviewSyncResults,
  claimGuestReviewEvents,
  commitSessionReview,
  dropSessionReview,
  dropTentativeReviews,
  markReviewRefused,
  mergeRemoteReviewEvents,
  readReviewEvents,
  readStoredReviewEvents,
  recordReviewEvent
} from '../storage/sticker-review-local.js';

const BATCH_SIZE = 100;
const HTTP_UNPROCESSABLE = 422;

export function kindForDrill(drillType: DrillType): StickerKind | null {
  if (drillType === Drill.EDGE_NOTATION_DRILL) return 'edge';
  if (drillType === Drill.CORNER_NOTATION_DRILL) return 'corner';
  return null;
}

export function createReviewEventId(): string {
  return `${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
}

/** Keep one answer as review evidence. Never throws into a drill. */
export function recordNotationReview(input: {
  drillType: DrillType;
  piece: EdgePiece | CornerPiece;
  attempt: NotationAttempt;
  sessionId: string;
  isCorrection: boolean;
  isTimed: boolean;
  now?: Date;
}): ReviewEvent | null {
  try {
    return writeNotationReview(input);
  } catch (error) {
    console.error('Sticker review could not be recorded:', error);
    return null;
  }
}

function writeNotationReview(input: {
  drillType: DrillType;
  piece: EdgePiece | CornerPiece;
  attempt: NotationAttempt;
  sessionId: string;
  isCorrection: boolean;
  isTimed: boolean;
  now?: Date;
}): ReviewEvent | null {
  const kind = kindForDrill(input.drillType);
  if (!kind) return null;
  const identity = identityFromPiece(kind, input.piece);
  const zone = observeTimeZone();
  const now = input.now ?? new Date();
  const event: ReviewEvent = {
    version: 1,
    id: createReviewEventId(),
    ...identity,
    letter: input.piece.notation,
    userAnswer: input.attempt.userAnswer,
    isCorrect: input.attempt.isCorrect,
    isCorrection: input.isCorrection,
    isTimed: input.isTimed,
    timeSeconds: Number.isFinite(input.attempt.timeSeconds) ? input.attempt.timeSeconds : null,
    occurredAt: now.toISOString(),
    timeZone: zone.timeZone,
    isTimeZoneFallback: zone.isFallback,
    localDate: localDateString(now, zone.timeZone),
    sessionId: input.sessionId,
    tentative: true
  };
  recordReviewEvent(currentOwner(), event, browserStore);
  return event;
}

export function commitReviewSession(sessionId: string): void {
  commitSessionReview(currentOwner(), sessionId);
  void syncStickerReviews();
}

export function discardReviewSession(sessionId: string): void {
  dropSessionReview(currentOwner(), sessionId);
}

export function discardTentativeReviews(): void {
  dropTentativeReviews(currentOwner());
}

export async function loadReviewEvents(): Promise<ReviewEvent[]> {
  const { isAuthenticated, user } = await waitForAuthInit();
  const uid = isAuthenticated ? user?.uid ?? null : null;
  if (uid) {
    try {
      const remote = await getStickerReviews(uid);
      return mergeRemoteReviewEvents(uid, remote.events).filter(event => !event.tentative);
    } catch (error) {
      console.error('Sticker reviews could not be loaded:', error);
    }
  }
  return readReviewEvents(uid).filter(event => !event.tentative);
}

let queue: Promise<unknown> = Promise.resolve();

export function syncStickerReviews(): Promise<boolean> {
  const result = queue.then(() => runSync()).catch(error => {
    console.error('Sticker review sync failed:', error);
    return false;
  });
  queue = result;
  return result;
}

async function runSync(): Promise<boolean> {
  await waitForAuthInit();
  const uid = getAuthState().user?.uid;
  if (!uid || getCurrentUser()?.uid !== uid) return false;

  const pending = readStoredReviewEvents(uid).filter(entry => entry.sync === 'pending' && !entry.event.tentative);
  for (let start = 0; start < pending.length; start += BATCH_SIZE) {
    await sendBatch(uid, pending.slice(start, start + BATCH_SIZE).map(entry => entry.event));
  }
  return readStoredReviewEvents(uid).every(entry => entry.sync !== 'pending');
}

async function sendBatch(uid: string, batch: ReviewEvent[]): Promise<void> {
  try {
    const results = await putStickerReviews(batch, uid);
    applyReviewSyncResults(uid, batch, results);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== HTTP_UNPROCESSABLE) throw error;
    for (const event of batch) {
      try {
        const results = await putStickerReviews([event], uid);
        applyReviewSyncResults(uid, [event], results);
      } catch (inner) {
        if (inner instanceof ApiError && inner.status === HTTP_UNPROCESSABLE) markReviewRefused(uid, event.id);
        else throw inner;
      }
    }
  }
}

export function claimGuestReviews(uid: string): number {
  return claimGuestReviewEvents(uid);
}
