/**
 * Session manager for notation training sessions
 */

import { DrillType, NotationSessionData, NotationAttempt, EdgePiece, CornerPiece } from '../types.js';
import { generateRandomEdgeSequence, generateRandomCornerSequence } from './piece-generator.js';
import { saveNotationSession } from '../storage/storage-adapter.js';

export interface NotationSessionOptions {
  count?: number;
  pieces?: (EdgePiece | CornerPiece)[];
  persist?: boolean;
}

let activeSession: NotationSessionData | null = null;
let activePieces: (EdgePiece | CornerPiece)[] = [];
let sessionStartTime: number | null = null;
let persistSession = true;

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

  const session: NotationSessionData = {
    id,
    date: new Date().toISOString(),
    drillType,
    attempts: [],
    totalPieces: activePieces.length,
    correctCount: 0,
    accuracy: 0,
    averageTime: 0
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

/** Short lesson sets and mistake retries run without a visible clock */
export function notationSessionIsTimed(): boolean {
  return persistSession && activePieces.length >= 24;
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

  activeSession.attempts.push(attempt);

  if (attempt.isCorrect) {
    activeSession.correctCount++;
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

export async function finalizeNotationSession(notes?: string): Promise<NotationSessionData> {
  if (!activeSession) {
    throw new Error('No active notation session to finalize');
  }

  scoreSession(activeSession);
  if (notes) activeSession.notes = notes;
  if (persistSession) await saveNotationSession(activeSession);

  const completedSession = { ...activeSession };
  activeSession = null;
  activePieces = [];
  sessionStartTime = null;
  persistSession = true;
  return completedSession;
}

export function cancelNotationSession(): void {
  activeSession = null;
  activePieces = [];
  sessionStartTime = null;
  persistSession = true;
}
