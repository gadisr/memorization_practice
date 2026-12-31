/**
 * Session manager for notation training sessions
 */

import { DrillType, NotationSessionData, NotationAttempt, EdgePiece, CornerPiece } from '../types.js';
import { generateRandomEdgeSequence, generateRandomCornerSequence } from './piece-generator.js';
import { saveNotationSession } from '../storage/storage-adapter.js';
import { FULL_NOTATION_SIZE } from './session-mode.js';
import { recordPractice, settlePractice } from './practice-activity-sync.js';
import { identityFromPiece, stickerKey } from './sticker-identity.js';
import { reinsertMissedPrompt } from './review-reinsert.js';
import {
  commitReviewSession,
  discardReviewSession,
  kindForDrill,
  recordNotationReview
} from './sticker-review-sync.js';

export interface NotationSessionOptions {
  count?: number;
  pieces?: (EdgePiece | CornerPiece)[];
  persist?: boolean;
  review?: boolean;
}

let activeSession: NotationSessionData | null = null;
let activePieces: (EdgePiece | CornerPiece)[] = [];
let sessionStartTime: number | null = null;
let persistSession = true;
let reviewSession = false;
let reinsertedKeys = new Set<string>();

export async function createNotationSession(
  drillType: DrillType.EDGE_NOTATION_DRILL | DrillType.CORNER_NOTATION_DRILL,
  options: NotationSessionOptions = {}
): Promise<NotationSessionData> {
  const id = `${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

  if (options.pieces) {
    activePieces = options.pieces.map((piece, index) => ({ ...piece, displayOrder: index }));
  } else if (drillType === DrillType.EDGE_NOTATION_DRILL) {
    activePieces = await generateRandomEdgeSequence(options.count);
  } else {
    activePieces = await generateRandomCornerSequence(options.count);
  }

  persistSession = options.persist !== false;
  reviewSession = options.review === true;
  reinsertedKeys = new Set();

  const session: NotationSessionData = {
    id,
    date: new Date().toISOString(),
    drillType,
    attempts: [],
    totalPieces: activePieces.length,
    correctCount: 0,
    accuracy: 0,
    averageTime: 0,
    ...(persistSession ? {} : { isCorrection: true }),
    ...(reviewSession ? { isReview: true } : {})
  };

  activeSession = session;
  sessionStartTime = Date.now();
  return session;
}

export function getActiveNotationSession(): NotationSessionData | null {
  return activeSession;
}

export function getActivePieces(): (EdgePiece | CornerPiece)[] {
  return activePieces;
}

export function notationSessionPersists(): boolean {
  return persistSession;
}

export function notationSessionIsReview(): boolean {
  return reviewSession;
}

/** Short lesson sets, mistake retries and sticker review run without a visible clock */
export function notationSessionIsTimed(): boolean {
  return persistSession && !reviewSession && activePieces.length >= FULL_NOTATION_SIZE;
}

export function getCurrentPiece(index: number): (EdgePiece | CornerPiece) | null {
  if (index >= 0 && index < activePieces.length) {
    return activePieces[index];
  }
  return null;
}

export function recordAttempt(attempt: NotationAttempt): void {
  if (!activeSession) {
    throw new Error('No active notation session');
  }

  const index = activeSession.attempts.length;
  const piece = activePieces[index];
  activeSession.attempts.push(attempt);

  if (attempt.isCorrect) {
    activeSession.correctCount++;
  }

  if (piece) {
    recordNotationReview({
      drillType: activeSession.drillType,
      piece,
      attempt,
      sessionId: activeSession.id,
      isCorrection: !persistSession,
      isTimed: notationSessionIsTimed()
    });
  }

  if (reviewSession && piece && !attempt.isCorrect) {
    const kind = kindForDrill(activeSession.drillType);
    if (kind) {
      const inserted = reinsertMissedPrompt(
        activePieces,
        index,
        reinsertedKeys,
        item => stickerKey(identityFromPiece(kind, item))
      );
      activePieces = inserted.pieces.map((item, order) => ({ ...item, displayOrder: order }));
      reinsertedKeys = inserted.reinserted;
      activeSession.totalPieces = activePieces.length;
    }
  }
}

function scoreSession(session: NotationSessionData): void {
  const totalAttempts = session.attempts.length;
  if (totalAttempts > 0) {
    session.accuracy = (session.correctCount / session.totalPieces) * 100;
    const totalTime = session.attempts.reduce((sum, attempt) => sum + attempt.timeSeconds, 0);
    session.averageTime = totalTime / totalAttempts;
  }
  if (sessionStartTime) {
    session.totalTime = (Date.now() - sessionStartTime) / 1000;
  }
}

/** Grade once, when the last piece is answered. A repeat of missed pieces is recorded as a correction. */
export function gradeNotationSession(): NotationSessionData {
  if (!activeSession) {
    throw new Error('No active notation session to grade');
  }
  if (!activeSession.gradedAt) {
    const { id, drillType } = activeSession;
    scoreSession(activeSession);
    activeSession.gradedAt = recordPractice(
      persistSession ? { kind: 'drill', drillType, outcome: 'graded' } : { kind: 'correction', drillType },
      { id }
    ).occurredAt;
    if (!persistSession) commitReviewSession(id);
  }
  return { ...activeSession };
}

export async function persistNotationSession(notes?: string): Promise<NotationSessionData> {
  if (!activeSession) {
    throw new Error('No active notation session to finalize');
  }

  gradeNotationSession();
  if (notes) activeSession.notes = notes;
  const completedSession = { ...activeSession, attempts: [...activeSession.attempts] };
  if (persistSession) {
    try {
      await saveNotationSession(completedSession);
      settlePractice(completedSession.id, 'saved');
    } finally {
      commitReviewSession(completedSession.id);
    }
  }

  activeSession = null;
  activePieces = [];
  sessionStartTime = null;
  persistSession = true;
  reviewSession = false;
  reinsertedKeys = new Set();
  return completedSession;
}

export async function finalizeNotationSession(notes?: string): Promise<NotationSessionData> {
  return persistNotationSession(notes);
}

export function cancelNotationSession(): void {
  if (activeSession) discardReviewSession(activeSession.id);
  if (activeSession?.gradedAt && persistSession) settlePractice(activeSession.id, 'discarded');
  activeSession = null;
  activePieces = [];
  sessionStartTime = null;
  persistSession = true;
  reviewSession = false;
  reinsertedKeys = new Set();
}
