/**
 * Session manager for handling active training sessions
 */

import { DrillType, SessionData } from '../types.js';
import { getDrillConfig } from '../config/drill-config.js';
import { generateRandomPairs } from './pair-generator.js';
import { calculateAverage } from './timer.js';
import { saveSession } from '../storage/storage-adapter.js';
import { getQualityMetric } from './quality-adapter.js';
import { validateRecall } from './recall-validator.js';
import { recordPractice, settlePractice } from './practice-activity-sync.js';

let activeSession: SessionData | null = null;
let sessionStartTime: number | null = null;

export async function createSession(
  drillType: DrillType,
  pairCount?: number
): Promise<SessionData> {
  const config = getDrillConfig(drillType);
  if (!config) {
    throw new Error(`Invalid drill type: ${drillType}`);
  }
  
  const count = pairCount ?? config.defaultPairCount;
  const pairs = await generateRandomPairs(count);
  
  const session: SessionData = {
    id: `${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
    date: new Date().toISOString(),
    drillType,
    pairCount: count,
    pairs,
    timings: [],
    averageTime: 0,
    recallAccuracy: 0
  };
  
  activeSession = session;
  sessionStartTime = Date.now();
  return session;
}

export function getActiveSession(): SessionData | null {
  return activeSession;
}

export function recordPairTiming(timing: number): void {
  if (!activeSession) {
    throw new Error('No active session');
  }
  activeSession.timings.push(timing);
}

/** Grade once. Repeating it before a save keeps the first recall, time and date, and updates the rating and notes. */
export function gradeSession(
  userRecall: string,
  quality: number,
  notes?: string
): SessionData {
  if (!activeSession) {
    throw new Error('No active session to finalize');
  }

  const config = getDrillConfig(activeSession.drillType);
  if (!config) {
    throw new Error('Invalid drill configuration');
  }

  if (!activeSession.gradedAt) {
    const { id, drillType } = activeSession;
    activeSession.averageTime = calculateAverage(activeSession.timings);
    const recallValidation = validateRecall(userRecall, activeSession.pairs, drillType);
    activeSession.userRecall = userRecall;
    activeSession.recallValidation = recallValidation;
    activeSession.recallAccuracy = recallValidation.accuracy;
    if (sessionStartTime) activeSession.totalTime = (Date.now() - sessionStartTime) / 1000;
    activeSession.gradedAt = recordPractice({ kind: 'drill', drillType, outcome: 'graded' }, { id }).occurredAt;
  }

  const metric = getQualityMetric(activeSession.drillType);
  if (metric === 'VIVIDNESS') {
    activeSession.vividness = quality;
  } else {
    activeSession.flow = quality;
  }

  if (notes) {
    activeSession.notes = notes;
  }

  return { ...activeSession };
}

export async function persistGradedSession(): Promise<SessionData> {
  if (!activeSession) {
    throw new Error('No graded session to save');
  }
  const completedSession = { ...activeSession };
  await saveSession(completedSession);
  settlePractice(completedSession.id, 'saved');
  activeSession = null;
  sessionStartTime = null;
  return completedSession;
}

export async function finalizeSession(
  userRecall: string,
  quality: number,
  notes?: string
): Promise<SessionData> {
  gradeSession(userRecall, quality, notes);
  return persistGradedSession();
}

export function cancelSession(): void {
  if (activeSession?.gradedAt) settlePractice(activeSession.id, 'discarded');
  activeSession = null;
  sessionStartTime = null;
}


